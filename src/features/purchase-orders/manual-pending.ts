import type { ManualPurchaseOrderInput } from "./api";

const uuid = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
export const manualOrderPendingKey = (company: string, actor: string, user: string, orderId: string | null) =>
  ["stock-sur.manual-order.pending.v1", company, actor, user, orderId ?? "new"].join(":");

export function readManualOrderPending(key: string, companyId: string, orderId: string | null): ManualPurchaseOrderInput | null {
  const raw = sessionStorage.getItem(key);
  if (!raw) return null;
  const data = JSON.parse(raw) as ManualPurchaseOrderInput;
  if (!data || data.companyId !== companyId || data.orderId !== orderId || !uuid(data.requestId) || !uuid(data.supplierId)
    || !data.form || typeof data.form !== "object" || Array.isArray(data.form)
    || Object.entries(data.form).some(([key,value])=>key.length>100 || typeof value!=="string" || value.length>240)
    || !data.form.date || !Array.isArray(data.lines) || data.lines.length<1 || data.lines.length>200
    || data.lines.some(line=>!line || typeof line.description!=="string" || !line.description.trim() || line.description.length>240
      || typeof line.code!=="string" || line.code.length>100 || !Number.isInteger(line.quantity) || line.quantity<1 || line.quantity>1000000
      || !Number.isFinite(line.unit_cost) || line.unit_cost<0.01 || line.unit_cost>1_000_000_000 || !["ARS","USD"].includes(line.currency))) {
    throw new Error("No se pudo recuperar con seguridad la operación anterior. Revisá el historial de órdenes antes de cargar otra.");
  }
  return data;
}

export function persistManualOrderPending(key: string, input: ManualPurchaseOrderInput) {
  const serialized=JSON.stringify(input);
  sessionStorage.setItem(key,serialized);
  if (sessionStorage.getItem(key)!==serialized) throw new Error("No se pudo conservar la operación para recuperarla después de una recarga.");
}
