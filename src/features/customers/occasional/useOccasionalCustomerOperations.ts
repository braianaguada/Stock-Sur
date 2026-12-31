import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/query-keys";
import {
  buildOccasionalOperations, isEligibleOccasionalDocument,
  type OccasionalAdjustment, type OccasionalClosure, type OccasionalFiscalDocument, type OccasionalFiscalSource, type OccasionalRemito, type OccasionalSale,
} from "./operations";

type PageResult = { data: unknown[] | null; error: unknown; count: number | null };
type QueryBuilder = {
  select: (columns: string, options: { count: "exact" }) => QueryBuilder;
  eq: (column: string, value: unknown) => QueryBuilder;
  is: (column: string, value: null) => QueryBuilder;
  in: (column: string, values: string[]) => QueryBuilder;
  gte: (column: string, value: string) => QueryBuilder;
  lte: (column: string, value: string) => QueryBuilder;
  order: (column: string, options?: { ascending: boolean }) => QueryBuilder;
  range: (from: number, to: number) => PromiseLike<PageResult>;
};
export type OccasionalQueryClient = { from: (table: string) => QueryBuilder };
const occasionalDb = supabase as unknown as OccasionalQueryClient;

export type OccasionalAccess = { documents: boolean; cash: boolean; fiscal: boolean };
const PAGE_SIZE = 500;
const CHUNK_SIZE = 75;
const DOC_COLUMNS = "id, doc_type, customer_id, customer_kind, internal_remito_type, customer_name, point_of_sale, document_number, issue_date, created_at, status, total, origin_document_id, source_document_number_snapshot, technician_id, external_invoice_number, external_invoice_status";
const SALE_COLUMNS = "id, sold_at, business_date, amount_total, payment_method, receipt_kind, status, document_id, customer_id, closure_id, receipt_reference, customer_name_snapshot, notes";
const FISCAL_COLUMNS = "id, source_type, source_id, source_remito_id, related_billing_document_id, document_kind, invoice_type, fiscal_status, total, voucher_full_number, created_at";

export function validOccasionalRange(from: string, to: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to;
}

/** Exact count and stable ID order, including server limits smaller than requested pages.
 * Reject changing/partial results instead of returning incomplete accounting figures. */
async function fetchCompleteOccasionalRows<T extends { id: string }>(
  createQuery: () => QueryBuilder, sourceLabel: string,
): Promise<T[]> {
  const rows: T[] = [];
  const seen = new Set<string>();
  let count: number | null = null;
  for (;;) {
    const { data, error, count: receivedCount } = await createQuery().order("id", { ascending: true }).range(rows.length, rows.length + PAGE_SIZE - 1);
    if (error) {
      const details = typeof error === "object" && error !== null && "message" in error ? String(error.message) : "";
      throw new Error(`No se pudo consultar ${sourceLabel}.${details ? ` ${details}` : ""}`);
    }
    if (receivedCount === null || !Number.isSafeInteger(receivedCount) || receivedCount < 0) {
      throw new Error(`No se pudo verificar la cantidad de registros de ${sourceLabel}.`);
    }
    if (count !== null && count !== receivedCount) {
      throw new Error(`Los registros de ${sourceLabel} cambiaron durante la consulta. Volvé a intentarlo.`);
    }
    count = receivedCount;
    for (const row of (data ?? []) as T[]) {
      if (!row.id || seen.has(row.id)) throw new Error(`Los registros de ${sourceLabel} cambiaron durante la consulta. Volvé a intentarlo.`);
      seen.add(row.id);
      rows.push(row);
    }
    if (rows.length === count) return rows;
    if (rows.length > count || !data?.length) {
      throw new Error(`La consulta de ${sourceLabel} quedó incompleta. Volvé a intentarlo.`);
    }
  }
}

const uniqueIds = (ids: Array<string | null | undefined>) => [...new Set(ids.filter((id): id is string => Boolean(id)))];
const uniqueRows = <T extends { id: string }>(rows: T[]) => [...new Map(rows.map(row => [row.id, row])).values()];

