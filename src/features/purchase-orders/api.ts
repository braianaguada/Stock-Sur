import { fetchAllPages } from "@/lib/supabase-pagination";
import { supabase } from "@/integrations/supabase/client";
import type {
  CreateSupplierPurchaseOrderInput,
  PurchaseOrderStatus,
  SupplierPurchaseOrder,
  SupplierPurchaseOrderLine,
  UpdateSupplierPurchaseOrderDraftInput,
} from "@/features/purchase-orders/types";

type QueryResult<T> = PromiseLike<{ data: T | null; error: { message: string; code?: string } | null }>;
type PurchaseOrderClient = {
  rpc: (
    name:
      | "save_manual_purchase_order"
      | "create_supplier_purchase_order"
      | "update_supplier_purchase_order_draft"
      | "transition_supplier_purchase_order"
      | "delete_supplier_purchase_order_draft",
    args: Record<string, unknown>,
  ) => QueryResult<SupplierPurchaseOrder | null>;
  from: (table: "supplier_purchase_orders" | "supplier_purchase_order_lines") => {
    select: (columns: string) => {
      eq: (column: string, value: string) => unknown;
    };
  };
};

const client = supabase as unknown as PurchaseOrderClient;

export async function createSupplierPurchaseOrder(input: CreateSupplierPurchaseOrderInput) {
  const { data, error } = await client.rpc("create_supplier_purchase_order", {
    p_company_id: input.companyId,
    p_supplier_id: input.supplierId,
    p_catalog_version_id: input.catalogVersionId,
    p_lines: input.lines.map((line) => ({
      catalog_line_id: line.catalogLineId,
      quantity: line.quantity,
    })),
    p_notes: input.notes ?? null,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("La orden no pudo ser creada");
  return data;
}

export async function fetchSupplierPurchaseOrders(companyId: string, supplierId?: string) {
  type OrdersQuery = {
    eq: (column: string, value: string) => OrdersQuery;
    order: (column: string, options: { ascending: boolean }) => OrdersQuery;
    range: (from: number, to: number) => QueryResult<SupplierPurchaseOrder[]>;
  };
  return fetchAllPages(() => {
    let query = client.from("supplier_purchase_orders").select("*").eq("company_id", companyId) as OrdersQuery;
    if (supplierId) query = query.eq("supplier_id", supplierId);
    return query.order("created_at", { ascending: false }).order("id", { ascending: false });
  });
}

export async function fetchSupplierPurchaseOrderLines(companyId: string, orderId: string) {
  type LinesQuery = {
    eq: (column: string, value: string) => LinesQuery;
    order: (column: string, options: { ascending: boolean }) => LinesQuery;
    range: (from: number, to: number) => QueryResult<SupplierPurchaseOrderLine[]>;
  };
  return fetchAllPages(() => {
    const query = client.from("supplier_purchase_order_lines").select("*").eq("company_id", companyId) as LinesQuery;
    return query.eq("purchase_order_id", orderId).order("line_order", { ascending: true }).order("id", { ascending: true });
  });
}

export async function updateSupplierPurchaseOrderDraft(input: UpdateSupplierPurchaseOrderDraftInput) {
  const { data, error } = await client.rpc("update_supplier_purchase_order_draft", {
    p_company_id: input.companyId,
    p_order_id: input.orderId,
    p_notes: input.notes ?? null,
    p_lines: input.lines.map((line) => ({ line_id: line.lineId, quantity: line.quantity })),
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("El borrador no pudo ser actualizado");
  return data;
}

export async function transitionSupplierPurchaseOrder(
  companyId: string,
  orderId: string,
  targetStatus: Extract<PurchaseOrderStatus, "SENT" | "CANCELLED">,
) {
  const { data, error } = await client.rpc("transition_supplier_purchase_order", {
    p_company_id: companyId,
    p_order_id: orderId,
    p_target_status: targetStatus,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("El estado de la orden no pudo ser actualizado");
  return data;
}

export async function deleteSupplierPurchaseOrderDraft(companyId: string, orderId: string) {
  const { error } = await client.rpc("delete_supplier_purchase_order_draft", {
    p_company_id: companyId,
    p_order_id: orderId,
  });
  if (error) throw new Error(error.message);
}

export interface ManualPurchaseOrderInput {
  companyId: string; requestId: string; orderId: string | null; supplierId: string;
  form: Record<string, string>;
  lines: Array<{ description: string; code: string; quantity: number; unit_cost: number; currency: "ARS" | "USD" }>;
}
export class ManualPurchaseOrderError extends Error {
  constructor(message: string, public readonly definiteRejection: boolean) { super(message); }
}
export async function saveManualPurchaseOrder(input: ManualPurchaseOrderInput) {
  const { data, error } = await client.rpc("save_manual_purchase_order", { p_company_id: input.companyId, p_request_id: input.requestId, p_order_id: input.orderId, p_supplier_id: input.supplierId, p_form: input.form, p_lines: input.lines });
  if (error) throw new ManualPurchaseOrderError(error.message, Boolean(error.code && /^(22|23|40|42|P0)/.test(error.code)));
  if (!data || data.company_id !== input.companyId || data.supplier_id !== input.supplierId || !data.id || (input.orderId ? data.id !== input.orderId : (data as SupplierPurchaseOrder & {request_id?:string}).request_id !== input.requestId)) throw new ManualPurchaseOrderError("La respuesta no permite comprobar que el guardado corresponde a esta orden.", false);
  return data;
}
