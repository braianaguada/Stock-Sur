import { ClearableSearchInput } from "@/components/common/ClearableSearchInput";
import { RowActionButton, RowActions } from "@/components/common/RowActions";
import { isOneOf, tablePreferenceScope, useScopedTablePreference } from "@/hooks/useScopedTablePreference";
import { useMemo, useState } from "react";
import { ArrowLeft, ExternalLink, FileText, Printer, ReceiptText } from "lucide-react";
import type { ColumnDef } from "@tanstack/react-table";
import { Link, useNavigate } from "react-router-dom";
import { AppLayout } from "@/components/AppLayout";
import { DataTable } from "@/components/data-table/DataTable";
import { DataTablePagination } from "@/components/data-table/DataTablePagination";
import { CategoryBadge, MetricCard, MetricGrid, MoneyCell, PrimaryCell, StatusBadge } from "@/components/common/VisualSystem";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { FilterToolbar, PageHeader } from "@/components/ui/page";
import { DateRangeFields } from "@/components/common/ListFilterDialog";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { PAYMENT_LABEL } from "@/features/cash/constants";
import type { PaymentMethod } from "@/features/cash/types";
import { useBillingSettings } from "@/features/billing/hooks/useBillingData";
import { useBillingActions } from "@/features/billing/hooks/useBillingActions";
import { getErrorMessage } from "@/lib/errors";
import { currency, formatBusinessDate, formatDocumentNumber, todayBusinessDateInputValue } from "@/lib/formatters";
import { useOccasionalCustomerOperations, validOccasionalRange } from "@/features/customers/occasional/useOccasionalCustomerOperations";
import {
  calculateOccasionalTotals, canCreateInvoiceBDraftForOccasionalOperation, filterOccasionalOperations,
  type OccasionalClosureStatus, type OccasionalFiscalStatus, type OccasionalOperation,
} from "@/features/customers/occasional/operations";
import type { MetricTone } from "@/components/ui/metric-tone";

const FISCAL_STATUS_LABEL: Record<OccasionalFiscalStatus, string> = {
  PENDING_INVOICE_B: "Pendiente factura B",
  DRAFT_BILLING: "Borrador fiscal",
  INVOICE_B_AUTHORIZED: "Factura B autorizada",
  CREDIT_NOTE_B_AUTHORIZED: "NC B autorizada",
  REJECTED_BILLING: "Fiscal rechazado",
  CANCELLED: "Anulado",
  UNKNOWN: "Sin estado fiscal",
  NOT_APPLICABLE: "Consultar origen",
  UNAVAILABLE: "No disponible",
};
const CLOSURE_STATUS_LABEL: Record<OccasionalClosureStatus, string> = {
  PENDING_CLOSURE: "Pendiente cierre",
  IN_CLOSED_CASH: "En caja cerrada",
  WITHOUT_CASH_SALE: "Sin venta asociada",
  UNAVAILABLE: "Sin acceso a Caja",
  UNVERIFIED: "Por conciliar",
};
const FISCAL_STATUS_TONE: Record<OccasionalFiscalStatus, MetricTone> = {
  PENDING_INVOICE_B: "warning", DRAFT_BILLING: "info", INVOICE_B_AUTHORIZED: "success",
  CREDIT_NOTE_B_AUTHORIZED: "success", REJECTED_BILLING: "danger", CANCELLED: "muted",
  UNKNOWN: "muted", NOT_APPLICABLE: "muted", UNAVAILABLE: "muted",
};
const PAYMENT_FILTERS: Array<PaymentMethod | "ALL"> = [
  "ALL", "EFECTIVO", "EFECTIVO_REMITO", "EFECTIVO_FACTURABLE", "SERVICIOS_REMITO",
  "POINT", "TRANSFERENCIA",
];
const FISCAL_FILTERS: Array<OccasionalFiscalStatus | "ALL"> = [
  "ALL", "PENDING_INVOICE_B", "DRAFT_BILLING", "INVOICE_B_AUTHORIZED", "CREDIT_NOTE_B_AUTHORIZED",
  "REJECTED_BILLING", "UNKNOWN", "NOT_APPLICABLE",
];
const CLOSURE_FILTERS: Array<OccasionalClosureStatus | "ALL"> = [
  "ALL", "PENDING_CLOSURE", "IN_CLOSED_CASH", "WITHOUT_CASH_SALE", "UNVERIFIED",
];
const PAGE_SIZE = 25;

