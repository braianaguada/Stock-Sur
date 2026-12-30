import { supabase } from "@/integrations/supabase/client";
import type {
  EditableExpenseLine, EditableIncomeLine, Settlement, SettlementHeaderForm,
  SettlementHistoryPage, SettlementSnapshot,
} from "@/features/settlements/types";
import {
  createHeaderForm, expenseLineToForm, hasSettlementDraftChanges, headerFormToPayload, incomeLineToForm,
  normalizeTotals, optionalText, parseMoneyInput,
} from "@/features/settlements/utils";

type DbError = { message: string };
type DbResponse<T> = PromiseLike<{ data: T | null; error: DbError | null }>;

type SaveDraftParams = {
  companyId: string;
  settlementId: string;
  revision: string;
  headerForm: SettlementHeaderForm;
  incomeLines: EditableIncomeLine[];
  expenseLines: EditableExpenseLine[];
  originalIncomeLines: EditableIncomeLine[];
  originalExpenseLines: EditableExpenseLine[];
};
type SaveSettlementDraftRpcArgs = {
  p_company_id: string;
  p_settlement_id: string;
  p_revision: string;
  p_header: ReturnType<typeof headerFormToPayload>;
  p_income_lines: Array<ReturnType<typeof incomeLinePayload>>;
  p_expense_lines: Array<ReturnType<typeof expenseLinePayload>>;
  p_deleted_income_ids: string[];
  p_deleted_expense_ids: string[];
};

type SettlementRpc = {
  rpc(fn: "list_settlement_history_v2", args: { p_company_id: string; p_offset: number; p_limit: number }): DbResponse<SettlementHistoryPage>;
  rpc(fn: "get_settlement_snapshot_v2", args: { p_company_id: string; p_settlement_id: string }): DbResponse<SettlementSnapshot>;
  rpc(fn: "save_settlement_draft_v2", args: SaveSettlementDraftRpcArgs): DbResponse<SettlementSnapshot>;
  rpc(fn: "transition_settlement_v2", args: { p_company_id: string; p_settlement_id: string; p_revision: string; p_action: "submit" | "receive" | "cancel"; p_received_by_name: string | null }): DbResponse<SettlementSnapshot>;
  from(table: "profiles"): { select: (columns: string) => { eq: (column: string, value: string) => { maybeSingle: () => DbResponse<{ full_name: string | null }> } } };
  from(table: "settlements"): { insert: (values: Record<string, unknown>) => { select: (columns: string) => { single: () => DbResponse<Settlement> } } };
};
const db = supabase as unknown as SettlementRpc;

function assertData<T>(data: T | null, error: DbError | null, fallbackMessage: string): T {
  if (error) throw new Error(error.message);
  if (data == null) throw new Error(fallbackMessage);
  return data;
}
function validateSnapshot(snapshot: SettlementSnapshot, companyId: string, settlementId: string) {
  if (snapshot.settlement?.id !== settlementId || snapshot.settlement?.company_id !== companyId ||
      !snapshot.revision || !Array.isArray(snapshot.incomeLines) || !Array.isArray(snapshot.expenseLines)) {
    throw new Error("No se pudo verificar el detalle completo de la rendición.");
  }
  for (const line of [...snapshot.incomeLines, ...snapshot.expenseLines]) {
    if (line.company_id !== companyId || line.settlement_id !== settlementId) throw new Error("Detalle de otra rendición.");
    if (line.cash_amount == null || line.other_amount == null) throw new Error("El detalle contiene importes incompletos.");
    parseMoneyInput(Number(line.cash_amount));
    parseMoneyInput(Number(line.other_amount));
  }
  return snapshot;
}

export async function fetchSettlementPreparerName(userId: string) {
  const { data, error } = await db.from("profiles").select("full_name").eq("user_id", userId).maybeSingle();
  if (error) throw new Error(error.message);
  return data?.full_name?.trim() ?? "";
}

export async function fetchSettlements(companyId: string, offset = 0, limit = 20): Promise<SettlementHistoryPage> {
  const { data, error } = await db.rpc("list_settlement_history_v2", { p_company_id: companyId, p_offset: offset, p_limit: limit });
  const page = assertData(data, error, "No se pudo consultar el historial de rendiciones.");
  if (!Array.isArray(page.rows) || !Number.isSafeInteger(page.total) || page.total < 0 ||
      page.rows.some(row => row.company_id !== companyId || !row.totals)) throw new Error("El historial está incompleto.");
  return { total: page.total, rows: page.rows.map(row => {
    const totals = normalizeTotals(row.totals);
    if (Object.values(totals).some(amount => !Number.isFinite(amount))) throw new Error("El historial contiene importes inválidos.");
    return { ...row, totals };
  }) };
}

