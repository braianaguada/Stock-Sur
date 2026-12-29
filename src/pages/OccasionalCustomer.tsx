import { ClearableSearchInput } from "@/components/common/ClearableSearchInput";
import { RowActionButton, RowActions } from "@/components/common/RowActions";
import { isOneOf, tablePreferenceScope, useScopedTablePreference } from "@/hooks/useScopedTablePreference";
import { useMemo, useState } from "react";
import { ArrowLeft, ExternalLink, FileText, Printer, ReceiptText } from "lucide-react";
import type { ColumnDef } from "@tanstack/react-table";
import { Link, useNavigate } from "react-router-dom";
import { AppLayout } from "@/components/AppLayout";
import { DataTable } from "@/components/data-table/DataTable";
import {
  AmountDisplay,
  CategoryBadge,
  InfoBadge,
  MetricCard,
  MetricGrid,
  StatusBadge,
} from "@/components/common/VisualSystem";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { FilterToolbar, PageHeader } from "@/components/ui/page";
import { DateRangeFields } from "@/components/common/ListFilterDialog";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { PAYMENT_LABEL } from "@/features/cash/constants";
import type { PaymentMethod } from "@/features/cash/types";
import { useBillingSettings } from "@/features/billing/hooks/useBillingData";
import { useBillingActions } from "@/features/billing/hooks/useBillingActions";
import { canCreateBilling } from "@/lib/permissions";
import { getErrorMessage } from "@/lib/errors";
import { currency, formatBusinessDate, formatDocumentNumber, todayBusinessDateInputValue } from "@/lib/formatters";
import { useOccasionalCustomerOperations } from "@/features/customers/occasional/useOccasionalCustomerOperations";
import {
  calculateOccasionalTotals,
  canCreateInvoiceBDraftForOccasionalOperation,
  filterOccasionalOperations,
  type OccasionalClosureStatus,
  type OccasionalFiscalStatus,
  type OccasionalOperation,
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
};

const CLOSURE_STATUS_LABEL: Record<OccasionalClosureStatus, string> = {
  PENDING_CLOSURE: "Pendiente cierre",
  IN_CLOSED_CASH: "En caja cerrada",
  WITHOUT_CASH_SALE: "Sin venta de caja",
};

const FISCAL_STATUS_TONE: Record<OccasionalFiscalStatus, MetricTone> = {
  PENDING_INVOICE_B: "warning",
  DRAFT_BILLING: "info",
  INVOICE_B_AUTHORIZED: "success",
  CREDIT_NOTE_B_AUTHORIZED: "success",
  REJECTED_BILLING: "danger",
  CANCELLED: "muted",
  UNKNOWN: "muted",
};

const PAYMENT_FILTERS: Array<PaymentMethod | "ALL"> = [
  "ALL",
  "EFECTIVO",
  "EFECTIVO_REMITO",
  "EFECTIVO_FACTURABLE",
  "SERVICIOS_REMITO",
  "POINT",
  "TRANSFERENCIA",
  "CUENTA_CORRIENTE",
];

const FISCAL_FILTERS: Array<OccasionalFiscalStatus | "ALL"> = [
  "ALL",
  "PENDING_INVOICE_B",
  "DRAFT_BILLING",
  "INVOICE_B_AUTHORIZED",
  "CREDIT_NOTE_B_AUTHORIZED",
  "REJECTED_BILLING",
  "CANCELLED",
  "UNKNOWN",
];

const CLOSURE_FILTERS: Array<OccasionalClosureStatus | "ALL"> = [
  "ALL",
  "PENDING_CLOSURE",
  "IN_CLOSED_CASH",
  "WITHOUT_CASH_SALE",
];

