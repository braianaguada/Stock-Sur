import { orderAmountBreakdown } from "../amounts";
import { displayStatus, type OrderDisplayStatus } from "../receipts";
import type { PurchaseOrderCurrency, SupplierPurchaseOrder, SupplierPurchaseOrderLine } from "../types";

export const orderStates = ["ALL", "DRAFT", "SENT", "PARTIAL", "COMPLETE", "CLOSED", "CANCELLED"] as const;
export type OrderFilterState = typeof orderStates[number];
export type OrderFilters = { search: string; supplier: string; status: OrderFilterState; currency: "ALL" | PurchaseOrderCurrency; from: string; to: string };
export const emptyOrderFilters: OrderFilters = { search: "", supplier: "ALL", status: "ALL", currency: "ALL", from: "", to: "" };
export const fold = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es-AR").trim();
export const dateKey = (date: string) => {
  const value = new Date(date);
  if (Number.isNaN(value.valueOf())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(value);
  const part = (type: string) => parts.find(p => p.type === type)?.value ?? "";
  return [part("year"), part("month"), part("day")].join("-");
};
export const dateLabel = (date: string) => dateKey(date).split("-").reverse().join("/") || "—";
export const money = (currency: string, value: number) => Number.isFinite(value)
  ? `${currency} ${value.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  : "Sin verificar";

export function filterOrders(orders: SupplierPurchaseOrder[], filters: OrderFilters) {
  if (filters.from && filters.to && filters.from > filters.to) return [];
  const needle = fold(filters.search).replace(/^oc\s*#?\s*/, "").replace(/^#/, "");
  return orders.filter(order => {
    if (filters.status !== "ALL" && displayStatus(order) !== filters.status) return false;
    if (filters.supplier !== "ALL" && order.supplier_id !== filters.supplier) return false;
    if (filters.currency !== "ALL" && !Object.prototype.hasOwnProperty.call(order.totals_by_currency, filters.currency)) return false;
    const date = dateKey(order.created_at);
    if ((filters.from && (!date || date < filters.from)) || (filters.to && (!date || date > filters.to))) return false;
    return !needle || fold(`${order.order_number} ${order.supplier_name_snapshot}`).includes(needle);
  });
}

export function countOrderStates(orders: SupplierPurchaseOrder[]) {
  const counts: Record<OrderDisplayStatus, number> = { DRAFT: 0, SENT: 0, PARTIAL: 0, COMPLETE: 0, CLOSED: 0, CANCELLED: 0 };
  for (const order of orders) counts[displayStatus(order)]++;
  return counts;
}

// These are ordered amounts, not receipts or accounts payable. Never add currencies.
export function orderedAmounts(orders: SupplierPurchaseOrder[]) {
  const totals: Partial<Record<PurchaseOrderCurrency, number>> = {};
  for (const order of orders) {
    if (order.status === "CANCELLED") continue;
    for (const [currency, net] of Object.entries(order.totals_by_currency)) {
      if ((currency !== "ARS" && currency !== "USD") || typeof net !== "number" || !Number.isFinite(net)) continue;
      totals[currency] = (totals[currency] ?? 0) + orderAmountBreakdown(net, order).total;
    }
  }
  return totals;
}

export function receiptProgress(lines: SupplierPurchaseOrderLine[]) {
  if (!lines.length || lines.some(line => !Number.isFinite(line.received_quantity) || Number(line.received_quantity) < 0 || Number(line.received_quantity) > Number(line.quantity) || !Number.isFinite(line.quantity) || line.quantity <= 0)) return null;
  const complete = lines.filter(line => Number(line.received_quantity) === Number(line.quantity)).length;
  const partial = lines.filter(line => Number(line.received_quantity) > 0 && Number(line.received_quantity) < Number(line.quantity)).length;
  return { complete, partial, pending: lines.length - complete - partial, total: lines.length };
}

export function orderMessage(order: SupplierPurchaseOrder, lines: SupplierPurchaseOrderLine[]) {
  const products = lines.map(line => `• ${line.quantity} × ${line.product_name_snapshot}${line.supplier_code_snapshot ? ` (cód. ${line.supplier_code_snapshot})` : ""}${line.presentation_raw_snapshot ? ` – ${line.presentation_raw_snapshot}` : ""}`);
  return [`Hola, compartimos el pedido OC #${order.order_number} para confirmar disponibilidad, precios y plazo de entrega:`, "", ...products, "", ...(order.notes ? [`Notas: ${order.notes}`, ""] : []), "Gracias."].join("\n");
}

