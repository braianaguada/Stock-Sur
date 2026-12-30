import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { getErrorMessage } from "@/lib/errors";
import { parseCashExpenseAmount, validateCashExpenseForm } from "../utils";
import type { CashExpenseFormState } from "../types";

const formSchema = z.object({
  businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  category: z.enum(["COMIDA", "INSUMOS", "ENVIO", "LIMPIEZA", "MOVILIDAD", "OTROS"]),
  description: z.string(), amount: z.string(),
  expenseKind: z.enum(["CAJA", "CUENTA_CORRIENTE"]), hasReceipt: z.boolean(),
  receiptReference: z.string(), notes: z.string(),
});
const payloadSchema = z.object({
  business_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  expense_kind: z.enum(["CAJA", "CUENTA_CORRIENTE"]),
  category: z.enum(["COMIDA", "INSUMOS", "ENVIO", "LIMPIEZA", "MOVILIDAD", "OTROS"]),
  amount_total: z.number().finite().positive(),
  description: z.string(), has_receipt: z.boolean(),
  receipt_reference: z.string().nullable(), notes: z.string().nullable(),
});
const attemptSchema = z.object({
  version: z.literal(1), operationId: z.string().uuid(), companyId: z.string().uuid(),
  userId: z.string().uuid(), fingerprint: z.string(), form: formSchema, payload: payloadSchema,
});

type ExpensePayload = Required<z.infer<typeof payloadSchema>>;
export type ExpenseAttempt = { version: 1; operationId: string; companyId: string; userId: string; fingerprint: string; form: CashExpenseFormState; payload: ExpensePayload };
export type ExpenseAttemptScope = { companyId: string; userId: string; contextId: string };
export type ExpenseAttemptMode = "new" | "verify" | "retry";
type StoragePort = Pick<Storage, "getItem" | "setItem" | "removeItem">;
type ReceiptResult = { data: unknown; error: unknown };
type ExpenseIO = { register: (attempt: ExpenseAttempt) => PromiseLike<ReceiptResult>; verify: (attempt: ExpenseAttempt) => PromiseLike<ReceiptResult> };
type Outcome = "REGISTERED" | "CANCELLED" | "MISSING";
export type ConfirmedExpense = { expenseId: string; status: Outcome };

export const cashExpenseAttemptKey = ({ companyId, userId, contextId }: ExpenseAttemptScope) =>
  `cash:expense-attempt:${companyId}:${userId}:${contextId}`;

function payloadFor(form: CashExpenseFormState) {
  const validationError = validateCashExpenseForm(form);
  if (validationError) throw new Error(validationError);
  return payloadSchema.parse({
    business_date: form.businessDate, expense_kind: form.expenseKind, category: form.category,
    amount_total: parseCashExpenseAmount(form.amount), description: form.description.trim(),
    has_receipt: form.hasReceipt,
    receipt_reference: form.hasReceipt ? form.receiptReference.trim() || null : null,
    notes: form.notes.trim() || null,
  }) as ExpensePayload;
}

function fingerprintFor(p: ExpenseAttempt["payload"]) {
  return JSON.stringify([p.business_date, p.expense_kind, p.category, p.amount_total,
    p.description, p.has_receipt, p.receipt_reference, p.notes]);
}

export function makeExpenseAttempt(scope: ExpenseAttemptScope, form: CashExpenseFormState, operationId: string = crypto.randomUUID()): ExpenseAttempt {
  const payload = payloadFor(form);
  return attemptSchema.parse({ version: 1, operationId, companyId: scope.companyId, userId: scope.userId,
    form: { ...form }, payload, fingerprint: fingerprintFor(payload) }) as ExpenseAttempt;
}

export function readExpenseAttempt(scope: ExpenseAttemptScope, storage: StoragePort = localStorage): ExpenseAttempt | null {
  const raw = storage.getItem(cashExpenseAttemptKey(scope));
  if (raw === null) return null;
  try {
    const attempt = attemptSchema.parse(JSON.parse(raw)) as ExpenseAttempt;
    if (attempt.companyId !== scope.companyId || attempt.userId !== scope.userId ||
        attempt.fingerprint !== fingerprintFor(attempt.payload) ||
        attempt.fingerprint !== fingerprintFor(payloadFor(attempt.form))) throw new Error("Solicitud incompatible");
    return attempt;
  } catch {
    // Never discard an unreadable marker: it may represent a committed request.
    throw new Error("No se pudo verificar una solicitud local de gasto. No se enviará otra hasta resolverla.");
  }
}

function sameAttempt(left: ExpenseAttempt, right: ExpenseAttempt) {
  return left.operationId === right.operationId && left.companyId === right.companyId &&
    left.userId === right.userId && left.fingerprint === right.fingerprint;
}

function persistExpenseAttempt(scope: ExpenseAttemptScope, attempt: ExpenseAttempt, storage: StoragePort) {
  const existing = readExpenseAttempt(scope, storage);
  if (existing && !sameAttempt(existing, attempt)) throw new Error("Hay un gasto pendiente de confirmación. Verificá esa solicitud primero.");
  if (!existing) storage.setItem(cashExpenseAttemptKey(scope), JSON.stringify(attempt));
  const read = readExpenseAttempt(scope, storage);
  if (!read || !sameAttempt(read, attempt)) throw new Error("No se pudo conservar la solicitud. No se envió ningún gasto nuevo.");
}

