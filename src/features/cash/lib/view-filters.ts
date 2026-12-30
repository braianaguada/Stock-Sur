import { PAYMENT_LABEL, RECEIPT_LABEL, STATUS_LABEL, CASH_EXPENSE_CATEGORY_LABEL, CASH_EXPENSE_KIND_LABEL } from "../constants";
import type { CashMovementRow, CashExpenseRow, CashClosureHistoryRow } from "../types";
import { buildCashExpenseSummary } from "../utils";

export type MovementFilters = { search: string; payment: string; status: string; kind: string };
export const EMPTY_MOVEMENT_FILTERS: MovementFilters = { search: "", payment: "ALL", status: "ALL", kind: "ALL" };
export type ExpenseFilters = { search: string; category: string; medium: string; status: string };
export const EMPTY_EXPENSE_FILTERS: ExpenseFilters = { search: "", category: "ALL", medium: "ALL", status: "ALL" };
export type HistoryFilters = { from: string; to: string; status: string; counted: string };
export const EMPTY_HISTORY_FILTERS: HistoryFilters = { from: "", to: "", status: "ALL", counted: "ALL" };

const norm = (value: unknown) => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleLowerCase("es-AR").trim();
const matches = (needle: string, values: unknown[]) => !needle || norm(values.join(" ")).includes(norm(needle));
const amountText = (amount: number) => [String(amount), amount.toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})];
export function filterCashMovements(rows: CashMovementRow[], filters: MovementFilters) {
  return rows.filter(row =>
    (filters.payment === "ALL" || (row.movement_kind === "ADJUSTMENT" ? filters.payment === "UNATTRIBUTED" : row.payment_method === filters.payment || (filters.payment === "EFECTIVO_REMITO" && row.payment_method === "EFECTIVO"))) &&
    (filters.status === "ALL" || row.status === filters.status) &&
    (filters.kind === "ALL" || row.movement_kind === filters.kind) &&
    matches(filters.search,[row.customer_name_snapshot ?? "Consumidor final",row.receipt_reference,RECEIPT_LABEL[row.receipt_kind],row.movement_kind==="ADJUSTMENT"?"Ajuste comercial sin medio atribuido":PAYMENT_LABEL[row.payment_method],STATUS_LABEL[row.status],...amountText(Number(row.display_amount))]));
}
export function summarizeVisibleMovements(rows: CashMovementRow[]) {
  const active = rows.filter(row=>row.status !== "ANULADA");
  return { count: rows.length, net: active.reduce((sum,row)=>sum+Number(row.display_amount),0), active: active.length };
}
export function filterCashExpenses(rows: CashExpenseRow[], filters: ExpenseFilters) {
  return rows.filter(row =>
    (filters.category==="ALL" || row.category===filters.category) &&
    (filters.medium==="ALL" || row.expense_kind===filters.medium) &&
    (filters.status==="ALL" || (filters.status==="CANCELLED" ? Boolean(row.cancelled_at) : !row.cancelled_at)) &&
    matches(filters.search,[row.description,row.receipt_reference,row.notes,CASH_EXPENSE_CATEGORY_LABEL[row.category],CASH_EXPENSE_KIND_LABEL[row.expense_kind],...amountText(Number(row.amount_total))]));
}
export const summarizeVisibleExpenses = buildCashExpenseSummary;
export function filterCashHistory(rows: CashClosureHistoryRow[], filters: HistoryFilters) {
  return rows.filter(row=>
    (!filters.from || row.business_date >= filters.from) && (!filters.to || row.business_date <= filters.to) &&
    (filters.status==="ALL" || row.status===filters.status) &&
    (filters.counted==="ALL" || (filters.counted==="COUNTED" ? row.counted_cash_total != null : row.counted_cash_total == null)));
}

/** Local operational time, compact 24-hour clock in Argentina. */
export function formatCashTime(value:string) {
 const date=new Date(value);
 return Number.isFinite(date.getTime())?new Intl.DateTimeFormat("es-AR",{timeZone:"America/Argentina/Buenos_Aires",hour:"2-digit",minute:"2-digit",hour12:false}).format(date):"—";
}
