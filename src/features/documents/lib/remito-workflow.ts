import type { DocStatus } from "../types";
import { normalizeSaleUnit, validateSaleQuantity } from "@/lib/stock-quantity";

export type RemitoCapability = { version: 1; can_create: boolean; can_edit: boolean; can_issue: boolean; can_annul: boolean; can_refund: boolean };
export type ReturnLineContext = {
  originLineId: string; itemId: string | null; sku: string | null; description: string; unit: string | null;
  unitPrice: number; lineTotal: number; taxPct: number | null; originalQty: number; returnedQty: number; availableQty: number;
  selectedQty: number; availableAmount: number | null; blockedReason: string | null;
};
export type ReturnSummary = { documentId: string; number: number | string | null; pointOfSale?: number; status: DocStatus; total: number; issueDate: string | null };
export type ReturnContext = {
  origin: { id: string; documentNumber: number | null; pointOfSale: number; issueDate: string | null; customerId: string | null; customerName: string | null; customerKind: string; technicianId: string | null; technicianName: string | null; total: number; payment_terms?: string | null };
  rows: ReturnLineContext[]; returns: ReturnSummary[];
  capabilities: { create: boolean; edit: boolean; issue: boolean; annul: boolean; cash: boolean; cc: boolean };
  financial: { kind: "INTERNAL" | "ACCOUNT_CREDIT" | "CASH_REFUND" | "STOCK_ONLY" | "UNVERIFIED"; creditAvailable: number | null; refundAvailable: number | null; message?: string | null; can_refund?: boolean; can_cancel_refund?: boolean; adjustment_id?: string | null; blocked_reason?: string | null; creditRegistered?: number | null; refundRegistered?: number | null };
  returnDraft: { id: string; updatedAt: string; status: DocStatus; notes: string | null } | null;
  return_document?: { id: string; issue_date?: string | null; status?: DocStatus; total?: number; notes?: string | null } | null;
};
export type ReturnSelection = Record<string, string>;
export type ReturnQuantity = { origin_line_id: string; quantity: number };
export const formatQty = (value: number, unit: string | null) => `${new Intl.NumberFormat("es-AR", { maximumFractionDigits: 3 }).format(value)} ${unit ?? "sin unidad"}`;
const cents = (amount: number) => Math.round((amount + Number.EPSILON * Math.max(1, Math.abs(amount))) * 100);

export function initialReturnSelection(rows: ReturnLineContext[], editing: boolean): ReturnSelection {
  return Object.fromEntries(rows.map(row => [row.originLineId, editing ? String(row.selectedQty ?? 0) : "0"]));
}
export function selectAllAvailable(rows: ReturnLineContext[]): ReturnSelection {
  return Object.fromEntries(rows.map(row => [row.originLineId, row.blockedReason ? "0" : String(row.availableQty)]));
}
export function evaluateReturnSelection(rows: ReturnLineContext[], selection: ReturnSelection, internal = false) {
  const errors: Record<string, string> = {};
  const quantities: ReturnQuantity[] = [];
  const chosen: { row: ReturnLineContext; quantity: number; amount: number }[] = [];
  const byItem = new Map<string, number>();
  const availableByItem = new Map<string, number>();
  let totalCents = 0, netCents = 0;
  const ids = new Set<string>();
  for (const row of rows) {
    if (ids.has(row.originLineId)) { errors[row.originLineId] = "Referencia de línea duplicada. Recargá el remito."; continue; }
    ids.add(row.originLineId);
    if (row.itemId && !row.blockedReason) availableByItem.set(row.itemId, (availableByItem.get(row.itemId) ?? 0) + row.availableQty);
    const raw = (selection[row.originLineId] ?? "0").trim().replace(",", ".");
    const quantity = raw === "" ? 0 : Number(raw);
    if (!/^\d*(?:\.\d{0,3})?$/.test(raw) || !Number.isFinite(quantity) || quantity < 0) { errors[row.originLineId] = "Ingresá una cantidad válida, hasta tres decimales."; continue; }
    if (quantity === 0) continue;
    if (row.blockedReason) { errors[row.originLineId] = row.blockedReason; continue; }
    if (quantity > row.availableQty + 0.0000001) { errors[row.originLineId] = `Máximo disponible: ${formatQty(row.availableQty, row.unit)}.`; continue; }
    try { validateSaleQuantity(quantity, normalizeSaleUnit(row.unit)); }
    catch { errors[row.originLineId] = "La unidad requiere una cantidad entera."; continue; }
    if (!row.itemId || row.originalQty <= 0 || !Number.isFinite(row.lineTotal) || row.lineTotal < 0 || (!internal && (row.taxPct === null || !Number.isFinite(row.taxPct) || row.taxPct < 0))) {
      errors[row.originLineId] = "No se pudo verificar el producto y su valor original."; continue;
    }
    byItem.set(row.itemId, (byItem.get(row.itemId) ?? 0) + quantity);
    // Match backend residual allocation on the immutable original line.
    // Final quantities consume the exact outstanding cents; internal returns are inventory only.
    if (!internal && row.availableAmount === null) { errors[row.originLineId] = "Valor histórico pendiente sin verificar."; continue; }
    const priorGross = internal ? 0 : row.lineTotal - row.availableAmount!;
    const amountCents = internal ? 0 : cents(row.lineTotal * (row.returnedQty + quantity) / row.originalQty) - cents(priorGross);
    const amount = amountCents / 100;
    if (row.availableAmount !== null && amountCents > cents(row.availableAmount)) { errors[row.originLineId] = "El importe supera el valor histórico pendiente."; continue; }
    totalCents += amountCents;
    netCents += internal ? 0 : cents((priorGross + amount) / (1 + (row.taxPct ?? 0) / 100)) - cents(priorGross / (1 + (row.taxPct ?? 0) / 100));
    quantities.push({ origin_line_id: row.originLineId, quantity });
    chosen.push({ row, quantity, amount });
  }
  for (const [itemId, quantity] of byItem) if (quantity > (availableByItem.get(itemId) ?? 0) + 0.0000001) {
    for (const row of rows.filter(row => row.itemId === itemId && (Number(selection[row.originLineId]) || 0) > 0)) errors[row.originLineId] = "El total seleccionado del producto supera lo pendiente.";
  }
  for (const id of Object.keys(selection)) if (!ids.has(id) && Number(selection[id]) > 0) errors[id] = "Una línea ya no está disponible. Revisá la devolución.";
  const availabilityKnown = rows.every(row => row.availableAmount !== null && !row.blockedReason);
  const remaining = internal ? 0 : availabilityKnown ? rows.reduce((sum, row) => sum + cents(row.availableAmount!), 0) / 100 : null;
  return { errors, quantities, chosen, total: totalCents / 100, subtotal: netCents / 100, tax: (totalCents - netCents) / 100, remaining, after: remaining === null ? null : (cents(remaining) - totalCents) / 100, valid: Object.keys(errors).length === 0 && quantities.length > 0 };
}

export function isMissingRemitoRpc(error: unknown, name: string) {
  const e = error as { code?: unknown; message?: unknown } | null;
  return e?.code === "PGRST202" || (e?.code === "42883" && typeof e.message === "string" && e.message.includes(name + "(") && /does not exist|no existe/i.test(e.message));
}
export const isDocumentId = (value: string | null): value is string => Boolean(value && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value));
