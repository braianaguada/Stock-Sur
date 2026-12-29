import { supabase } from "@/integrations/supabase/client";
import { fetchAllPages } from "@/lib/supabase-pagination";
import { validateSaleQuantity } from "@/lib/stock-quantity";
import type { SupplierPurchaseOrder, SupplierPurchaseOrderLine } from "./types";

export type ReceiptStatus = "NONE" | "PARTIAL" | "COMPLETE" | "CLOSED";
export type OrderDisplayStatus = "DRAFT" | "SENT" | "CANCELLED" | "PARTIAL" | "COMPLETE" | "CLOSED";
export const ORDER_DISPLAY_LABELS: Record<OrderDisplayStatus, string> = {
  DRAFT: "Borrador", SENT: "Enviada", CANCELLED: "Cancelada",
  PARTIAL: "Recepción parcial", COMPLETE: "Recibida", CLOSED: "Saldo cerrado",
};
export function displayStatus(order: SupplierPurchaseOrder): OrderDisplayStatus {
  return order.status === "SENT" && order.receipt_status && order.receipt_status !== "NONE" ? order.receipt_status : order.status;
}
export function orderStatusTone(order: SupplierPurchaseOrder) {
  const status = displayStatus(order);
  return status === "COMPLETE" ? "success" : status === "PARTIAL" ? "warning" : status === "SENT" ? "info" : "muted";
}
export type ReceiptItem = { id: string; sku: string; name: string; unit: string };
export type ReceiptLineInput = {
  order_line_id: string; item_id: string; sku: string; stock_unit: string;
  quantity: number; conversion_factor: number; currency: "ARS" | "USD";
  net_cost_per_order_unit: number; exchange_rate: number;
};
export type ReceiptInput = { companyId: string; orderId: string; requestId: string; reference: string; lines: ReceiptLineInput[] };
export type Receipt = { id: string; request_id: string; reference: string | null; received_at: string; received_by: string };
export type ReceiptLine = Omit<ReceiptLineInput,"net_cost_per_order_unit"|"exchange_rate"|"order_line_id"> & {
  order_line_id: string|null;net_cost_per_order_unit:number|null;exchange_rate:number|null;
  id: string; receipt_id: string; item_sku_snapshot: string; item_name_snapshot: string;
  stock_unit_snapshot: string; stock_quantity: number; unit_cost_ars: number|null; movement_id: string;
};
export function remaining(line: SupplierPurchaseOrderLine) { return Number(line.quantity) - Number(line.received_quantity ?? 0); }
export function validateReceiptLine(line: ReceiptLineInput, orderLine: SupplierPurchaseOrderLine) {
  if (!line.item_id || !line.sku || !line.stock_unit || line.currency !== orderLine.currency) throw new Error("Confirmá el ítem, unidad y moneda.");
  if (!Number.isInteger(line.quantity) || line.quantity <= 0 || line.quantity > remaining(orderLine)) throw new Error("Revisá la cantidad pendiente de la orden.");
  if (!Number.isFinite(line.conversion_factor) || line.conversion_factor <= 0 || line.conversion_factor > 1e9 || Math.abs(line.conversion_factor - Number(line.conversion_factor.toFixed(6))) > 1e-10) throw new Error("Ingresá un factor positivo de hasta seis decimales.");
  if (!Number.isFinite(line.net_cost_per_order_unit) || line.net_cost_per_order_unit < 0 || line.net_cost_per_order_unit > 1e12 || !Number.isFinite(line.exchange_rate) || line.exchange_rate <= 0 || line.exchange_rate > 1e9 || (line.currency === "ARS" && line.exchange_rate !== 1)) throw new Error("Confirmá el costo neto y tipo de cambio.");
  const stockQuantity = line.quantity * line.conversion_factor;
  if (Math.abs(stockQuantity - Number(stockQuantity.toFixed(3))) > 1e-8) throw new Error("El ingreso al stock admite hasta tres decimales.");
  validateSaleQuantity(Number(stockQuantity.toFixed(3)), line.stock_unit);
  return { stockQuantity, unitCostArs: line.net_cost_per_order_unit * line.exchange_rate / line.conversion_factor, totalArs: line.quantity * line.net_cost_per_order_unit * line.exchange_rate };
}