function DateText({ date }: { date: string }) {
  return <time dateTime={date} className="whitespace-nowrap text-xs tabular-nums [overflow-wrap:normal]">{formatBusinessDate(date)}</time>;
}
function TotalRow({ label, amount }: { label: string; amount: number }) {
  return <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
    <span className="text-muted-foreground">{label}</span>
    <span className="whitespace-nowrap font-semibold tabular-nums">{currency.format(amount)}</span>
  </div>;
}

export default function OccasionalCustomerPage() {
  const { roles, currentCompany, companyPermissionCodes, user } = useAuth();
  const preferences = tablePreferenceScope("occasional", currentCompany?.id, user?.id);
  const { toast } = useToast();
  const navigate = useNavigate();
  const today = todayBusinessDateInputValue();
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [paymentMethod, setPaymentMethod] = useScopedTablePreference(preferences, "payment", "ALL", isOneOf(PAYMENT_FILTERS));
  const [fiscalStatus, setFiscalStatus] = useScopedTablePreference(preferences, "fiscal", "ALL", isOneOf(FISCAL_FILTERS));
  const [closureStatus, setClosureStatus] = useScopedTablePreference(preferences, "closure", "ALL", isOneOf(CLOSURE_FILTERS));
  const [draftOperation, setDraftOperation] = useState<OccasionalOperation | null>(null);

  const globalAdmin = roles.includes("admin") || roles.includes("superadmin");
  const hasPermission = (permission: string) => globalAdmin || companyPermissionCodes.includes(permission);
  const access = { documents: hasPermission("documents.view"), cash: hasPermission("cash.view"), fiscal: hasPermission("billing.view") };
  const fiscalAvailable = access.cash && access.fiscal;
  const canCreateBillingDraft = fiscalAvailable && hasPermission("billing.create");
  const canPrintFiscal = fiscalAvailable && hasPermission("billing.print");
  const settingsQuery = useBillingSettings(fiscalAvailable ? currentCompany?.id ?? null : null);
  const billingEnabled = settingsQuery.billingEnabled;
  const validRange = validOccasionalRange(from, to);
  const operationsQuery = useOccasionalCustomerOperations(currentCompany?.id ?? null, from, to, access);
  const { createBillingDraftMutation } = useBillingActions({ companyId: currentCompany?.id ?? null, businessDate: from === to ? from : undefined });

  const filteredOperations = useMemo(() => filterOccasionalOperations(operationsQuery.operations, {
    search, paymentMethod: access.cash ? paymentMethod : "ALL",
    fiscalStatus: fiscalAvailable ? fiscalStatus : "ALL", closureStatus: access.cash ? closureStatus : "ALL",
  }), [access.cash, closureStatus, fiscalAvailable, fiscalStatus, operationsQuery.operations, paymentMethod, search]);
  const totals = useMemo(() => calculateOccasionalTotals(filteredOperations), [filteredOperations]);
  const totalPages = Math.max(1, Math.ceil(filteredOperations.length / PAGE_SIZE));
  const activePage = Math.min(page, totalPages);
  const visibleOperations = filteredOperations.slice((activePage - 1) * PAGE_SIZE, activePage * PAGE_SIZE);
  const errorMessage = !currentCompany ? "Seleccioná una empresa para consultar sus operaciones."
    : !access.documents ? "No tenés permiso para consultar los documentos de esta empresa."
      : !validRange ? "Seleccioná un período válido: la fecha desde no puede superar la fecha hasta."
        : operationsQuery.isError ? `No se pudieron verificar las operaciones. ${getErrorMessage(operationsQuery.error)}` : undefined;
  const ready = Boolean(currentCompany && access.documents && validRange && !operationsQuery.isLoading && !errorMessage);
  const actionsReadOnly = Boolean(operationsQuery.isError || !ready);

  const columns = useMemo<ColumnDef<OccasionalOperation, unknown>[]>(() => [
    {
      accessorKey: "date",
      header: () => "Emisión",
      cell: ({ row }) => <DateText date={row.original.date} />,
      meta: { className: "w-[104px] whitespace-nowrap" },
    },
    {
      id: "remito",
      header: () => "Documento",
      cell: ({ row }) => {
        const doc = row.original.remito;
        const isReturn = doc.doc_type === "REMITO_DEVOLUCION";
        return <PrimaryCell title={<span className="whitespace-nowrap tabular-nums [overflow-wrap:normal]">{formatDocumentNumber(doc.point_of_sale, doc.document_number)}</span>}
          metadata={<span>{isReturn ? "Devolución de remito" : "Remito"}{isReturn && doc.source_document_number_snapshot ? <span className="block">Origen: <span className="whitespace-nowrap tabular-nums [overflow-wrap:normal]">{doc.source_document_number_snapshot}</span></span> : null}</span>} />;
      },
      meta: { className: "w-[155px]" },
    },
    {
      id: "sale",
      header: () => "Caja asociada",
      cell: ({ row }) => {
        const { sale, adjustment, adjustmentUnverified, closureStatus, date, remito } = row.original;
        const linkedDate = sale?.business_date ?? adjustment?.business_date;
        if (!access.cash) return <span className="text-xs text-muted-foreground">Sin permiso de consulta</span>;
        return <div className="min-w-0 space-y-1">
          {sale ? <p className="text-sm">{PAYMENT_LABEL[sale.payment_method]}</p> :
            adjustment ? <p className="text-sm">Ajuste comercial</p> :
              adjustmentUnverified ? <StatusBadge tone="warning">Ajuste por conciliar</StatusBadge> :
              closureStatus === "UNVERIFIED" ? <StatusBadge tone="warning">Venta por conciliar</StatusBadge> :
                <p className="text-xs text-muted-foreground">{remito.doc_type === "REMITO_DEVOLUCION" ? "Sin ajuste registrado" : "Sin venta asociada"}</p>}
          {sale || adjustment ? <StatusBadge tone={closureStatus === "IN_CLOSED_CASH" ? "success" : "warning"}>{CLOSURE_STATUS_LABEL[closureStatus]}</StatusBadge> : null}
          {linkedDate && linkedDate !== date ? <p className="text-xs text-muted-foreground">Caja: <DateText date={linkedDate} /></p> : null}
          {adjustment ? <p className="text-xs text-muted-foreground">Sin atribución a medio de pago</p> : null}
        </div>;
      },
      meta: { className: "w-[190px]" },
    },
    {
      id: "fiscal",
      header: () => "Fiscal B",
      cell: ({ row }) => (
        <div className="space-y-1">
          <StatusBadge tone={FISCAL_STATUS_TONE[row.original.fiscalStatus]}>{FISCAL_STATUS_LABEL[row.original.fiscalStatus]}</StatusBadge>
          {row.original.invoiceB?.voucher_full_number ? <p className="text-xs tabular-nums text-muted-foreground">{row.original.invoiceB.voucher_full_number}</p> : null}
          {row.original.fiscalDocuments.filter(doc => doc.invoice_type === "NOTA_CREDITO_B" && doc.voucher_full_number).map(doc =>
            <p key={doc.id} className="text-xs tabular-nums text-muted-foreground">NC {doc.voucher_full_number}</p>)}
        </div>
      ),
      meta: { className: "w-[190px]" },
    },
    {
      accessorKey: "amount",
      header: () => <div className="text-right">Importe documental</div>,
      cell: ({ row }) => row.original.amount === null ? <StatusBadge tone="warning">Sin verificar</StatusBadge> : <MoneyCell value={row.original.amount} />,
      meta: { className: "w-[148px]" },
    },
    {
      id: "actions",
      header: () => <div className="text-right">Acciones</div>,
      cell: ({ row }) => {
        const operation = row.original;
        const cashDate = operation.sale?.business_date ?? operation.adjustment?.business_date;
        const canCreateDraft = canCreateInvoiceBDraftForOccasionalOperation({ operation, billingEnabled, canCreateBilling: canCreateBillingDraft });
        return <RowActions>
          <RowActionButton label={operation.remito.doc_type === "REMITO_DEVOLUCION" ? "Ver devolución" : "Ver remito"} tone="view" onClick={() => navigate(`/documents?document_id=${encodeURIComponent(operation.remito.id)}`)} disabled={actionsReadOnly}>
            <FileText className="h-4 w-4" />
          </RowActionButton>
          <RowActionButton label={cashDate ? "Ver caja de la operación" : "Sin venta de caja asociada"} tone="view" disabled={actionsReadOnly || !cashDate || !access.cash} onClick={() => { if (cashDate) navigate(`/cash?date=${encodeURIComponent(cashDate)}&view=1`); }}>
            <ExternalLink className="h-4 w-4" />
          </RowActionButton>
          {canPrintFiscal && operation.invoiceB?.fiscal_status === "AUTHORIZED" ? (
            <RowActionButton label="Imprimir Factura B" onClick={() => window.open(`/print/billing/${operation.invoiceB?.id}`, "_blank", "noopener,noreferrer")} disabled={actionsReadOnly}>
              <Printer className="h-4 w-4" />
            </RowActionButton>
          ) : null}
          {canCreateDraft ? (
            <RowActionButton label="Crear borrador Factura B" tone="edit" onClick={() => setDraftOperation(operation)} disabled={actionsReadOnly || createBillingDraftMutation.isPending}>
              <ReceiptText className="h-4 w-4" />
            </RowActionButton>
          ) : null}
        </RowActions>;
      },
      meta: { className: "w-[132px]" },
    },
  ], [access.cash, actionsReadOnly, billingEnabled, canCreateBillingDraft, canPrintFiscal, createBillingDraftMutation.isPending, navigate]);

  const createDraft = () => {
    if (!draftOperation?.sale || !ready || !canCreateBillingDraft) return;
    const currentOperation = operationsQuery.operations.find(operation => operation.id === draftOperation.id);
    if (!currentOperation || currentOperation.sale?.id !== draftOperation.sale.id ||
      !canCreateInvoiceBDraftForOccasionalOperation({ operation: currentOperation, billingEnabled, canCreateBilling: canCreateBillingDraft })) return;
    createBillingDraftMutation.mutate({ cashSaleId: draftOperation.sale.id, invoiceType: "FACTURA_B" }, {
      onSuccess: () => {
        setDraftOperation(null);
        toast({ title: "Borrador Factura B creado", description: "El comprobante quedó disponible en Facturación." });
        navigate("/billing");
      },
      onError: error => toast({ title: "No se pudo crear el borrador", description: getErrorMessage(error), variant: "destructive" }),
    });
  };

  const resetFilters = () => {
    setSearch(""); setPaymentMethod("ALL"); setFiscalStatus("ALL"); setClosureStatus("ALL");
    setFrom(today); setTo(today); setPage(1);
  };

  return (
    <AppLayout>
      <div className="page-shell">
        <PageHeader eyebrow="Cliente de sistema" title="Cliente ocasional / Consumidor Final"
          description="Remitos comerciales emitidos y devoluciones del cliente ocasional, por fecha de emisión."
          meta={<><CategoryBadge>Sistema</CategoryBadge><StatusBadge tone="muted">No editable</StatusBadge></>}
          actions={<Button variant="outline" asChild><Link to="/customers"><ArrowLeft className="mr-2 h-4 w-4" /> Volver</Link></Button>}
        />
        <FilterToolbar>
          <div className="flex w-full min-w-0 flex-wrap items-end gap-2">
            <DateRangeFields label="Fecha de emisión" className="w-full sm:w-auto sm:min-w-[17rem]" from={from} to={to}
              onFromChange={value => { setFrom(value); setPage(1); }} onToChange={value => { setTo(value); setPage(1); }} />
            <div className="min-w-0 w-full md:w-auto md:flex-[1_1_19rem]">
              <ClearableSearchInput aria-label="Buscar operaciones ocasionales" placeholder="Buscar remito, cliente o comprobante" value={search} onValueChange={value => { setSearch(value); setPage(1); }} />
            </div>
            {access.cash ? <Select value={paymentMethod} onValueChange={value => { setPaymentMethod(value as PaymentMethod | "ALL"); setPage(1); }}>
              <SelectTrigger aria-label="Medio de pago" title={paymentMethod === "ALL" ? "Todos los pagos" : PAYMENT_LABEL[paymentMethod]} className="w-full sm:w-[min(100%,10rem)]"><SelectValue /></SelectTrigger>
              <SelectContent>{PAYMENT_FILTERS.map(value => <SelectItem key={value} value={value}>{value === "ALL" ? "Todos los pagos" : PAYMENT_LABEL[value]}</SelectItem>)}</SelectContent>
            </Select> : null}
            {fiscalAvailable ? <Select value={fiscalStatus} onValueChange={value => { setFiscalStatus(value as OccasionalFiscalStatus | "ALL"); setPage(1); }}>
              <SelectTrigger aria-label="Estado fiscal" title={fiscalStatus === "ALL" ? "Todos los estados fiscales" : FISCAL_STATUS_LABEL[fiscalStatus]} className="w-full sm:w-[min(100%,12rem)]"><SelectValue /></SelectTrigger>
              <SelectContent>{FISCAL_FILTERS.map(value => <SelectItem key={value} value={value}>{value === "ALL" ? "Fiscal: todos" : FISCAL_STATUS_LABEL[value]}</SelectItem>)}</SelectContent>
            </Select> : null}
            {access.cash ? <Select value={closureStatus} onValueChange={value => { setClosureStatus(value as OccasionalClosureStatus | "ALL"); setPage(1); }}>
              <SelectTrigger aria-label="Estado de cierre" title={closureStatus === "ALL" ? "Todos los cierres" : CLOSURE_STATUS_LABEL[closureStatus]} className="w-full sm:w-[min(100%,10rem)]"><SelectValue /></SelectTrigger>
              <SelectContent>{CLOSURE_FILTERS.map(value => <SelectItem key={value} value={value}>{value === "ALL" ? "Cierre: todos" : CLOSURE_STATUS_LABEL[value]}</SelectItem>)}</SelectContent>
            </Select> : null}
            {(search.trim() || paymentMethod !== "ALL" || fiscalStatus !== "ALL" || closureStatus !== "ALL" || from !== today || to !== today) ?
              <Button type="button" variant="ghost" onClick={resetFilters}>Limpiar filtros</Button> : null}
          </div>
        </FilterToolbar>

        {ready ? <>
          <p className="text-xs text-muted-foreground" role="status">{filteredOperations.length} de {operationsQuery.operations.length} operaciones del período. Los totales corresponden a los filtros activos, no sólo a la página.</p>
          <MetricGrid>
            <MetricCard label="Operaciones" value={totals.operationsCount} format="plain" helper={`${totals.remitosCount} ${totals.remitosCount === 1 ? "remito" : "remitos"} · ${totals.returnsCount} ${totals.returnsCount === 1 ? "devolución" : "devoluciones"}`} />
            <MetricCard label="Remitos emitidos" value={totals.grossDocumentTotal} helper="Bruto documental" />
            <MetricCard label="Devoluciones documentales" value={totals.returnedDocumentTotal} helper={`${totals.returnsCount - totals.unverifiedReturnsCount} con origen verificado`} tone={totals.returnedDocumentTotal > 0 ? "info" : "default"} />
            <MetricCard label="Neto documental" value={totals.totalAmount} helper={totals.unverifiedReturnsCount ? `${totals.unverifiedReturnsCount} devoluciones excluidas por verificar` : "No equivale a cobros ni a cierre de caja"} tone={totals.unverifiedReturnsCount ? "warning" : "default"} />
          </MetricGrid>
        </> : null}

        <div className={ready ? "grid min-w-0 items-start gap-4 2xl:grid-cols-[minmax(0,1fr)_minmax(18rem,20rem)]" : "min-w-0"}>
          <Card className="min-w-0 border-border/70 shadow-none">
            <CardContent className="min-w-0 p-0">
              <DataTable tableId="occasional-operations" pattern="list" mobile={{ primary: "remito", labels: { date: "Emisión", sale: "Caja asociada", fiscal: "Fiscal B", amount: "Importe documental" }, wide: ["fiscal"] }}
                columns={columns} data={ready ? visibleOperations : []} getRowId={operation => operation.id}
                isLoading={!errorMessage && operationsQuery.isLoading} loadingMessage="Verificando operaciones y vínculos asociados…"
                errorMessage={errorMessage} onRetry={operationsQuery.isError && currentCompany && access.documents && validRange ? () => { void operationsQuery.refetch(); } : undefined}
                emptyMessage="Sin operaciones comerciales emitidas para el período y filtros seleccionados." className="table-auto" />
              {ready && filteredOperations.length > 0 ? <DataTablePagination page={activePage} totalPages={totalPages} totalItems={filteredOperations.length}
                rangeStart={(activePage - 1) * PAGE_SIZE + 1} rangeEnd={Math.min(activePage * PAGE_SIZE, filteredOperations.length)}
                onPageChange={setPage} itemLabel="registros" /> : null}
            </CardContent>
          </Card>

          {ready ? <div className="grid min-w-0 items-start gap-4 md:grid-cols-2 2xl:grid-cols-1">
            <Card>
              <CardHeader><CardTitle className="text-base">Caja vinculada</CardTitle></CardHeader>
              <CardContent className="space-y-3 text-sm">
                {access.cash ? <>
                  <TotalRow label="Ventas asociadas" amount={totals.cashSalesTotal} />
                  {Object.entries(totals.byPaymentMethod).map(([method, amount]) => <TotalRow key={method} label={PAYMENT_LABEL[method as PaymentMethod]} amount={amount ?? 0} />)}
                  <div className="space-y-2 border-t pt-3">
                    <TotalRow label="Ajustes comerciales vinculados" amount={totals.commercialAdjustmentTotal} />
                    <p className="text-xs leading-5 text-muted-foreground">No se descuentan del medio original ni del efectivo físico. Las fechas de Caja pueden diferir de la emisión; no es un cierre diario.</p>
                    {totals.withoutSaleCount > 0 ? <p className="text-xs text-muted-foreground">{totals.withoutSaleCount} {totals.withoutSaleCount === 1 ? "remito sin venta verificable" : "remitos sin venta verificable"}.</p> : null}
                    {totals.unverifiedAdjustmentsCount > 0 ? <p className="text-xs font-medium text-foreground">{totals.unverifiedAdjustmentsCount} {totals.unverifiedAdjustmentsCount === 1 ? "ajuste histórico por conciliar (no incluido)" : "ajustes históricos por conciliar (no incluidos)"}.</p> : null}
                  </div>
                </> : <p className="text-muted-foreground">No tenés acceso a Caja. Los cobros y ajustes no pueden verificarse con tus permisos.</p>}
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle className="text-base">Seguimiento fiscal B</CardTitle></CardHeader>
              <CardContent className="space-y-3 text-sm">
                {fiscalAvailable ? <>
                  <TotalRow label="Facturas B autorizadas" amount={totals.authorizedInvoiceBTotal} />
                  <TotalRow label="NC B autorizadas" amount={totals.authorizedCreditNoteBTotal} />
                  <TotalRow label="Neto fiscal vinculado" amount={totals.netFiscalTotal} />
                  <div className="space-y-2 border-t pt-3">
                    <TotalRow label="Ventas pendientes de Factura B" amount={totals.pendingInvoiceBTotal} />
                    <p className="text-xs text-muted-foreground">{totals.pendingInvoiceBCount} pendientes · {totals.draftBillingCount} borradores · {totals.rejectedBillingCount} rechazados</p>
                    {totals.electronicPendingCount > 0 ? <p className="text-xs text-muted-foreground">{totals.electronicPendingCount} ventas con medios electrónicos pendientes.</p> : null}
                    <p className="text-xs leading-5 text-muted-foreground">Comprobantes fiscales vinculados a los remitos del período. No se suman a ventas ni a devoluciones documentales.</p>
                  </div>
                </> : <p className="text-muted-foreground">No se puede verificar la información fiscal sin permisos de Caja y Facturación.</p>}
              </CardContent>
            </Card>
          </div> : null}
        </div>
      </div>
      <AlertDialog open={!!draftOperation} onOpenChange={open => { if (!open) setDraftOperation(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Crear borrador Factura B</AlertDialogTitle>
            <AlertDialogDescription>
              Se creará un borrador fiscal B para el remito {draftOperation ? formatDocumentNumber(draftOperation.remito.point_of_sale, draftOperation.remito.document_number) : ""}. No autoriza comprobantes.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={createDraft} disabled={createBillingDraftMutation.isPending || !ready}>Crear borrador</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppLayout>
  );
}