function clearExpenseAttempt(scope: ExpenseAttemptScope, attempt: ExpenseAttempt, storage: StoragePort) {
  const existing = readExpenseAttempt(scope, storage);
  if (existing && !sameAttempt(existing, attempt)) throw new Error("Cambió la solicitud local.");
  storage.removeItem(cashExpenseAttemptKey(scope));
  if (readExpenseAttempt(scope, storage)) throw new Error("No se pudo liberar la solicitud local.");
}

export class ExpensePendingError extends Error {
  constructor(message: string) { super(message); this.name = "ExpensePendingError"; }
}

export function exactExpenseReceipt(data: unknown, attempt: ExpenseAttempt): ConfirmedExpense {
  if (!data || typeof data !== "object") throw new ExpensePendingError("No se pudo verificar el comprobante de la solicitud.");
  const receipt = data as Record<string, unknown>;
  const payload = payloadSchema.safeParse(receipt.request_payload);
  const validStatus = receipt.status === "REGISTERED" || receipt.status === "CANCELLED" || receipt.status === "MISSING";
  const expenseId = z.string().uuid().safeParse(receipt.expense_id);
  if (!validStatus || !expenseId.success || receipt.operation_id !== attempt.operationId ||
    receipt.company_id !== attempt.companyId || receipt.actor_id !== attempt.userId ||
    !payload.success || fingerprintFor(payload.data as ExpensePayload) !== attempt.fingerprint) {
    throw new ExpensePendingError("La confirmación no coincide con el gasto enviado. No se realizará otro registro; requiere revisión.");
  }
  return { expenseId: expenseId.data, status: receipt.status as Outcome };
}

const io: ExpenseIO = {
  register: (attempt) => supabase.rpc("register_cash_expense_atomic", {
    p_company_id: attempt.companyId, p_operation_id: attempt.operationId,
    p_business_date: attempt.payload.business_date, p_expense_kind: attempt.payload.expense_kind,
    p_category: attempt.payload.category, p_amount: attempt.payload.amount_total,
    p_description: attempt.payload.description, p_has_receipt: attempt.payload.has_receipt,
    p_receipt_reference: attempt.payload.receipt_reference, p_notes: attempt.payload.notes,
  }),
  verify: (attempt) => supabase.rpc("verify_cash_expense_attempt", {
    p_company_id: attempt.companyId, p_operation_id: attempt.operationId,
  }),
};

async function verifyExact(attempt: ExpenseAttempt, port: ExpenseIO) {
  try {
    const result = await port.verify(attempt);
    if (result.error) throw result.error;
    if (result.data === null) return null;
    return exactExpenseReceipt(result.data, attempt);
  } catch (error) {
    if (error instanceof ExpensePendingError) throw error;
    throw new ExpensePendingError("No se pudo comprobar el resultado. Conservamos la solicitud para verificarla o reintentarla sin duplicar.");
  }
}

function confirmed(scope: ExpenseAttemptScope, attempt: ExpenseAttempt, outcome: ConfirmedExpense, storage: StoragePort) {
  try { clearExpenseAttempt(scope, attempt, storage); }
  catch {
    throw new ExpensePendingError("El gasto tiene una confirmación, pero no se pudo liberar el estado local. Verificalo antes de registrar otro.");
  }
  return outcome;
}

function definiteRejection(error: unknown) {
  const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
  return /^22\d{3}$/.test(code) || ["23502", "23503", "23514", "42501", "P0001", "PGRST202"].includes(code);
}

export async function resolveExpenseAttempt(scope: ExpenseAttemptScope, attempt: ExpenseAttempt, mode: ExpenseAttemptMode, storage: StoragePort = localStorage, port: ExpenseIO = io): Promise<ConfirmedExpense> {
  // This marker must exist before any possible write. An unknown result
  // retains the exact same UUID and fingerprint through F5.
  persistExpenseAttempt(scope, attempt, storage);
  if (mode !== "new") {
    const existing = await verifyExact(attempt, port);
    if (existing) return confirmed(scope, attempt, existing, storage);
    if (mode === "verify") throw new ExpensePendingError("Todavía no aparece el gasto. Podés volver a verificar o reintentar esta misma solicitud.");
  }

  let writeError: unknown;
  try { writeError = (await port.register(attempt)).error; }
  catch (error) { writeError = error; }
  if (mode === "new" && writeError && definiteRejection(writeError)) {
    // Only a definite rejection of the first submission allows editing.
    // A rejection after a lost reply never discharges the pending attempt.
    try { clearExpenseAttempt(scope, attempt, storage); }
    catch { throw new ExpensePendingError("El servidor rechazó el gasto, pero no se pudo liberar la solicitud local."); }
    const code = (writeError as { code?: string }).code;
    if (code === "PGRST202") throw new Error("El registro de gastos aún no está disponible en esta versión. Tus datos siguen en el formulario.");
    throw new Error(getErrorMessage(writeError, "El servidor rechazó el gasto."));
  }
  const readback = await verifyExact(attempt, port);
  if (readback) return confirmed(scope, attempt, readback, storage);
  throw new ExpensePendingError("No se pudo confirmar el gasto. Conservamos el mismo identificador; verificá o reintentá la solicitud.");
}
