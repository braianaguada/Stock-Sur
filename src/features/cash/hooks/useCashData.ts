import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { formatDocumentNumber } from "@/lib/formatters";
import { queryKeys } from "@/lib/query-keys";
import type {
  CashClosureHistoryRow,
  CashClosureRow,
  CashExpenseRow,
  CashAdjustmentRow,
  CashMovementRow,
  CashSaleRow,
  CustomerOption,
  DocumentEventQuickRow,
  DocumentLineQuickRow,
  DocumentQuickRow,
  RemitoOption,
  SituationFilter,
} from "../types";
import { fetchAllCashRows } from "../lib/fetchAllCashRows";
import { isCommercialCashRemito, isCommercialCashReturn, matchingCashReferences, chunkCashReferences } from "../lib/cash-remito-selection";
import { cashDocumentDateFilter } from "../lib/cashBusinessDateFilter";
import { buildCashSummary, getClosureSituationWithClosure } from "../utils";

type UseCashDataParams = {
  businessDate: string;
  detailDocumentId: string | null;
  detailReceiptReference: string | null;
  selectedClosureId: string | null;
  situationFilter: SituationFilter;
  currentCompanyId: string | null;
  readOnly?: boolean;
  enableDocumentSelection?: boolean;
  enableHistory?: boolean;
};

export async function loadCashClosureForDate(companyId: string, date: string): Promise<CashClosureRow | null> {
  const { data, error } = await supabase
    .from("cash_closures").select("*").eq("company_id", companyId).eq("business_date", date).maybeSingle();
  if (error) throw error;
  return (data as CashClosureRow | null) ?? null;
}

// This endpoint is only invoked from an explicit, authorized opening action.
// Company/date is the idempotency key; a reload only reads.
export async function openCashClosureForDate(companyId: string, date: string): Promise<CashClosureRow> {
  const { data, error } = await supabase.rpc("open_cash_closure", {
    p_business_date: date, p_company_id: companyId,
  });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || row.company_id !== companyId || row.business_date !== date) throw new Error("No se pudo confirmar la apertura de Caja.");
  return row as CashClosureRow;
}

export function buildLiveOpenClosure(closure: CashClosureRow | null, sales: CashSaleRow[], expenses: CashExpenseRow[], adjustments: CashAdjustmentRow[]): CashClosureRow | null {
  if (!closure || closure.status === "CERRADO") return closure;
  // Mirror the existing SQL closure calculation; keep the actual stored ID and counts.
  const values = buildCashSummary(sales, expenses, adjustments.filter(row => row.payment_method === "SERVICIOS_REMITO"));
  const money = (n:number) => Math.round((n+Number.EPSILON)*100)/100;
  return {
    ...closure,
    expected_cash_remito_total: money(values.efectivoRemito),
    expected_cash_facturable_total: money(values.efectivoFacturable),
    expected_services_remito_total: money(values.serviciosRemito),
    expected_cash_sales_total: money(values.efectivoAntesGastos),
    expected_point_sales_total: money(values.point),
    expected_transfer_sales_total: money(values.transferencia),
    expected_account_sales_total: money(values.cuentaCorriente),
    expected_cash_expenses_total: money(values.gastosEfectivo),
    expected_account_expenses_total: money(values.gastosNoEfectivo),
    expected_sales_total: money(values.total),
    expected_cash_to_render: money(values.efectivoNetoEsperado),
    expected_non_cash_total: money(values.serviciosRemito+values.point+values.transferencia+values.cuentaCorriente),
    cash_difference: closure.counted_cash_total == null ? null : money(closure.counted_cash_total-values.efectivoNetoEsperado),
    point_difference: closure.counted_point_total == null ? null : money(closure.counted_point_total-values.point),
    transfer_difference: closure.counted_transfer_total == null ? null : money(closure.counted_transfer_total-values.transferencia),
  };
}

