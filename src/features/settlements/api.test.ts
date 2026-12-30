import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildSaveSettlementDraftArgs, fetchSettlementPreparerName, fetchSettlements, fetchSettlementSnapshot, saveSettlementDraft } from "@/features/settlements/api";
import { makeExpenseLineDraft, makeIncomeLineDraft } from "@/features/settlements/utils";
const { fromMock, rpcMock } = vi.hoisted(() => ({ fromMock: vi.fn(), rpcMock: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: fromMock, rpc: rpcMock } }));

const headerForm = {
  settlement_date: "2026-06-18", period_from: "", period_to: "2026-06-30",
  prepared_by_name: "Responsable", notes: "",
};
const header = { ...headerForm, id: "settlement-1", company_id: "company-1", status: "DRAFT", period_from: null };
function params() {
  const existing = { ...makeIncomeLineDraft("2026-06-18"), id: "income-1", customer_name: "Cliente", concept: "Cobro", cash_amount: "100" };
  const deleted = { ...makeExpenseLineDraft("2026-06-18"), id: "expense-1", detail: "Gasto" };
  const fresh = { ...makeExpenseLineDraft("2026-06-18"), detail: "Otro gasto", cash_amount: "1.234,56", other_amount: "0" };
  return {
    companyId: "company-1", settlementId: "settlement-1", revision: "revision-1", headerForm,
    incomeLines: [existing], expenseLines: [fresh], originalIncomeLines: [existing], originalExpenseLines: [deleted],
  };
}
describe("settlements api", () => {
  beforeEach(() => { fromMock.mockReset(); rpcMock.mockReset(); });
  it("loads preparer through the profiles gateway", async () => {
    const maybeSingle = vi.fn().mockResolvedValue({ data: { full_name: " Responsable " }, error: null });
    const eq = vi.fn().mockReturnValue({ maybeSingle });
    const select = vi.fn().mockReturnValue({ eq });
    fromMock.mockReturnValue({ select });
    await expect(fetchSettlementPreparerName("user-1")).resolves.toBe("Responsable");
    expect(eq).toHaveBeenCalledWith("user_id", "user-1");
  });
  it("fetches history through one bounded RPC and fails instead of fabricating an empty result", async () => {
    rpcMock.mockResolvedValueOnce({ data: { rows: [], total: 0 }, error: null });
    await expect(fetchSettlements("company-1", 20, 20)).resolves.toEqual({ rows: [], total: 0 });
    expect(rpcMock).toHaveBeenCalledTimes(1);
    expect(rpcMock).toHaveBeenCalledWith("list_settlement_history_v2", { p_company_id: "company-1", p_offset: 20, p_limit: 20 });
    rpcMock.mockResolvedValueOnce({ data: null, error: { message: "403" } });
    await expect(fetchSettlements("company-1")).rejects.toThrow("403");
  });
  it("rejects missing or foreign settlement detail rather than offering editing", async () => {
    rpcMock.mockResolvedValueOnce({ data: { settlement: { ...header, company_id: "foreign" }, revision: "r", incomeLines: [], expenseLines: [] }, error: null });
    await expect(fetchSettlementSnapshot("company-1", "settlement-1")).rejects.toThrow("detalle completo");
  });
  it("sends revision, kept identifiers, new lines and explicit deletions", () => {
    const args = buildSaveSettlementDraftArgs(params());
    expect(args).toMatchObject({
      p_company_id: "company-1", p_settlement_id: "settlement-1", p_revision: "revision-1",
      p_header: { period_from: null, prepared_by_name: "Responsable" },
      p_income_lines: [{ id: "income-1", cash_amount: 100, other_amount: 0, display_order: 1 }],
      p_expense_lines: [{ id: null, cash_amount: 1234.56, other_amount: 0, display_order: 1 }],
      p_deleted_income_ids: [], p_deleted_expense_ids: ["expense-1"],
    });
    expect(JSON.stringify(args)).not.toContain("receipt_number");
  });
  it("rejects invalid money before an RPC can be called", async () => {
    const value = params(); value.expenseLines[0].cash_amount = "-100";
    await expect(saveSettlementDraft(value)).rejects.toThrow("Importe inválido");
    expect(rpcMock).not.toHaveBeenCalled();
  });
  it("recovers a lost save reply only after matching intended normalized content", async () => {
    const value = params();
    const snapshot = {
      settlement: header, revision: "revision-2",
      incomeLines: value.incomeLines.map(line => ({ ...line, settlement_id: "settlement-1", company_id: "company-1" })),
      expenseLines: value.expenseLines.map(line => ({ ...line, id: "expense-saved", cash_amount: 1234.56, settlement_id: "settlement-1", company_id: "company-1" })),
    };
    rpcMock.mockResolvedValueOnce({ data: null, error: { message: "503" } }).mockResolvedValueOnce({ data: snapshot, error: null });
    await expect(saveSettlementDraft(value)).resolves.toEqual(snapshot);
    expect(rpcMock.mock.calls.map(call => call[0])).toEqual(["save_settlement_draft_v2", "get_settlement_snapshot_v2"]);
  });
  it("does not adopt a conflicting snapshot, issue another write or discard draft", async () => {
    rpcMock.mockResolvedValueOnce({ data: null, error: { message: "stale revision" } })
      .mockResolvedValueOnce({ data: { settlement: header, revision: "revision-other", incomeLines: [], expenseLines: [] }, error: null });
    await expect(saveSettlementDraft(params())).rejects.toThrow("stale revision");
    expect(rpcMock.mock.calls.map(call => call[0])).toEqual(["save_settlement_draft_v2", "get_settlement_snapshot_v2"]);
  });
});