async function fetchByIds<T extends { id: string }>(
  values: string[], sourceLabel: string, createQuery: (chunk: string[]) => QueryBuilder,
): Promise<T[]> {
  const rows: T[] = [];
  for (let i = 0; i < values.length; i += CHUNK_SIZE) {
    const chunk = values.slice(i, i + CHUNK_SIZE);
    rows.push(...await fetchCompleteOccasionalRows<T>(() => createQuery(chunk), sourceLabel));
  }
  return uniqueRows(rows);
}

export async function loadOccasionalCustomerOperations(
  db: OccasionalQueryClient, companyId: string, from: string, to: string, access: OccasionalAccess,
) {
  if (!access.documents) throw new Error("No tenés permiso para consultar Documentos de esta empresa.");
  if (!validOccasionalRange(from, to)) throw new Error("Seleccioná un período válido.");
  const remitos = await fetchCompleteOccasionalRows<OccasionalRemito>(() => db.from("documents")
    .select(DOC_COLUMNS, { count: "exact" })
    .eq("company_id", companyId).is("customer_id", null).eq("customer_kind", "GENERAL")
    .is("technician_id", null).is("internal_remito_type", null).eq("status", "EMITIDO")
    .in("doc_type", ["REMITO", "REMITO_DEVOLUCION"]).gte("issue_date", from).lte("issue_date", to), "documentos emitidos");
  const knownDocumentIds = new Set(remitos.map(document => document.id));
  const originIds = uniqueIds(remitos.filter(document => document.doc_type === "REMITO_DEVOLUCION")
    .map(document => document.origin_document_id)).filter(id => !knownDocumentIds.has(id));
  // Origins can be outside the filtered period. Preserve classification of contradictory older records.
  const origins = await fetchByIds<OccasionalRemito>(originIds, "remitos de origen", ids => db.from("documents")
    .select(DOC_COLUMNS, { count: "exact" }).eq("company_id", companyId).in("id", ids));

  const eligibleRemitos = [...remitos, ...origins].filter(document => isEligibleOccasionalDocument(document) && document.doc_type === "REMITO");
  const saleDocumentIds = uniqueIds(eligibleRemitos.map(document => document.id));
  const returnIds = uniqueIds(remitos.filter(document => document.doc_type === "REMITO_DEVOLUCION").map(document => document.id));
  const externalReferences = uniqueIds(eligibleRemitos.filter(doc => doc.external_invoice_status === "ACTIVE" && doc.external_invoice_number === doc.external_invoice_number?.trim()).map(doc => doc.external_invoice_number));
  const [directSales, adjustments, externalReferenceDocuments, externalSales] = access.cash ? await Promise.all([
    fetchByIds<OccasionalSale>(saleDocumentIds, "ventas de caja asociadas", ids => db.from("cash_sales")
      .select(SALE_COLUMNS, { count: "exact" }).eq("company_id", companyId).in("document_id", ids)),
    fetchByIds<OccasionalAdjustment>(returnIds, "ajustes comerciales asociados", ids => db.from("cash_adjustments")
      .select("id, document_id, customer_id, refund_origin_cash_sale_id, business_date, closure_id, amount_total, signed_amount, cancelled_at, adjustment_kind", { count: "exact" })
      .eq("company_id", companyId).in("document_id", ids).is("cancelled_at", null).eq("adjustment_kind", "REMITO_DEVOLUCION")),
    fetchByIds<OccasionalRemito>(externalReferences, "referencias externas verificables", refs => db.from("documents")
      .select(DOC_COLUMNS, { count: "exact" }).eq("company_id", companyId).eq("doc_type", "REMITO").eq("status", "EMITIDO").eq("external_invoice_status", "ACTIVE").in("external_invoice_number", refs)),
    fetchByIds<OccasionalSale>(externalReferences, "ventas con factura externa asociada", refs => db.from("cash_sales")
      .select(SALE_COLUMNS, { count: "exact" }).eq("company_id", companyId).eq("receipt_kind", "FACTURA").in("receipt_reference", refs)),
  ]) : [[], [], [], []];
  const sales = uniqueRows([...directSales, ...externalSales]);

  const closures = access.cash ? await fetchByIds<OccasionalClosure>(
    uniqueIds([...sales, ...adjustments].map(row => row.closure_id)), "cierres asociados", ids => db.from("cash_closures")
      .select("id, status", { count: "exact" }).eq("company_id", companyId).in("id", ids),
  ) : [];

  // Fiscal data is a separate view of the same document cohort, never a second sale.
  // Only exact relationships are queried; no all-history scan and no date truncation of a linked invoice/NC.
  // Without cash permission invoices missing source_remito_id cannot be verified, so fiscal is unavailable.
  const fiscalAvailable = access.cash && access.fiscal;
  const fiscalRemitoIds = uniqueIds(remitos.filter(document => isEligibleOccasionalDocument(document) && document.doc_type === "REMITO").map(document => document.id));
  const saleIds = uniqueIds(sales.map(sale => sale.id));
  let fiscalDocuments: OccasionalFiscalDocument[] = [];
  let fiscalSourceSales: OccasionalFiscalSource[] = [];
  if (fiscalAvailable) {
    const [byRemito, bySale] = await Promise.all([
      fetchByIds<OccasionalFiscalDocument>(fiscalRemitoIds, "facturas B vinculadas", ids => db.from("billing_documents")
        .select(FISCAL_COLUMNS, { count: "exact" }).eq("company_id", companyId).eq("invoice_type", "FACTURA_B")
        .eq("document_kind", "INVOICE").in("source_remito_id", ids)),
      fetchByIds<OccasionalFiscalDocument>(saleIds, "facturas B vinculadas a ventas", ids => db.from("billing_documents")
        .select(FISCAL_COLUMNS, { count: "exact" }).eq("company_id", companyId).eq("invoice_type", "FACTURA_B")
        .eq("document_kind", "INVOICE").in("source_id", ids)),
    ]);
    const invoices = uniqueRows([...byRemito, ...bySale]);
    const knownSaleIds = new Set(sales.map(sale => sale.id));
    const missingSourceIds = uniqueIds(invoices.map(document => document.source_id)).filter(id => !knownSaleIds.has(id));
    const [credits, sourceSales] = await Promise.all([
      fetchByIds<OccasionalFiscalDocument>(invoices.map(document => document.id), "notas de crédito B vinculadas", ids => db.from("billing_documents")
        .select(FISCAL_COLUMNS, { count: "exact" }).eq("company_id", companyId).eq("invoice_type", "NOTA_CREDITO_B")
        .eq("document_kind", "CREDIT_NOTE").in("related_billing_document_id", ids)),
      fetchByIds<OccasionalFiscalSource>(missingSourceIds, "origen fiscal de ventas", ids => db.from("cash_sales")
        .select("id, document_id", { count: "exact" }).eq("company_id", companyId).in("id", ids)),
    ]);
    fiscalDocuments = uniqueRows([...invoices, ...credits]);
    fiscalSourceSales = sourceSales;
  }

  return { remitos, origins, externalReferenceDocuments, sales, fiscalSourceSales, adjustments, closures, billingDocuments: fiscalDocuments };
}

export function useOccasionalCustomerOperations(companyId: string | null, from: string, to: string, access: OccasionalAccess) {
  const cashAvailable = access.cash;
  const fiscalAvailable = access.cash && access.fiscal;
  const query = useQuery({
    queryKey: [...queryKeys.customers.occasionalOperations(companyId, from, to), access.documents, cashAvailable, fiscalAvailable],
    enabled: Boolean(companyId && access.documents && validOccasionalRange(from, to)),
    queryFn: () => loadOccasionalCustomerOperations(occasionalDb, companyId!, from, to, access),
  });
  const data = query.isError ? undefined : query.data;
  const operations = useMemo(() => data ? buildOccasionalOperations({ ...data, cashAvailable, fiscalAvailable }) : [],
    [data, cashAvailable, fiscalAvailable]);
  return { ...query, operations, cashAvailable, fiscalAvailable };
}