export function useCashData({
  businessDate,
  detailDocumentId,
  detailReceiptReference,
  selectedClosureId,
  situationFilter,
  currentCompanyId,
  readOnly = false,
  enableDocumentSelection = !readOnly,
  enableHistory = true,
}: UseCashDataParams) {
  const qc = useQueryClient();
  const documentSelectionEnabled = Boolean(currentCompanyId && !readOnly && enableDocumentSelection);
  const customersQuery = useQuery({
    queryKey: queryKeys.cash.customers(currentCompanyId),
    enabled: documentSelectionEnabled,
    queryFn: async () => {
      return fetchAllCashRows<CustomerOption>((from, to) => supabase
        .from("customers")
        .select("id, name, cuit", { count: "exact" })
        .eq("company_id", currentCompanyId!)
        .order("name")
        .order("id", { ascending: true })
        .range(from, to).overrideTypes<CustomerOption[], { merge: false }>());
    },
  });

  const salesQuery = useQuery({
    queryKey: queryKeys.cash.sales(currentCompanyId, businessDate),
    enabled: Boolean(currentCompanyId),
    queryFn: async () => {
      return fetchAllCashRows<CashSaleRow>((from, to) => supabase
        .from("cash_sales")
        .select("id, business_date, sold_at, amount_total, payment_method, receipt_kind, status, document_id, closure_id, receipt_reference, customer_name_snapshot, notes", { count: "exact" })
        .eq("company_id", currentCompanyId!)
        .eq("business_date", businessDate)
        .order("sold_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, to).overrideTypes<CashSaleRow[], { merge: false }>());
    },
  });

  const expensesQuery = useQuery({
    queryKey: queryKeys.cash.expenses(currentCompanyId, businessDate),
    enabled: Boolean(currentCompanyId),
    queryFn: async () => {
      return fetchAllCashRows<CashExpenseRow>((from, to) => supabase
        .from("cash_expenses")
        .select("id, company_id, business_date, spent_at, expense_kind, category, amount_total, description, has_receipt, receipt_reference, notes, closure_id, created_by, created_at, updated_at, cancelled_at, cancelled_by", { count: "exact" })
        .eq("company_id", currentCompanyId!)
        .eq("business_date", businessDate)
        .order("spent_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, to).overrideTypes<CashExpenseRow[], { merge: false }>());
    },
  });

  const adjustmentsQuery = useQuery({
    queryKey: queryKeys.cash.adjustments(currentCompanyId, businessDate),
    enabled: Boolean(currentCompanyId),
    queryFn: async () => {
      return fetchAllCashRows<CashAdjustmentRow>((from, to) => supabase
        .from("cash_adjustments")
        .select("id, company_id, business_date, occurred_at, document_id, adjustment_kind, payment_method, amount_total, signed_amount, customer_id, customer_name_snapshot, closure_id, notes, cancelled_at, cancelled_by, created_by, created_at, updated_at", { count: "exact" })
        .eq("company_id", currentCompanyId!)
        .eq("business_date", businessDate)
        .order("occurred_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, to).overrideTypes<CashAdjustmentRow[], { merge: false }>());
    },
  });

  const remitosQuery = useQuery({
    queryKey: queryKeys.cash.remitos(currentCompanyId, businessDate),
    enabled: documentSelectionEnabled,
    queryFn: async () => {
      return fetchAllCashRows<RemitoOption>((from, to) => supabase
        .from("documents")
        .select("id, doc_type, customer_kind, internal_remito_type, customer_id, customer_name, point_of_sale, document_number, issue_date, created_at, status, total, origin_document_id, source_document_number_snapshot, technician_id, external_invoice_number, external_invoice_status, customers(id, company_id, name, cuit, email, phone, is_occasional, customer_fiscal_profiles(*))", { count: "exact" })
        .eq("company_id", currentCompanyId!)
        .eq("doc_type", "REMITO")
        .eq("status", "EMITIDO")
        .neq("customer_kind", "INTERNO")
        .or(cashDocumentDateFilter(businessDate))
        .order("document_number", { ascending: false })
        .order("id", { ascending: true })
        .range(from, to).overrideTypes<RemitoOption[], { merge: false }>());
    },
  });

  const returnsQuery = useQuery({
    queryKey: queryKeys.cash.remitos(currentCompanyId, `${businessDate}:returns`),
    enabled: documentSelectionEnabled,
    queryFn: async () => {
      return fetchAllCashRows<RemitoOption>((from, to) => supabase
        .from("documents")
        .select("id, doc_type, customer_kind, internal_remito_type, customer_id, customer_name, point_of_sale, document_number, issue_date, created_at, status, total, origin_document_id, source_document_number_snapshot, technician_id, external_invoice_number, external_invoice_status, technicians(name)", { count: "exact" })
        .eq("company_id", currentCompanyId!)
        .eq("doc_type", "REMITO_DEVOLUCION")
        .eq("status", "EMITIDO")
        .neq("customer_kind", "INTERNO")
        .or(cashDocumentDateFilter(businessDate))
        .order("document_number", { ascending: false })
        .order("id", { ascending: true })
        .range(from, to).overrideTypes<RemitoOption[], { merge: false }>());
    },
  });

  // Only inspect references for the documents available for this day.
  // Cross-day registration remains protected: lookups span all dates,
  // but are bounded to candidate document IDs / exact invoice numbers.
  const remitos = useMemo(() => (remitosQuery.data ?? []).filter(isCommercialCashRemito), [remitosQuery.data]);
  const returnRemitos = useMemo(() => (returnsQuery.data ?? []).filter(isCommercialCashReturn), [returnsQuery.data]);
  const candidates = useMemo(() => matchingCashReferences(remitos), [remitos]);
  const returnIds = useMemo(() => returnRemitos.map(row => row.id).sort(), [returnRemitos]);
  const allSalesReferencesQuery = useQuery({
    queryKey: [...queryKeys.cash.sales(currentCompanyId, "candidate-references:" + businessDate), candidates],
    enabled: documentSelectionEnabled && remitosQuery.isSuccess,
    queryFn: async () => {
      const load = (field: "document_id" | "receipt_reference", keys: string[]) =>
        fetchAllCashRows((from, to) => supabase.from("cash_sales")
          .select("id, status, document_id, receipt_kind, receipt_reference", { count: "exact" })
          .eq("company_id", currentCompanyId!).neq("status", "ANULADA")
          .in(field, keys).order("id").range(from, to));
      const chunks = await Promise.all([
        ...chunkCashReferences(candidates.ids).map(ids => load("document_id", ids)),
        ...chunkCashReferences(candidates.references).map(refs => load("receipt_reference", refs)),
      ]);
      return [...new Map(chunks.flat().map(row => [row.id, row])).values()];
    },
  });
  const allAdjustmentReferencesQuery = useQuery({
    queryKey: [...queryKeys.cash.adjustments(currentCompanyId, "candidate-references:" + businessDate), returnIds],
    enabled: documentSelectionEnabled && returnsQuery.isSuccess,
    queryFn: async () => (await Promise.all(chunkCashReferences(returnIds).map(ids =>
      fetchAllCashRows((from, to) => supabase.from("cash_adjustments")
        .select("id, document_id, cancelled_at", { count: "exact" })
        .eq("company_id", currentCompanyId!).is("cancelled_at", null).in("document_id", ids)
        .order("id").range(from, to))
    ))).flat(),
  });

  const closureQuery = useQuery({
    // Both query paths are read-only; retain distinct cache keys for consultation.
    queryKey: readOnly ? ["cash-closure-readonly", currentCompanyId, businessDate] : queryKeys.cash.closure(currentCompanyId, businessDate),
    enabled: Boolean(currentCompanyId),
    retry: false,
    queryFn: () => loadCashClosureForDate(currentCompanyId!, businessDate),
  });

  const linkedDocumentQuery = useQuery({
    queryKey: queryKeys.cash.linkedDocument(currentCompanyId, detailDocumentId ?? detailReceiptReference),
    enabled: Boolean(currentCompanyId && (detailDocumentId || detailReceiptReference)),
    queryFn: async () => {
      const baseQuery = supabase
        .from("documents")
        .select("id, doc_type, status, point_of_sale, document_number, issue_date, customer_name, total, notes, external_invoice_number, external_invoice_status")
        .eq("company_id", currentCompanyId!);

      const query = detailDocumentId
        ? baseQuery.eq("id", detailDocumentId)
        : baseQuery
          .eq("doc_type", "REMITO")
          .eq("external_invoice_status", "ACTIVE")
          .eq("external_invoice_number", detailReceiptReference!);

      const { data, error } = await query.maybeSingle();

      if (error) throw error;
      return (data ?? null) as DocumentQuickRow | null;
    },
  });

  const linkedDocumentLinesQuery = useQuery({
    queryKey: queryKeys.cash.linkedDocumentLines(currentCompanyId, detailDocumentId),
    enabled: Boolean(currentCompanyId && detailDocumentId),
    queryFn: async () => {
      if (!detailDocumentId) return [];
      const { data, error } = await supabase
        .from("document_lines")
        .select("id, line_order, description, quantity, unit, unit_price, line_total")
        .eq("document_id", detailDocumentId)
        .order("line_order", { ascending: true });

      if (error) throw error;
      return (data ?? []) as DocumentLineQuickRow[];
    },
  });

  const linkedDocumentEventsQuery = useQuery({
    queryKey: queryKeys.cash.linkedDocumentEvents(currentCompanyId, detailDocumentId),
    enabled: Boolean(currentCompanyId && detailDocumentId),
    queryFn: async () => {
      if (!detailDocumentId) return [];
      const { data, error } = await supabase
        .from("document_events")
        .select("id, event_type, payload, created_at")
        .eq("document_id", detailDocumentId)
        .order("created_at", { ascending: false });

      if (error) throw error;
      return (data ?? []) as DocumentEventQuickRow[];
    },
  });

  const closuresHistoryQuery = useQuery({
    queryKey: queryKeys.cash.closuresHistory(currentCompanyId),
    enabled: Boolean(currentCompanyId && enableHistory),
    queryFn: async () => {
      return fetchAllCashRows<CashClosureHistoryRow>((from, to) => supabase
        .from("cash_closures")
        .select("id, business_date, status, expected_cash_remito_total, expected_cash_facturable_total, expected_services_remito_total, expected_sales_total, expected_cash_to_render, expected_cash_expenses_total, expected_account_expenses_total, expected_point_sales_total, expected_transfer_sales_total, expected_account_sales_total, counted_cash_total, counted_point_total, counted_transfer_total, cash_difference, point_difference, transfer_difference, notes, closed_at", { count: "exact" })
        .eq("company_id", currentCompanyId!)
        .order("business_date", { ascending: false })
        .order("id", { ascending: true })
        .range(from, to).overrideTypes<CashClosureHistoryRow[], { merge: false }>());
    },
  });

  const selectedClosureSalesQuery = useQuery({
    queryKey: queryKeys.cash.closureSales(currentCompanyId, selectedClosureId),
    enabled: Boolean(selectedClosureId && currentCompanyId),
    queryFn: async () => {
      if (!selectedClosureId) return [];
      return fetchAllCashRows<CashSaleRow>((from, to) => supabase
        .from("cash_sales")
        .select("id, sold_at, business_date, amount_total, payment_method, receipt_kind, status, document_id, closure_id, receipt_reference, customer_name_snapshot, notes", { count: "exact" })
        .eq("company_id", currentCompanyId!)
        .eq("closure_id", selectedClosureId)
        .order("sold_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to).overrideTypes<CashSaleRow[], { merge: false }>());
    },
  });

  const selectedClosureAdjustmentsQuery = useQuery({
    queryKey: queryKeys.cash.adjustments(currentCompanyId, selectedClosureId ? `closure:${selectedClosureId}` : "no-closure"),
    enabled: Boolean(selectedClosureId && currentCompanyId),
    queryFn: async () => {
      if (!selectedClosureId) return [];
      return fetchAllCashRows<CashAdjustmentRow>((from, to) => supabase
        .from("cash_adjustments")
        .select("id, company_id, business_date, occurred_at, document_id, adjustment_kind, payment_method, amount_total, signed_amount, customer_id, customer_name_snapshot, closure_id, notes, cancelled_at, cancelled_by, created_by, created_at, updated_at", { count: "exact" })
        .eq("company_id", currentCompanyId!)
        .eq("closure_id", selectedClosureId)
        .order("occurred_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to).overrideTypes<CashAdjustmentRow[], { merge: false }>());
    },
  });

  const sales = useMemo(() => salesQuery.data ?? [], [salesQuery.data]);
  const adjustments = useMemo(() => adjustmentsQuery.data ?? [], [adjustmentsQuery.data]);
  const expenses = useMemo(() => expensesQuery.data ?? [], [expensesQuery.data]);
  const closuresHistory = useMemo(() => closuresHistoryQuery.data ?? [], [closuresHistoryQuery.data]);
  const closuresById = useMemo(
    () => new Map(closuresHistory.map((closure) => [closure.id, closure])),
    [closuresHistory],
  );
  const effectiveClosure = useMemo(() => buildLiveOpenClosure(closureQuery.data ?? null, sales, expenses, adjustments), [closureQuery.data,sales,expenses,adjustments]);
  const hasClosedClosureForDay = effectiveClosure?.status === "CERRADO";
  const summary = useMemo(() => {
    if (!effectiveClosure) {
      return buildCashSummary(sales, expenses, adjustments);
    }

    const efectivoAntesGastos =
      Number(effectiveClosure.expected_cash_remito_total ?? 0) +
      Number(effectiveClosure.expected_cash_facturable_total ?? 0);
    return {
      efectivoRemito: Number(effectiveClosure.expected_cash_remito_total ?? 0),
      efectivoFacturable: Number(effectiveClosure.expected_cash_facturable_total ?? 0),
      serviciosRemito: Number(effectiveClosure.expected_services_remito_total ?? 0),
      point: Number(effectiveClosure.expected_point_sales_total ?? 0),
      transferencia: Number(effectiveClosure.expected_transfer_sales_total ?? 0),
      cuentaCorriente: Number(effectiveClosure.expected_account_sales_total ?? 0),
      total: Number(effectiveClosure.expected_sales_total ?? 0),
      pendientes: sales.filter((sale) => sale.status === "PENDIENTE_COMPROBANTE").length,
      gastosTotal:
        Number(effectiveClosure.expected_cash_expenses_total ?? 0) +
        Number(effectiveClosure.expected_account_expenses_total ?? 0),
      gastosEfectivo: Number(effectiveClosure.expected_cash_expenses_total ?? 0),
      gastosNoEfectivo: Number(effectiveClosure.expected_account_expenses_total ?? 0),
      efectivoAntesGastos,
      efectivoNetoEsperado: Number(effectiveClosure.expected_cash_to_render ?? 0),
    };
  }, [adjustments, effectiveClosure, expenses, sales]);
  const pendingSales = useMemo(
    () => sales.filter((sale) => sale.status === "PENDIENTE_COMPROBANTE"),
    [sales],
  );
  const salesReferenceRows = useMemo(() => allSalesReferencesQuery.data ?? [], [allSalesReferencesQuery.data]);
  const adjustmentReferenceRows = useMemo(
    () => allAdjustmentReferencesQuery.data ?? [],
    [allAdjustmentReferencesQuery.data],
  );
  const assignedRemitoIds = useMemo(
    () => new Set(
      salesReferenceRows
        .filter((sale) => sale.status !== "ANULADA" && sale.document_id)
        .map((sale) => sale.document_id as string),
    ),
    [salesReferenceRows],
  );
  const assignedReturnIds = useMemo(
    () => new Set(
      adjustmentReferenceRows
        .filter((adjustment) => !adjustment.cancelled_at && adjustment.document_id)
        .map((adjustment) => adjustment.document_id as string),
    ),
    [adjustmentReferenceRows],
  );
  const remitoReferenceById = useMemo(
    () =>
      new Map(
        remitos.map((remito) => [
          remito.id,
          formatDocumentNumber(remito.point_of_sale, remito.document_number),
        ]),
      ),
    [remitos],
  );
  const usedReceiptReferences = useMemo(
    () => new Set(
      salesReferenceRows
        .filter((sale) => sale.status !== "ANULADA" && sale.receipt_reference)
        .map((sale) => sale.receipt_reference as string),
    ),
    [salesReferenceRows],
  );
  const availableRemitos = useMemo(
    () =>
      remitos.filter(
        (remito) =>
          !assignedRemitoIds.has(remito.id) &&
          !usedReceiptReferences.has(remitoReferenceById.get(remito.id) ?? "") &&
          !remito.external_invoice_number &&
          remito.external_invoice_status !== "ACTIVE",
      ),
    [remitos, assignedRemitoIds, usedReceiptReferences, remitoReferenceById],
  );
  const availableFacturableRemitos = useMemo(
    () =>
      remitos.filter(
        (remito) =>
          !assignedRemitoIds.has(remito.id) &&
          !usedReceiptReferences.has(remito.external_invoice_number ?? "") &&
          remito.external_invoice_status === "ACTIVE" &&
          Boolean(remito.external_invoice_number) &&
          !usedReceiptReferences.has(remito.external_invoice_number as string),
      ),
    [remitos, assignedRemitoIds, usedReceiptReferences],
  );
  const availableReturnRemitos = useMemo(
    () => returnRemitos.filter((remito) => !assignedReturnIds.has(remito.id)),
    [assignedReturnIds, returnRemitos],
  );
  const unclosedSalesAfterClosure = useMemo(
    () => [
      ...sales.filter((sale) => sale.status !== "ANULADA" && !sale.closure_id),
      ...adjustments.filter((adjustment) => !adjustment.cancelled_at && !adjustment.closure_id),
    ],
    [adjustments, sales],
  );
  const cashMovements = useMemo<CashMovementRow[]>(
    () => [
      ...sales.map((sale) => ({
        ...sale,
        movement_kind: "SALE" as const,
        display_amount: Number(sale.amount_total),
      })),
      ...adjustments.map((adjustment) => ({
        ...adjustment,
        movement_kind: "ADJUSTMENT" as const,
        sold_at: adjustment.occurred_at,
        amount_total: Number(adjustment.amount_total),
        status: adjustment.cancelled_at ? "ANULADA" as const : "REGISTRADA" as const,
        receipt_kind: "REMITO_DEVOLUCION" as const,
        receipt_reference: "Devolucion / Remito devolucion",
        display_amount: Number(adjustment.signed_amount),
      })),
    ].sort((a, b) => b.sold_at.localeCompare(a.sold_at)),
    [adjustments, sales],
  );
  const filteredSales = useMemo(
    () => cashMovements.filter((sale) => {
      if (situationFilter === "TODAS") return true;
      if (situationFilter === "ANULADA") return sale.status === "ANULADA";
      const situation = getClosureSituationWithClosure(sale, effectiveClosure).label;
      if (situationFilter === "PENDIENTE_CIERRE") return situation === "Pendiente de cierre";
      if (situationFilter === "EN_CAJA_CERRADA") return situation === "En caja cerrada";
      if (situationFilter === "POST_CIERRE") return situation === "Venta post cierre";
      return true;
    }),
    [cashMovements, situationFilter, effectiveClosure],
  );
  const selectedClosurePreview = useMemo(
    () => (selectedClosureId ? closuresById.get(selectedClosureId) ?? null : null),
    [closuresById, selectedClosureId],
  );
  const selectedClosureSalesForPreview = useMemo(
    () => {
      if (!selectedClosurePreview) return selectedClosureSalesQuery.data ?? [];
      return (selectedClosureSalesQuery.data ?? []).filter(
        (sale) => sale.business_date === selectedClosurePreview.business_date,
      );
    },
    [selectedClosurePreview, selectedClosureSalesQuery.data],
  );
  const selectedClosureMovementsForPreview = useMemo<CashMovementRow[]>(
    () => {
      const closureSales = selectedClosureSalesForPreview.map((sale) => ({
        ...sale,
        movement_kind: "SALE" as const,
        display_amount: Number(sale.amount_total),
      }));
      const closureAdjustments = (selectedClosureAdjustmentsQuery.data ?? [])
        .filter((adjustment) => !selectedClosurePreview || adjustment.business_date === selectedClosurePreview.business_date)
        .map((adjustment) => ({
          ...adjustment,
          movement_kind: "ADJUSTMENT" as const,
          sold_at: adjustment.occurred_at,
          amount_total: Number(adjustment.amount_total),
          status: adjustment.cancelled_at ? "ANULADA" as const : "REGISTRADA" as const,
          receipt_kind: "REMITO_DEVOLUCION" as const,
          receipt_reference: "Devolucion / Remito devolucion",
          display_amount: Number(adjustment.signed_amount),
        }));

      return [...closureSales, ...closureAdjustments].sort((a, b) => a.sold_at.localeCompare(b.sold_at));
    },
    [selectedClosureAdjustmentsQuery.data, selectedClosurePreview, selectedClosureSalesForPreview],
  );

  const refreshCash = async (): Promise<void> => {
    if (readOnly) {
      // Even if a future read-only view adds refresh, it must not refetch a
      // cached operational closure query.
      await Promise.all([salesQuery.refetch(), adjustmentsQuery.refetch(), expensesQuery.refetch(), closureQuery.refetch(), ...(enableHistory ? [closuresHistoryQuery.refetch()] : [])]);
      return;
    }
    // Read current movements and closure separately; open-day totals are computed from complete rows.
    await Promise.all([
      qc.refetchQueries({ queryKey: queryKeys.cash.sales(currentCompanyId, businessDate) }),
      qc.refetchQueries({ queryKey: queryKeys.cash.adjustments(currentCompanyId, businessDate) }),
      qc.refetchQueries({ queryKey: queryKeys.cash.expenses(currentCompanyId, businessDate) }),
      qc.refetchQueries({ queryKey: queryKeys.cash.closure(currentCompanyId, businessDate) }),
      ...(documentSelectionEnabled ? [remitosQuery.refetch(), returnsQuery.refetch(), allSalesReferencesQuery.refetch(), allAdjustmentReferencesQuery.refetch()] : []),
      qc.invalidateQueries({ queryKey: queryKeys.cash.closuresHistory(currentCompanyId) }),
      qc.invalidateQueries({ queryKey: ["cash-totals", currentCompanyId ?? "no-company"] }),
      qc.invalidateQueries({ queryKey: ["dashboard-overview", currentCompanyId ?? "no-company"] }),
      qc.invalidateQueries({ queryKey: ["dashboard", "period", currentCompanyId ?? "no-company"] }),
      qc.invalidateQueries({ queryKey: ["dashboard", "comparison", currentCompanyId ?? "no-company"] }),
      qc.invalidateQueries({ queryKey: ["dashboard", "closure", currentCompanyId ?? "no-company"] }),
    ]);
    const essentialKeys = [
      queryKeys.cash.sales(currentCompanyId, businessDate),
      queryKeys.cash.adjustments(currentCompanyId, businessDate),
      queryKeys.cash.expenses(currentCompanyId, businessDate),
      queryKeys.cash.closure(currentCompanyId, businessDate),
    ];
    const failed = essentialKeys.map((key) => qc.getQueryState(key)?.error).find(Boolean);
    if (failed) throw failed;
  };

  const retryCashData = () => Promise.all([
    salesQuery.refetch(), expensesQuery.refetch(), adjustmentsQuery.refetch(), closureQuery.refetch(), ...(enableHistory ? [closuresHistoryQuery.refetch()] : []),
    ...(documentSelectionEnabled ? [customersQuery.refetch(), allSalesReferencesQuery.refetch(), allAdjustmentReferencesQuery.refetch(), remitosQuery.refetch(), returnsQuery.refetch()] : []),
  ]);

  return {
    customers: customersQuery.data ?? [],
    sales,
    adjustments,
    expenses,
    remitos: [...remitos, ...returnRemitos],
    closure: closureQuery.data ?? null,
    closureLoading: closureQuery.isLoading,
    closureError: closureQuery.error,
    salesLoading: salesQuery.isLoading || adjustmentsQuery.isLoading,
    expensesLoading: expensesQuery.isLoading,
    cashDataLoading: [salesQuery, expensesQuery, adjustmentsQuery, closureQuery, ...(documentSelectionEnabled ? [customersQuery, allSalesReferencesQuery, allAdjustmentReferencesQuery, remitosQuery, returnsQuery] : [])].some((query) => query.isLoading),
    cashDataFetching: [salesQuery, expensesQuery, adjustmentsQuery, closureQuery, ...(documentSelectionEnabled ? [customersQuery, allSalesReferencesQuery, allAdjustmentReferencesQuery, remitosQuery, returnsQuery] : [])].some((query) => query.isFetching),
    customersError: !documentSelectionEnabled ? null : customersQuery.error,
    historyError: closuresHistoryQuery.error,
    historyLoading: closuresHistoryQuery.isLoading,
    previewError: selectedClosureSalesQuery.error ?? selectedClosureAdjustmentsQuery.error,
    previewLoading: selectedClosureSalesQuery.isLoading || selectedClosureAdjustmentsQuery.isLoading,
    retryClosurePreview: () => Promise.all([selectedClosureSalesQuery.refetch(),selectedClosureAdjustmentsQuery.refetch()]),
    retryCashData,
    salesError: salesQuery.error ?? adjustmentsQuery.error ?? (!documentSelectionEnabled ? null : allSalesReferencesQuery.error ?? allAdjustmentReferencesQuery.error),
    expensesError: expensesQuery.error,
    remitosError: !documentSelectionEnabled ? null : remitosQuery.error ?? returnsQuery.error,
    linkedDocument: linkedDocumentQuery.data ?? null,
    linkedDetailLoading: linkedDocumentQuery.isLoading || linkedDocumentLinesQuery.isLoading || linkedDocumentEventsQuery.isLoading,
    linkedDetailError: linkedDocumentQuery.error || linkedDocumentLinesQuery.error || linkedDocumentEventsQuery.error,
    retryLinkedDetail: () => Promise.all([linkedDocumentQuery.refetch(), ...(linkedDocumentQuery.data ? [linkedDocumentLinesQuery.refetch(), linkedDocumentEventsQuery.refetch()] : [])]),
    linkedDocumentLines: linkedDocumentLinesQuery.data ?? [],
    linkedDocumentEvents: linkedDocumentEventsQuery.data ?? [],
    closuresHistory,
    selectedClosureSales: selectedClosureSalesQuery.data ?? [],
    selectedClosureSalesForPreview,
    selectedClosureMovementsForPreview,
    summary,
    cashMovements,
    daySummary: buildCashSummary(sales, expenses, adjustments),
    pendingSales,
    effectiveClosure,
    hasClosedClosureForDay,
    availableRemitos,
    availableReturnRemitos,
    unclosedSalesAfterClosure,
    filteredSales,
    selectedClosurePreview,
    availableFacturableRemitos,
    usedReceiptReferences,
    refreshCash,
  };
}