export async function fetchSettlementSnapshot(companyId: string, settlementId: string): Promise<SettlementSnapshot> {
  const { data, error } = await db.rpc("get_settlement_snapshot_v2", { p_company_id: companyId, p_settlement_id: settlementId });
  return validateSnapshot(assertData(data, error, "No se encontró la rendición."), companyId, settlementId);
}

export async function createSettlementDraft(companyId: string, preparerName: string, requestId: string) {
  try {
    const { data, error } = await db.from("settlements")
      .insert({ id: requestId, company_id: companyId, prepared_by_name: preparerName.trim() || "Usuario" })
      .select("*").single();
    const created = assertData(data, error, "No se pudo crear la rendición.");
    if (created.id !== requestId || created.company_id !== companyId) throw new Error("No se pudo verificar el nuevo borrador.");
    return created;
  } catch (error) {
    // A successful insert with a lost reply is recovered by the same company/UUID.
    try { return (await fetchSettlementSnapshot(companyId, requestId)).settlement; }
    catch { throw error; }
  }
}

function originalId(id: string) {
  return id.startsWith("new-income-") || id.startsWith("new-expense-") ? null : id;
}
export function buildSaveSettlementDraftArgs(params: SaveDraftParams): SaveSettlementDraftRpcArgs {
  const { companyId, settlementId, revision, headerForm, incomeLines, expenseLines, originalIncomeLines, originalExpenseLines } = params;
  return {
    p_company_id: companyId,
    p_settlement_id: settlementId,
    p_revision: revision,
    p_header: headerFormToPayload(headerForm),
    p_income_lines: incomeLines.map((line, index) => incomeLinePayload(line, index + 1)),
    p_expense_lines: expenseLines.map((line, index) => expenseLinePayload(line, index + 1)),
    p_deleted_income_ids: originalIncomeLines.filter(original => !incomeLines.some(line => line.id === original.id)).map(line => line.id),
    p_deleted_expense_ids: originalExpenseLines.filter(original => !expenseLines.some(line => line.id === original.id)).map(line => line.id),
  };
}

export async function saveSettlementDraft(params: SaveDraftParams) {
  const args = buildSaveSettlementDraftArgs(params);
  try {
    const { data, error } = await db.rpc("save_settlement_draft_v2", args);
    return validateSnapshot(assertData(data, error, "No se pudo guardar el borrador."), params.companyId, params.settlementId);
  } catch (error) {
    // Do not resend an uncertain replace. Verify exact normalized content first.
    // If changed by somebody else, the original revision remains stale and any
    // subsequent save is rejected until the user reviews the latest snapshot.
    try {
      const current = await fetchSettlementSnapshot(params.companyId, params.settlementId);
      if (current.settlement.status === "DRAFT" &&
          !hasSettlementDraftChanges(params.headerForm, params.incomeLines, params.expenseLines,
            createHeaderForm(current.settlement), current.incomeLines.map(incomeLineToForm), current.expenseLines.map(expenseLineToForm))) {
        return current;
      }
    } catch { /* retain original operation error and local draft */ }
    throw error;
  }
}

export async function transitionSettlement(companyId: string, settlementId: string, revision: string,
  action: "submit" | "receive" | "cancel", receivedByName: string | null = null) {
  try {
    const { data, error } = await db.rpc("transition_settlement_v2", {
      p_company_id: companyId, p_settlement_id: settlementId, p_revision: revision,
      p_action: action, p_received_by_name: receivedByName,
    });
    return validateSnapshot(assertData(data, error, "No se pudo confirmar la operación."), companyId, settlementId);
  } catch (error) {
    try {
      const current = await fetchSettlementSnapshot(companyId, settlementId);
      const expected = action === "submit" ? "SUBMITTED" : action === "receive" ? "RECEIVED" : "CANCELLED";
      if (current.settlement.status === expected &&
          (action !== "receive" || current.settlement.received_by_name === receivedByName?.trim())) return current;
    } catch { /* no automatic second mutation */ }
    throw error;
  }
}

function incomeLinePayload(line: EditableIncomeLine, displayOrder: number) {
  return {
    id: originalId(line.id), line_date: line.line_date,
    work_order: optionalText(line.work_order), receipt: optionalText(line.receipt), quote: optionalText(line.quote),
    customer_name: optionalText(line.customer_name), concept: line.concept.trim(),
    cash_amount: parseMoneyInput(line.cash_amount), other_amount: parseMoneyInput(line.other_amount, true),
    income_type: optionalText(line.income_type), display_order: displayOrder,
  };
}
function expenseLinePayload(line: EditableExpenseLine, displayOrder: number) {
  return {
    id: originalId(line.id), line_date: line.line_date,
    receipt: optionalText(line.receipt), supplier_name: optionalText(line.supplier_name),
    detail: line.detail.trim(), purchase_order: optionalText(line.purchase_order),
    cash_amount: parseMoneyInput(line.cash_amount), other_amount: parseMoneyInput(line.other_amount, true),
    display_order: displayOrder,
  };
}
