import { useEffect, useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { AppLayout } from "@/components/AppLayout";
import { CompanyAccessNotice } from "@/components/common/CompanyAccessNotice";
import { CountBadge, InfoBadge, MetricCard, MetricGrid, MoneyCell, PrimaryCell } from "@/components/common/VisualSystem";
import { DataTable } from "@/components/data-table/DataTable";
import { CalendarDays, ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { EntityDialog } from "@/components/common/EntityDialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FilterToolbar, PageContainer, PageHeader } from "@/components/ui/page";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/contexts/AuthContext";
import { useCashTotalsReport } from "@/features/cash/hooks/useCashTotalsReport";
import { getCashTotalsRange, type CashDailyTotal, type CashTotalsPeriod } from "@/features/cash/lib/cashTotals";
import { DataState } from "@/components/common/DataState";
import { getErrorMessage } from "@/lib/errors";
import { formatBusinessDate, todayBusinessDateInputValue } from "@/lib/formatters";

const periodLabels: Record<CashTotalsPeriod, string> = {
  day: "Día",
  week: "Semana",
  month: "Mes",
  range: "Rango",
};

function amountClass(value: number) {
  if (value < 0) return "text-destructive";
  if (value > 0) return "text-success";
  return "text-muted-foreground";
}

export default function CashTotalsPage() {
  const { currentCompany } = useAuth();
  const [period, setPeriod] = useState<CashTotalsPeriod>("month");
  const [anchorDate, setAnchorDate] = useState(todayBusinessDateInputValue());
  const [customFrom, setCustomFrom] = useState(todayBusinessDateInputValue());
  const [customTo, setCustomTo] = useState(todayBusinessDateInputValue());

  const [detailDate, setDetailDate] = useState<string | null>(null);
  useEffect(() => { setDetailDate(null); }, [currentCompany?.id]);
  const validDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value));
  const dateError = period === "range"
    ? !validDate(customFrom) || !validDate(customTo) ? "Completá ambas fechas." : customFrom > customTo ? "La fecha desde no puede ser posterior a hasta." : null
    : !validDate(anchorDate) ? "Seleccioná una fecha de referencia." : null;
  const range = useMemo(
    () => getCashTotalsRange(period, dateError ? todayBusinessDateInputValue() : anchorDate, dateError ? undefined : { from: customFrom, to: customTo }),
    [anchorDate, customFrom, customTo, dateError, period],
  );

  const reportQuery = useCashTotalsReport(dateError ? null : currentCompany?.id, range.from, range.to);

  const report = dateError ? undefined : reportQuery.data;
  const selectedDay = report?.days.find(day => day.businessDate === detailDate) ?? null;
  const movePeriod = (direction: -1 | 1) => {
    if (dateError || period === "range") return;
    const date = new Date(`${range.from}T12:00:00Z`);
    if (period === "month") date.setUTCMonth(date.getUTCMonth() + direction);
    else date.setUTCDate(date.getUTCDate() + direction * (period === "week" ? 7 : 1));
    setAnchorDate(date.toISOString().slice(0, 10));
    setDetailDate(null);
  };

  const columns = useMemo<ColumnDef<CashDailyTotal, unknown>[]>(() => [
    {
      accessorKey: "businessDate",
      header: "Fecha",
      cell: ({ row }) => (
        <PrimaryCell
          title={formatBusinessDate(row.original.businessDate)}
          metadata={`${row.original.salesCount} venta${row.original.salesCount === 1 ? "" : "s"}${row.original.pendingReceiptCount ? ` · ${row.original.pendingReceiptCount} pendiente${row.original.pendingReceiptCount === 1 ? "" : "s"}` : ""}`}
        />
      ),
    },
    { accessorKey: "grossSalesTotal", header: "Ventas", meta: { className: "text-right", cellClassName: "text-right" }, cell: ({ row }) => <MoneyCell value={row.original.grossSalesTotal} /> },
    { accessorKey: "expensesTotal", header: "Gastos", meta: { className: "text-right", cellClassName: "text-right" }, cell: ({ row }) => <MoneyCell value={row.original.expensesTotal} className="text-destructive" /> },
    { accessorKey: "netCashTotal", header: "Efectivo neto", meta: { className: "text-right", cellClassName: "text-right" }, cell: ({ row }) => <MoneyCell value={row.original.netCashTotal} className={amountClass(row.original.netCashTotal)} /> },
    { accessorKey: "netTotal", header: "Neto total", meta: { className: "text-right", cellClassName: "text-right" }, cell: ({ row }) => <MoneyCell value={row.original.netTotal} className={amountClass(row.original.netTotal)} /> },
    { id: "actions", header: "Detalle", cell: ({ row }) => <Button type="button" size="sm" variant="outline" className="whitespace-nowrap" aria-label={`Ver detalle del ${formatBusinessDate(row.original.businessDate)}`} onClick={() => setDetailDate(row.original.businessDate)}>Ver día</Button> },
  ], []);

  const resetFilters = () => {
    const today = todayBusinessDateInputValue();
    setPeriod("month");
    setAnchorDate(today);
    setCustomFrom(today);
    setCustomTo(today);
    setDetailDate(null);
  };

  return (
    <AppLayout>
      <PageContainer archetype="analytical" className="page-shell">
        {!currentCompany ? (
          <CompanyAccessNotice description="Necesitas una empresa activa para consultar totales de Caja." />
        ) : null}

        <PageHeader
          eyebrow="Caja"
          title="Totales por período"
          variant="analytical" description="Ventas registradas, cobros y gastos de la empresa por fecha de caja."
        />

        <FilterToolbar className="grid grid-cols-2 items-stretch gap-2 md:flex md:flex-row md:flex-wrap md:items-end md:gap-3">
          <div className="col-span-2 space-y-1 md:col-span-1">
            <Label htmlFor="cash-totals-period">Período</Label>
            <Select value={period} onValueChange={(value) => { setPeriod(value as CashTotalsPeriod); setDetailDate(null); }}>
              <SelectTrigger id="cash-totals-period" className="min-w-32"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(periodLabels).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {period === "range" ? (
            <div className="col-span-2 grid min-w-0 flex-1 grid-cols-2 gap-2">
              <div className="space-y-1"><Label htmlFor="cash-totals-from">Desde</Label><Input id="cash-totals-from" type="date" aria-invalid={Boolean(dateError)} value={customFrom} onChange={(e) => { setCustomFrom(e.target.value); setDetailDate(null); }} /></div>
              <div className="space-y-1"><Label htmlFor="cash-totals-to">Hasta</Label><Input id="cash-totals-to" type="date" aria-invalid={Boolean(dateError)} value={customTo} onChange={(e) => { setCustomTo(e.target.value); setDetailDate(null); }} /></div>
            </div>
          ) : (
            <div className="col-span-2 space-y-1 min-w-0 md:col-span-1">
              <Label htmlFor="cash-totals-anchor">{period === "month" ? "Mes de referencia" : "Fecha de referencia"}</Label>
              <div className="flex items-center gap-1">
                <Button type="button" variant="outline" size="icon" disabled={Boolean(dateError)} onClick={() => movePeriod(-1)} aria-label="Período anterior"><ChevronLeft className="h-4 w-4" /></Button>
                <Input id="cash-totals-anchor" type="date" aria-invalid={Boolean(dateError)} value={anchorDate} onChange={(e) => { setAnchorDate(e.target.value); setDetailDate(null); }} />
                <Button type="button" variant="outline" size="icon" disabled={Boolean(dateError)} onClick={() => movePeriod(1)} aria-label="Período siguiente"><ChevronRight className="h-4 w-4" /></Button>
              </div>
            </div>
          )}
          <Button type="button" variant="outline" onClick={resetFilters}><CalendarDays className="mr-2 h-4 w-4" /> Mes actual</Button>
          <Button type="button" variant="ghost" disabled={!currentCompany || Boolean(dateError) || reportQuery.isFetching} onClick={() => void reportQuery.refetch()}><RefreshCw className="mr-2 h-4 w-4" /> Actualizar</Button>
          <div className="col-span-2 basis-full text-sm text-muted-foreground">
            {dateError ? <p role="alert" className="text-destructive">{dateError}</p> : <p>{formatBusinessDate(range.from)} — {formatBusinessDate(range.to)} · Anulaciones excluidas. Las devoluciones reducen ventas netas; no atribuyen un medio de pago ni una salida física de efectivo.</p>}
          </div>
        </FilterToolbar>
        {!currentCompany || dateError ? null : reportQuery.error ? (
          <DataState variant="error" title="No se pudieron verificar los totales" description={getErrorMessage(reportQuery.error, "No se pudo cargar el reporte de totales.")} actionLabel="Reintentar" onAction={() => void reportQuery.refetch()} />
        ) : !report ? (
          <DataState variant="loading" title="Cargando totales de Caja" />
        ) : (
          <>
        <MetricGrid>
          <MetricCard label="Total vendido" value={report.summary.grossSalesTotal} helper={`${report.summary.salesCount} ventas · neto de devoluciones`} tone="info" />
          <MetricCard label="Efectivo neto" value={report.summary.netCashTotal} tone="success" />
          <MetricCard label="Resultado del período" value={report.summary.netTotal} helper="Ventas menos gastos" tone="muted" />
          <MetricCard label="Gastos totales" value={report.summary.expensesTotal} tone="danger" />
        </MetricGrid>
        <details className="rounded-lg border bg-card p-3">
          <summary className="cursor-pointer font-medium text-sm">Desglose del período por medios y ajustes</summary>
          <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {([
              ["Efectivo remito", report.summary.cashRemitoTotal],
              ["Efectivo facturable", report.summary.cashFacturableTotal],
              ["Transferencia", report.summary.transferTotal],
              ["Point / MP", report.summary.mercadoPagoTotal],
              ["Cuenta corriente", report.summary.accountCurrentTotal],
              ["Servicios (ventas)", report.summary.servicesRemitoTotal],
              ["Otros medios", report.summary.otherPaymentTotal],
              ["Gastos efectivo", report.summary.expensesCashTotal],
              ["Gastos no efectivo", report.summary.expensesNonCashTotal],
              ["Ajustes por devolución", report.summary.adjustmentsTotal],
            ] as const).map(([label, amount]) => <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd><MoneyCell value={amount} /></dd></div>)}
          </dl>
        </details>
        <Card className="min-w-0 border-border/70 shadow-none">
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle>Totales agrupados por día</CardTitle>
              <CardDescription>Ventas netas de ajustes comerciales. Los medios de pago se muestran por separado.</CardDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              <CountBadge>{report.days.length} {report.days.length === 1 ? "registro" : "registros"}</CountBadge>
              <InfoBadge>{reportQuery.isFetching ? "Actualizando" : "Actualizado"}</InfoBadge>
            </div>
          </CardHeader>
          <CardContent className="min-w-0 p-0">
            <DataTable tableId="cash-totals" pattern="ledger" mobile={{ primary: "businessDate", labels: {} }}
              columns={columns}
              data={report.days}
              isLoading={reportQuery.isLoading}
              loadingMessage="Cargando totales..."
              emptyMessage="No hay ventas ni gastos en el período seleccionado."
              getRowId={(day) => day.businessDate}
              density="compact"
            />
          </CardContent>
        </Card>

        <EntityDialog open={Boolean(selectedDay)} onOpenChange={(next) => { if (!next) setDetailDate(null); }}
          title={selectedDay ? `Detalle del ${formatBusinessDate(selectedDay.businessDate)}` : "Detalle del día"}
          description="Importes de caja del día seleccionado." mobileFullScreen
          footer={<Button variant="outline" onClick={() => setDetailDate(null)}>Cerrar</Button>}>
          {selectedDay ? <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {([
              ["Efectivo remito", selectedDay.cashRemitoTotal], ["Efectivo facturable", selectedDay.cashFacturableTotal],
              ["Transferencia", selectedDay.transferTotal], ["Point / MP", selectedDay.mercadoPagoTotal],
              ["Cuenta corriente", selectedDay.accountCurrentTotal], ["Servicios (ventas)", selectedDay.servicesRemitoTotal],
              ["Otros medios", selectedDay.otherPaymentTotal], ["Ajustes por devolución", selectedDay.adjustmentsTotal],
              ["Gastos efectivo", selectedDay.expensesCashTotal], ["Gastos no efectivo", selectedDay.expensesNonCashTotal],
              ["Total vendido", selectedDay.grossSalesTotal], ["Efectivo neto", selectedDay.netCashTotal],
              ["Neto total del día", selectedDay.netTotal],
            ] as const).map(([label, amount]) => <div key={label} className="flex items-center justify-between gap-2 rounded-md border p-3"><dt className="text-sm">{label}</dt><dd><MoneyCell value={amount} /></dd></div>)}
          </dl> : null}
        </EntityDialog>
          </>
        )}
      </PageContainer>
    </AppLayout>
  );
}