type Result<T> = PromiseLike<{ data: T | null; error: { message: string; code?: string } | null }>;
type RowsQuery<T> = { eq: (column: string, value: string) => RowsQuery<T>; order: (column: string, options: { ascending: boolean }) => RowsQuery<T>; range: (from: number, to: number) => Result<T[]> };
const client = supabase as unknown as {
  from: <T>(table: string) => { select: (columns: string) => RowsQuery<T> };
  rpc: <T>(name: string, args: Record<string, unknown>) => Result<T>;
};
export const receiptKeys = {
  history: (company: string, order: string) => ["purchase-receipts", company, order] as const,
  items: (company: string, search: string) => ["purchase-receipt-items", company, search] as const,
};
export async function fetchReceiptHistory(company: string, order: string) {
  const [receipts, lines] = await Promise.all([
    fetchAllPages(() => client.from<Receipt>("purchase_order_receipts").select("id,request_id,reference,received_at,received_by").eq("company_id", company).eq("purchase_order_id", order).order("received_at", { ascending: false }).order("id", { ascending: false })),
    fetchAllPages(() => client.from<ReceiptLine>("purchase_order_receipt_lines").select("*").eq("company_id", company).eq("purchase_order_id", order).order("id", { ascending: true })),
  ]);
  return { receipts, lines };
}
export async function searchReceiptItems(company: string, search: string) {
  const { data, error } = await supabase.rpc("search_items", { p_company_id: company, p_query: search, p_limit: 20 });
  if (error) throw error;
  return (data ?? []) as ReceiptItem[];
}
export class ReceiptRpcError extends Error {
  constructor(message: string, public readonly definiteRejection: boolean) { super(message); }
}
export async function registerReceipt(input: ReceiptInput) {
  const { data, error } = await client.rpc<Receipt>("register_purchase_order_receipt", {
    p_company_id: input.companyId, p_order_id: input.orderId, p_request_id: input.requestId, p_reference: input.reference, p_lines: input.lines,
  });
  if (error) throw new ReceiptRpcError(error.message, Boolean(error.code && /^(22|23|40|42|P0)/.test(error.code)));
  if (!data) throw new ReceiptRpcError("No recibimos confirmación del servidor.", false);
  return data;
}
export async function closeReceiptRemainder(companyId: string, orderId: string, reason: string) {
  const { error } = await client.rpc<SupplierPurchaseOrder>("close_purchase_order_remainder", { p_company_id: companyId, p_order_id: orderId, p_reason: reason });
  if (error) throw new Error(error.message);
}
const prefix = "stock-sur.purchase-receipt.pending.v1:";
export function receiptStorageKey(company: string, actor: string, user: string, order: string) {
  return prefix + [company, actor, user, order].join(":");
}
export function persistPendingReceipt(key: string, input: ReceiptInput) {
  sessionStorage.setItem(key, JSON.stringify(input));
  if (sessionStorage.getItem(key) !== JSON.stringify(input)) throw new Error("No se pudo conservar la operación para recuperar ante una recarga.");
}
export function readPendingReceipt(key: string, company: string, order: string): ReceiptInput | null {
  const raw = sessionStorage.getItem(key);
  if (!raw) return null;
  const parsed = JSON.parse(raw) as ReceiptInput;
  const uuid = (value: unknown) => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
  if (!parsed || typeof parsed !== "object" || parsed.companyId !== company || parsed.orderId !== order || !uuid(parsed.requestId) || typeof parsed.reference !== "string" || !Array.isArray(parsed.lines) || !parsed.lines.length || parsed.lines.length > 5000) throw new Error("La recuperación de la recepción no es válida. Revisá el historial.");
  if (parsed.reference.length > 250 || new Set(parsed.lines.map(line => line?.order_line_id)).size !== parsed.lines.length || parsed.lines.some(line =>
    !line || !uuid(line.order_line_id) || !uuid(line.item_id) || typeof line.sku !== "string" || typeof line.stock_unit !== "string" ||
    !["ARS", "USD"].includes(line.currency) || !Number.isInteger(line.quantity) || line.quantity <= 0 ||
    !Number.isFinite(line.conversion_factor) || line.conversion_factor <= 0 ||
    !Number.isFinite(line.net_cost_per_order_unit) || line.net_cost_per_order_unit < 0 ||
    !Number.isFinite(line.exchange_rate) || line.exchange_rate <= 0
  )) throw new Error("Los datos de la recepción recuperada no son válidos. Revisá el historial.");
  return parsed;
}