function Money({ value }: { value: number }) {
  return <AmountDisplay value={value} size="sm" className="text-right" />;
}
export default function OccasionalCustomerPage() {
  const { roles, currentCompany, companyRoleCodes, companyPermissionCodes, user } = useAuth();
  const preferences = tablePreferenceScope("occasional", currentCompany?.id, user?.id);
  const { toast } = useToast();
  const navigate = useNavigate();
  const today = todayBusinessDateInputValue();
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [search, setSearch] = useState("");
  const [paymentMethod, setPaymentMethod] = useScopedTablePreference(preferences, "payment", "ALL", isOneOf(PAYMENT_FILTERS));
  const [fiscalStatus, setFiscalStatus] = useScopedTablePreference(preferences, "fiscal", "ALL", isOneOf(FISCAL_FILTERS));
  const [closureStatus, setClosureStatus] = useScopedTablePreference(preferences, "closure", "ALL", isOneOf(CLOSURE_FILTERS));
  const [draftOperation, setDraftOperation] = useState<OccasionalOperation | null>(null);

  const billingAccessContext = { companyRoleCodes, companyPermissionCodes };
  const canCreateBillingDraft = canCreateBilling(roles, billingAccessContext);
  const settingsQuery = useBillingSettings(currentCompany?.id ?? null);
  const billingEnabled = settingsQuery.billingEnabled;
  const environment = settingsQuery.data?.environment ?? "sin configurar";
  const operationsQuery = useOccasionalCustomerOperations(currentCompany?.id ?? null, from, to);
  const { createBillingDraftMutation } = useBillingActions({ companyId: currentCompany?.id ?? null, businessDate: from === to ? from : undefined });

  const filteredOperations = useMemo(
    () => filterOccasionalOperations(operationsQuery.operations, { search, paymentMethod, fiscalStatus, closureStatus }),
    [closureStatus, fiscalStatus, operationsQuery.operations, paymentMethod, search],
  );
  const totals = useMemo(() => calculateOccasionalTotals(filteredOperations), [filteredOperations]);

  const columns = useMemo<ColumnDef<OccasionalOperation, unknown>[]>(() => [
    {
      accessorKey: "date",
      header: () => "Fecha",
      cell: ({ row }) => <span className="font-mono text-xs">{formatBusinessDate(row.original.date)}</span>,
      meta: { className: "w-[92px]" },
    },
    {
      id: "remito",
      header: () => "Remito",
      cell: ({ row }) => (
        <div className="min-w-0">
          <p className="font-mono text-xs">{formatDocumentNumber(row.original.remito.point_of_sale, row.original.remito.document_number)}</p>
          <p className="mt-1 text-xs text-muted-foreground">{row.original.remito.doc_type}</p>
        </div>
      ),
      meta: { className: "w-[150px]" },
    },
    {
      id: "sale",
      header: () => "Caja",
      cell: ({ row }) => row.original.sale ? (
        <div className="min-w-0 text-sm">
          <p>{PAYMENT_LABEL[row.original.sale.payment_method]}</p>
          <p className="mt-1 text-xs text-muted-foreground">{CLOSURE_STATUS_LABEL[row.original.closureStatus]}</p>
        </div>
      ) : <span className="text-sm text-muted-foreground">Sin venta asociada</span>,
      meta: { className: "w-[170px]" },
    },
    {
      id: "fiscal",
      header: () => "Fiscal B",
      cell: ({ row }) => (
        <div className="space-y-1">
          <StatusBadge tone={FISCAL_STATUS_TONE[row.original.fiscalStatus]}>
            {FISCAL_STATUS_LABEL[row.original.fiscalStatus]}
          </StatusBadge>
          {row.original.invoiceB?.voucher_full_number ? <p className="font-mono text-xs text-muted-foreground">{row.original.invoiceB.voucher_full_number}</p> : null}
          {row.original.creditNoteB?.voucher_full_number ? <p className="font-mono text-xs text-muted-foreground">NC {row.original.creditNoteB.voucher_full_number}</p> : null}
        </div>
      ),
      meta: { className: "w-[190px]" },
    },
    {
      accessorKey: "amount",
      header: () => <div className="text-right">Importe</div>,
      cell: ({ row }) => <Money value={row.original.amount} />,
      meta: { className: "w-[132px]" },
    },
    {
      id: "actions",
      header: () => <div className="text-right">Acciones</div>,
      cell: ({ row }) => {
        const operation = row.original;
        const canCreateDraft = canCreateInvoiceBDraftForOccasionalOperation({
          operation,
          billingEnabled,
          canCreateBilling: canCreateBillingDraft,
        });
        return (
          <RowActions>
            <RowActionButton label="Ver remito" tone="view" onClick={() => navigate(`/documents?document_id=${encodeURIComponent(operation.remito.id)}`)}>
              <FileText className="h-4 w-4" />
            </RowActionButton>
            <RowActionButton label={operation.sale ? "Ver caja de la operación" : "Sin venta de caja asociada"} tone="view" disabled={!operation.sale} onClick={() => { if (operation.sale) navigate(`/cash?date=${encodeURIComponent(operation.sale.business_date)}&view=1`); }}>
              <ExternalLink className="h-4 w-4" />
            </RowActionButton>
            {operation.invoiceB ? (
              <RowActionButton label="Imprimir Factura B" onClick={() => window.open(`/print/billing/${operation.invoiceB?.id}`, "_blank", "noopener,noreferrer")}>
                <Printer className="h-4 w-4" />
              </RowActionButton>
            ) : null}
            {canCreateDraft ? (
              <RowActionButton label="Crear borrador Factura B" tone="edit" onClick={() => setDraftOperation(operation)} disabled={createBillingDraftMutation.isPending}>
                <ReceiptText className="h-4 w-4" />
              </RowActionButton>
            ) : null}
          </RowActions>
        );
      },
      meta: { className: "w-[132px]" },
    },
  ], [billingEnabled, canCreateBillingDraft, createBillingDraftMutation.isPending, navigate]);

  const createDraft = () => {
    if (!draftOperation?.sale) return;
    createBillingDraftMutation.mutate(
      { cashSaleId: draftOperation.sale.id, invoiceType: "FACTURA_B" },
      {
        onSuccess: () => {
          setDraftOperation(null);
          toast({ title: "Borrador Factura B creado", description: "El comprobante quedo disponible en Facturacion." });
          navigate("/billing");
        },
        onError: (error) => {
          toast({ title: "No se pudo crear el borrador", description: getErrorMessage(error), variant: "destructive" });
        },
      },
    );
  };

  return (
    <AppLayout>
      <div className="page-shell">
        <PageHeader
          eyebrow="Cliente de sistema"
          title="Cliente ocasional / Consumidor Final"
          meta={(
            <>
              <CategoryBadge>Sistema</CategoryBadge>
              <StatusBadge tone="muted">No editable</StatusBadge>
              <InfoBadge>Factura A sin autorización</InfoBadge>
              <InfoBadge>NC A no implementada</InfoBadge>
              <StatusBadge tone={environment === "dev" ? "info" : "warning"}>
                Facturación {environment}
              </StatusBadge>
            </>
          )}
          actions={(
            <Button variant="outline" asChild>
              <Link to="/customers"><ArrowLeft className="mr-2 h-4 w-4" /> Volver</Link>
            </Button>
          )}
        />

        {!currentCompany ? (
          <div className="surface-card-muted max-w-2xl px-5 py-4 text-sm text-foreground">
            Selecciona una empresa para ver operaciones ocasionales.
          </div>
        ) : null}

        <FilterToolbar>
          <div className="flex w-full min-w-0 flex-wrap items-end gap-2">
            <DateRangeFields label="Período" className="w-full sm:w-auto sm:min-w-[17rem]" from={from} to={to} onFromChange={setFrom} onToChange={setTo} />
            <div className="min-w-0 w-full md:w-auto md:flex-[1_1_19rem]"><ClearableSearchInput aria-label="Buscar operaciones ocasionales" placeholder="Buscar remito o cliente…" value={search} onValueChange={setSearch} /></div>
            <Select value={paymentMethod} onValueChange={(value) => setPaymentMethod(value as PaymentMethod | "ALL")}>
              <SelectTrigger aria-label="Medio de pago" title={paymentMethod === "ALL" ? "Todos los pagos" : PAYMENT_LABEL[paymentMethod]} className="w-full sm:w-[min(100%,9.25rem)]"><SelectValue /></SelectTrigger>
              <SelectContent>
                {PAYMENT_FILTERS.map((value) => <SelectItem key={value} value={value}>{value === "ALL" ? "Todos los pagos" : PAYMENT_LABEL[value]}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={fiscalStatus} onValueChange={(value) => setFiscalStatus(value as OccasionalFiscalStatus | "ALL")}>
              <SelectTrigger aria-label="Estado fiscal" title={fiscalStatus === "ALL" ? "Todos los estados fiscales" : FISCAL_STATUS_LABEL[fiscalStatus]} className="w-full sm:w-[min(100%,9.25rem)]"><SelectValue /></SelectTrigger>
              <SelectContent>
                {FISCAL_FILTERS.map((value) => <SelectItem key={value} value={value}>{value === "ALL" ? "Fiscal: todos" : FISCAL_STATUS_LABEL[value]}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={closureStatus} onValueChange={(value) => setClosureStatus(value as OccasionalClosureStatus | "ALL")}>
              <SelectTrigger aria-label="Estado de cierre" title={closureStatus === "ALL" ? "Todos los cierres" : CLOSURE_STATUS_LABEL[closureStatus]} className="w-full sm:w-[min(100%,9.25rem)]"><SelectValue /></SelectTrigger>
              <SelectContent>
                {CLOSURE_FILTERS.map((value) => <SelectItem key={value} value={value}>{value === "ALL" ? "Cierre: todos" : CLOSURE_STATUS_LABEL[value]}</SelectItem>)}
              </SelectContent>
            </Select>
          {(search.trim() || paymentMethod !== "ALL" || fiscalStatus !== "ALL" || closureStatus !== "ALL" || from !== today || to !== today) ? <Button type="button" variant="ghost" onClick={() => { setSearch(""); setPaymentMethod("ALL"); setFiscalStatus("ALL"); setClosureStatus("ALL"); setFrom(today); setTo(today); }}>Limpiar filtros</Button> : null}
        </div>
        </FilterToolbar>

        <MetricGrid>
          <MetricCard
            label="Operaciones"
            value={totals.operationsCount}
            format="plain"
            helper={`${totals.cashSalesCount} ventas de caja`}
          />
          <MetricCard
            label="Pendiente Factura B"
            value={totals.pendingInvoiceBTotal}
            helper={`${totals.pendingInvoiceBCount} pendientes, ${totals.draftBillingCount} borradores`}
            tone={totals.pendingInvoiceBTotal > 0 ? "warning" : "success"}
          />
          <MetricCard
            label="Factura B autorizada"
            value={totals.authorizedInvoiceBTotal}
            helper={`${totals.invoiceBAuthorizedCount} comprobantes`}
            tone="success"
          />
          <MetricCard
            label="NC B autorizada"
            value={totals.authorizedCreditNoteBTotal}
            helper={`Neto fiscal ${currency.format(totals.netFiscalTotal)}`}
            tone={totals.authorizedCreditNoteBTotal > 0 ? "info" : "default"}
          />
        </MetricGrid>

        <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
          <Card className="min-w-0 border-border/70 shadow-none">
            <CardContent className="min-w-0 p-0">
              <DataTable tableId="occasional-operations" pattern="list" mobile={{primary:"remito",labels:{"date":"Fecha","sale":"Caja","fiscal":"Fiscal B","amount":"Importe"}}}
              columns={columns}
              data={filteredOperations}
              isLoading={operationsQuery.isLoading}
              loadingMessage="Cargando operaciones ocasionales..."
              emptyMessage="Sin operaciones ocasionales para el periodo seleccionado."
              className="table-auto"
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Cierre diario</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <div className="space-y-2">
                {Object.entries(totals.byPaymentMethod).map(([method, amount]) => (
                  <div key={method} className="flex items-center justify-between gap-3">
                    <span className="text-muted-foreground">{method === "SIN_VENTA" ? "Sin venta" : PAYMENT_LABEL[method as PaymentMethod]}</span>
                    <span className="font-semibold">{currency.format(amount ?? 0)}</span>
                  </div>
                ))}
              </div>
              <div className="border-t pt-4">
                <p className="font-semibold">Advertencias</p>
                <ul className="mt-2 space-y-2 text-muted-foreground">
                  <li>Medios electronicos pendientes de Factura B: {totals.electronicPendingCount}</li>
                  <li>Comprobantes fiscales rechazados: {totals.rejectedBillingCount}</li>
                  <li>NC A: no implementada.</li>
                  <li>Factura A: sin accion de autorizacion desde esta vista.</li>
                </ul>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      <AlertDialog open={!!draftOperation} onOpenChange={(open) => { if (!open) setDraftOperation(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Crear borrador Factura B</AlertDialogTitle>
            <AlertDialogDescription>
              Se creara un borrador fiscal B en homologacion para el remito {draftOperation ? formatDocumentNumber(draftOperation.remito.point_of_sale, draftOperation.remito.document_number) : ""}. No autoriza comprobantes.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={createDraft} disabled={createBillingDraftMutation.isPending}>
              Crear borrador
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppLayout>
  );
}
