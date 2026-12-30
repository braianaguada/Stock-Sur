import { ArrowLeft, ArrowRight, ChevronRight, Download } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { MetricCard, MetricGrid, StatusBadge } from "@/components/common/VisualSystem";
import { DataState } from "@/components/common/DataState";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatBusinessDate } from "@/lib/formatters";
import { useDashboardRanking, useDashboardProductDetail, type RankOptions } from "../hooks/useDashboardAnalysis";
import { record, records, type PeriodPayload } from "../dashboard-period";
import { baseProducts, changeLabel, downloadRanking, intLabel, moneyOrUnknown, numeric, parseProduct, percentage, periodLabel, qtyLabel, ratioChange, textValue, type ProductRankRow, type DateRange } from "../analysis-model";
import { AnalysisTrend } from "./AnalysisTrend";
import { makeTrend } from "../analysis-model";

export type ProductSelection = { id: string; unit: string | null; page: number };
type Context = { companyId: string; period: DateRange; comparison?: DateRange; allowed: boolean; scope: string };
type ProductProps = { ctx: Context; base: PeriodPayload; options: RankOptions; setOptions: (options: RankOptions) => void; selected?: ProductSelection; select: (row?: ProductSelection) => void; canViewDocuments: boolean; canViewStock: boolean; canViewCustomers: boolean };

function Coverage({ row }: { row: Pick<ProductRankRow, "knownCostLines" | "lineCount"> }) {
  const { knownCostLines: known, lineCount: count } = row;
  const complete = known !== null && count !== null && count > 0 && known === count;
  return <div className="flex flex-wrap items-center gap-1.5"><StatusBadge tone={complete ? "success" : known === null || count === null || !count ? "default" : "warning"}>{complete ? "Completo" : known === null || count === null || !count ? "Sin datos" : "Parcial"}</StatusBadge><span className="text-xs text-muted-foreground tabular-nums">{intLabel(known)}/{intLabel(count)}</span></div>;
}
function SelectField({ label, value, allLabel, options, onChange, disabled = false }: { label: string; value: string | null; allLabel: string; options: string[]; onChange: (value: string | null) => void; disabled?: boolean }) {
  const empty = "__analysis_all__";
  const choices = [...new Set([...options.filter(s => s !== empty), ...(value && !options.includes(value) ? [value] : [])])];
  return <div className="min-w-[calc(50%-0.25rem)] flex-1 space-y-1 sm:min-w-0 sm:flex-none"><Label className="text-xs">{label}</Label><Select value={value ?? empty} onValueChange={v => onChange(v === empty ? null : v)} disabled={disabled}><SelectTrigger aria-label={label} className="h-10 w-full sm:w-44"><SelectValue /></SelectTrigger><SelectContent><SelectItem value={empty}>{allLabel}</SelectItem>{choices.map(v => <SelectItem key={v} value={v}>{v}</SelectItem>)}</SelectContent></Select></div>;
}
const strings = (value: unknown) => Array.isArray(value) ? value.filter((v): v is string => typeof v === "string" && Boolean(v.trim())) : [];
function RankPager({ page, total, onPage }: { page: number; total: number | null; onPage: (page: number) => void }) {
  if (total === null) return null;
  const pages = Math.max(1, Math.ceil(total / 10));
  return <div className="flex flex-wrap items-center justify-between gap-3 border-t p-3 text-xs text-muted-foreground"><span>{total ? `${Math.min((page - 1) * 10 + 1, total)}–${Math.min(page * 10, total)} de ${intLabel(total)} registros` : "Sin registros"}</span><div className="flex items-center gap-2"><Button type="button" size="sm" variant="outline" disabled={page <= 1} onClick={() => onPage(page - 1)}><ArrowLeft className="h-4 w-4" /><span className="sr-only sm:not-sr-only sm:ml-1">Anterior</span></Button><span>Página {page} de {pages}</span><Button type="button" size="sm" variant="outline" disabled={page >= pages} onClick={() => onPage(page + 1)}><span className="sr-only sm:not-sr-only sm:mr-1">Siguiente</span><ArrowRight className="h-4 w-4" /></Button></div></div>;
}
function Distribution({ title, subtitle, entries, kind, onCategory }: { title: string; subtitle: string; entries: Record<string, unknown>[]; kind: "category" | "customer"; onCategory?: (category: string) => void }) {
  const values = entries.flatMap((row, i) => {
    const label = textValue(row[kind === "category" ? "category" : "name"]), value = numeric(row.revenue);
    return label && value !== null ? [{ label, value, i }] : [];
  });
  const max = Math.max(1, ...values.map(v => Math.abs(v.value)));
  return <Card className="min-w-0 shadow-none border-border/70"><div className="border-b p-4"><h2 className="font-semibold">{title}</h2><p className="text-xs text-muted-foreground">{subtitle}</p></div><div className="space-y-3 p-4">
    {values.length ? values.map(({ label, value, i }) => <div key={`${label}-${i}`}>
      <div className="flex items-center justify-between gap-2 text-sm">{onCategory ? <button type="button" className="min-w-0 break-words text-left font-medium text-primary hover:underline" onClick={() => onCategory(label)}>{label} <ChevronRight className="inline h-3.5 w-3.5" /></button> : <span className="min-w-0 break-words">{label}</span>}<b className="shrink-0 tabular-nums">{moneyOrUnknown(value)}</b></div><div className="mt-1.5 h-1.5 rounded-full bg-muted"><div className={`h-full rounded-full ${value < 0 ? "bg-destructive/60" : "bg-primary/60"}`} style={{ width: `${Math.abs(value) / max * 100}%` }} /></div>
    </div>) : <p className="text-sm text-muted-foreground">No hay ventas para este desglose.</p>}
  </div></Card>;
}

export function AnalysisProducts(props: ProductProps) {
  const { ctx, base, options, setOptions, selected, select, canViewCustomers, canViewStock } = props;
  const query = useDashboardRanking({ ...ctx, allowed: ctx.allowed && !selected }, options);
  const enhanced = query.data?.kind === "v3" ? query.data.data : null;
  const unavailable = query.data?.kind === "unavailable";
  // Explicit v3 missing fallback is the actual v2 top ten, never ranked by quantity.
  const canFallback = unavailable && options.rank === "revenue" && !options.category && !options.unit && options.page === 1;
  const rows = enhanced ? records(enhanced.rows).map(parseProduct) : canFallback ? baseProducts(base) : [];
  const totals = enhanced ? record(enhanced.totals) : canFallback ? record(record(base.products).totals) : {};
  const revenue = numeric(totals.revenue);
  const known = numeric(totals.knownCostLines), lineCount = numeric(totals.lineCount);
  const coverage = known !== null && lineCount !== null && lineCount > 0 ? known / lineCount * 100 : null;
  const visibleSum = rows.length && rows.every(r => r.revenue !== null) ? rows.reduce((sum, row) => sum + row.revenue!, 0) : rows.length === 0 && (enhanced || canFallback) ? 0 : null;
  const visibleShare = revenue !== null && revenue > 0 && visibleSum !== null ? visibleSum / revenue * 100 : null;
  const scopeLabel = options.unit || options.category ? "Filtros activos" : "Período completo";
  const totalRows = enhanced ? numeric(enhanced.totalRows) : null;
  const reset = () => setOptions({ rank: "revenue", unit: null, category: null, page: 1 });
  const canInspectProduct = Boolean(canViewStock && enhanced && record(enhanced.capabilities).stock === true);
  const selectRow = (row: ProductRankRow) => {
    // The displayed unit describes the selected-period row, not the scope of the
    // comparison or historical product. Keep exactly the user's ranking filter.
    if (row.itemId && canInspectProduct) select({ id: row.itemId, unit: options.unit, page: 1 });
  };
  if (selected) return canViewStock ? <ProductDetail {...props} selected={selected} /> : <Card className="border-border/70 p-4 shadow-none"><DataState variant="empty" title="Detalle no disponible para tu permiso" description="El detalle por SKU requiere acceso de Inventario. Podés seguir consultando el ranking de ventas." actionLabel="Volver al ranking" onAction={() => select(undefined)} /></Card>;
  const canUseExpanded = Boolean(enhanced);
  return <div className="space-y-4">
    {!options.unit && options.rank === "quantity" ? <div role="status" className="rounded-md border p-3 text-sm">Elegí una unidad para comparar cantidades del mismo tipo. <Button type="button" variant="link" onClick={reset}>Volver a ingreso</Button></div> : null}
    {query.error ? <div role="alert" className="rounded-lg border border-destructive/30 p-3 text-sm"><p>{enhanced ? "No se pudo actualizar el ranking. Se muestran datos de la última consulta." : "No se pudo cargar el ranking de productos."}</p><Button size="sm" variant="outline" className="mt-2" onClick={() => void query.refetch()}>Reintentar</Button></div> : null}
    {query.isLoading ? <DataState variant="loading" title="Cargando ranking de productos" /> : null}
    {unavailable ? <div role="status" className="rounded-md border border-warning/30 bg-warning/5 p-3 text-sm">La consulta ampliada de productos aún no está disponible. Se conserva el top 10 real por ingreso; filtros avanzados, ranking por cantidad, categorías, clientes y detalle requieren actualizar los datos.{!canFallback ? <Button size="sm" variant="outline" className="ml-2" onClick={reset}>Ver top 10 por ingreso</Button> : null}</div> : null}
    {(enhanced || canFallback) ? <MetricGrid columns={4}>
      <MetricCard label="Venta neta de productos" value={moneyOrUnknown(revenue)} format="plain" helper={`${scopeLabel} · sin IVA`} />
      <MetricCard label={options.page === 1 && options.rank === "revenue" ? "Venta de los 10 principales" : "Venta de los resultados visibles"} value={moneyOrUnknown(visibleSum)} format="plain" helper={visibleShare === null ? scopeLabel : `${percentage(visibleShare)} del ingreso neto filtrado`} />
      <MetricCard label="Ganancia bruta conocida" value={moneyOrUnknown(known !== null && known > 0 ? numeric("knownGrossProfit" in totals ? totals.knownGrossProfit : totals.grossProfit) : null)} format="plain" helper={coverage !== null && coverage < 100 ? "Parcial; costo base registrado al emitir" : "Costo base al emitir; no es costo FIFO"} />
      <MetricCard label="Cobertura de costos" value={percentage(coverage)} format="plain" helper={`${intLabel(known)} de ${intLabel(lineCount)} líneas`} />
    </MetricGrid> : null}
    <Card className="min-w-0 border-border/70 shadow-none">
      <div className="space-y-3 border-b p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-semibold">{options.page === 1 ? "Top 10 productos vendidos" : "Ranking de productos"}</h2><p className="text-xs text-muted-foreground">Remitos comerciales emitidos menos devoluciones; sin IVA. {scopeLabel}.</p></div><Button type="button" size="sm" variant="outline" disabled={!rows.length || Boolean(query.error)} onClick={() => downloadRanking(rows, ctx.period)}><Download className="mr-1 h-4 w-4" /> Exportar visibles</Button></div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="flex w-full min-w-0 flex-wrap gap-1 rounded-md border bg-muted/35 p-1 sm:w-auto" role="group" aria-label="Orden del ranking">
            <Button size="sm" variant="ghost" className={options.rank === "revenue" ? "bg-primary/10 text-primary" : undefined} aria-pressed={options.rank === "revenue"} onClick={() => setOptions({ ...options, rank: "revenue", page: 1 })}>Por ingreso</Button>
            <Button size="sm" variant="ghost" className={options.rank === "quantity" ? "bg-primary/10 text-primary" : undefined} aria-pressed={options.rank === "quantity"} disabled={(!canUseExpanded || !strings(enhanced?.availableUnits).some(unit => unit !== "Sin unidad")) && options.rank !== "quantity"} onClick={() => {
              const units = strings(enhanced?.availableUnits).filter(unit => unit !== "Sin unidad");
              const unit = options.unit && options.unit !== "Sin unidad" ? options.unit : units[0] ?? null;
              if (unit) setOptions({ ...options, rank: "quantity", unit, page: 1 });
            }}>Por cantidad</Button>
          </div>
          <SelectField label="Categoría" value={options.category} allLabel="Todas las categorías" options={strings(enhanced?.availableCategories)} disabled={!canUseExpanded} onChange={category => setOptions({ ...options, category, page: 1 })} />
          <SelectField label="Unidad" value={options.unit} allLabel={options.rank === "quantity" ? "Elegí una unidad" : "Todas las unidades"} options={strings(enhanced?.availableUnits).filter(unit => options.rank !== "quantity" || unit !== "Sin unidad")} disabled={!canUseExpanded} onChange={unit => setOptions({ ...options, unit, rank: unit ? options.rank : "revenue", page: 1 })} />
          {(options.unit || options.category || options.page !== 1) ? <Button variant="ghost" size="sm" onClick={reset}>Limpiar filtros</Button> : null}
        </div>
        {options.rank === "quantity" ? <p className="text-xs text-muted-foreground">Sólo {options.unit}; nunca se suman ni comparan cantidades heterogéneas.</p> : null}
      </div>
      {rows.length ? <div data-table-id="dashboard-analysis-ranking" data-table-pattern="ledger" data-table-layout="ranked-list">
        <div className="hidden grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.15fr)_minmax(0,.85fr)_minmax(0,1.1fr)_minmax(0,1fr)_2rem] gap-3 border-b bg-muted/45 px-4 py-2 text-xs font-medium text-muted-foreground lg:grid">
          <span># / Producto</span><span className="text-right">Cantidad neta</span><span className="text-right">Venta neta</span><span className="text-right">Participación</span><span className="text-right">Costo conocido</span><span>Cobertura</span><span />
        </div>
        <div className="divide-y">{rows.map((row, i) => <div key={`${row.itemId ?? row.sku}-${row.unit}-${i}`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-1.5 px-3 py-2.5 sm:px-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.15fr)_minmax(0,.85fr)_minmax(0,1.1fr)_minmax(0,1fr)_2rem] lg:items-center lg:gap-3">
          <div className="min-w-0"><p className="break-words text-sm font-semibold"><span className="mr-2 text-xs text-muted-foreground tabular-nums">{String((options.page - 1) * 10 + i + 1).padStart(2, "0")}</span>{row.name}</p><p className="text-xs text-muted-foreground">SKU {row.sku}</p></div>
          <div className="text-right text-sm tabular-nums"><small className="block text-xs text-muted-foreground lg:hidden">Cantidad neta</small>{row.quantity === null && row.unitBreakdown.length ? <div className="space-y-1">{row.unitBreakdown.map(part => <span key={part.unit} className="block">{qtyLabel(part.quantity, part.unit)}</span>)}</div> : qtyLabel(row.quantity, row.unit)}</div>
          <div className="min-w-0 lg:text-right"><small className="block text-xs text-muted-foreground lg:hidden">Venta neta sin IVA</small><b className="break-words text-sm tabular-nums">{moneyOrUnknown(row.revenue)}</b>{ctx.comparison && row.previousRevenue !== null ? <p className="text-[11px] text-muted-foreground">{changeLabel(ratioChange(row.revenue, row.previousRevenue))}</p> : null}<p className="text-[11px] text-muted-foreground lg:hidden">{percentage(row.sharePct)} del ingreso neto</p></div>
          <div className="hidden text-right text-xs text-muted-foreground tabular-nums lg:block">{percentage(row.sharePct)}</div>
          <div className="min-w-0 text-right"><small className="block text-xs text-muted-foreground lg:hidden">Costo histórico conocido</small><span className="break-words text-sm tabular-nums">{moneyOrUnknown(row.cost)}</span></div>
          <Coverage row={row} />
          <Button type="button" size="sm" variant="ghost" className="min-h-11 justify-self-end lg:min-h-9 lg:w-8 lg:px-0" aria-label={`Ver detalle de ${row.name} ${row.unit}`} disabled={!canInspectProduct || !row.itemId} onClick={() => selectRow(row)}><span className="lg:sr-only">Ver detalle</span><ChevronRight className="h-4 w-4" /></Button>
        </div>)}</div>
      </div> : !query.isLoading && !query.error && (enhanced || canFallback) ? <DataState variant="empty" title="No hay productos vendidos" description="No se encontraron remitos comerciales emitidos para esta selección." /> : null}
      {enhanced ? <RankPager page={options.page} total={totalRows} onPage={page => setOptions({ ...options, page })} /> : canFallback ? <div className="border-t p-3 text-xs text-muted-foreground">Hasta 10 productos por ingreso neto; el universo completo requiere la consulta ampliada.</div> : null}
    </Card>
    {enhanced ? <><h2 className="font-semibold">Composición de ventas</h2><div className="grid gap-4 xl:grid-cols-2">
      <Distribution title="Por categoría actual" subtitle={`Sin IVA · clasificación actual, no histórica · ${scopeLabel}`} kind="category" entries={records(enhanced.categories)} onCategory={category => setOptions({ ...options, category, page: 1 })} />
      {canViewCustomers && record(enhanced.capabilities).customers === true ? <Distribution title="Concentración por cliente" subtitle={`Sin IVA · ocasionales agrupados · ${scopeLabel}`} kind="customer" entries={records(enhanced.customers)} /> : <Card className="border-border/70 p-4 shadow-none"><h2 className="font-semibold">Concentración por cliente</h2><p className="mt-2 text-sm text-muted-foreground">Requiere permiso de Clientes.</p></Card>}
    </div></> : null}
  </div>;
}

function ProductDetail({ ctx, selected, select, canViewDocuments, canViewStock }: ProductProps & { selected: ProductSelection }) {
  const query = useDashboardProductDetail({ ...ctx, allowed: ctx.allowed && canViewStock }, selected.id, selected.unit, selected.page);
  const data = query.data?.kind === "v3" ? query.data.data : null;
  const row = data?.product ? parseProduct(record(data.product)) : null;
  const margin = row && row.grossProfit !== null && row.knownNetRevenue !== null && row.knownNetRevenue > 0 ? row.grossProfit / row.knownNetRevenue * 100 : null;
  return <div className="space-y-4">
    <Button variant="ghost" size="sm" onClick={() => select(undefined)}><ArrowLeft className="mr-1 h-4 w-4" /> Volver al ranking</Button>
    {query.isLoading ? <DataState variant="loading" title="Cargando detalle del producto" /> : null}
    {query.error ? <div role="alert" className="rounded-md border border-destructive/30 p-3 text-sm">{data ? "Detalle de la última consulta, sin actualizar." : "No se pudo cargar el detalle."}<Button className="ml-2" size="sm" variant="outline" onClick={() => void query.refetch()}>Reintentar</Button></div> : null}
    {query.data?.kind === "unavailable" ? <DataState variant="empty" title="Detalle ampliado no disponible" description="La consulta de detalle por SKU todavía requiere actualizar los datos." actionLabel="Volver al ranking" onAction={() => select(undefined)} /> : null}
    {data && !row ? <DataState variant="empty" title="Producto no disponible" description="No hay datos del producto en este período o no tenés acceso." actionLabel="Volver al ranking" onAction={() => select(undefined)} /> : null}
    {row && data ? <>
      <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="break-words text-xl font-semibold">{row.name}</h2><p className="text-xs text-muted-foreground">SKU {row.sku} · {row.unit} · {periodLabel(ctx.period)}</p></div>{canViewStock && record(data.capabilities).stock === true ? <Button asChild variant="outline" size="sm"><Link to={`/stock?itemId=${encodeURIComponent(selected.id)}`}>Consultar stock</Link></Button> : null}</div>
      <MetricGrid columns={4}>
        <MetricCard label="Cantidad neta" value={row.quantity === null && row.unitBreakdown.length ? "Por unidad" : qtyLabel(row.quantity, row.unit)} format="plain" helper={row.quantity === null && row.unitBreakdown.length ? row.unitBreakdown.map(part => qtyLabel(part.quantity, part.unit)).join(" · ") : `${qtyLabel(row.quantityIssued, row.unit)} emitidas · ${qtyLabel(row.quantityReturned, row.unit)} devueltas`} />
        <MetricCard label="Ingreso neto sin IVA" value={moneyOrUnknown(row.revenue)} format="plain" helper={ctx.comparison ? changeLabel(ratioChange(row.revenue, row.previousRevenue)) : "Remitos menos devoluciones"} />
        <MetricCard label="Costo histórico conocido" value={moneyOrUnknown(row.cost)} format="plain" helper={`${intLabel(row.knownCostLines)}/${intLabel(row.lineCount)} líneas con costo`} />
        <MetricCard label="Ganancia bruta conocida" value={moneyOrUnknown(row.grossProfit)} format="plain" helper={margin !== null ? `${percentage(margin)} según costo base al emitir; no FIFO` : "Falta cobertura verificable"} />
      </MetricGrid>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <AnalysisTrend title="Evolución del producto" subtitle="Ingreso neto sin IVA · días comparables" points={makeTrend(records(data.buckets), undefined, "revenue")} />
        <Card className="min-w-0 border-border/70 p-4 shadow-none"><h2 className="font-semibold">Desglose del período</h2><p className="text-xs text-muted-foreground">Importes documentados; no equivalen a cobros</p><dl className="mt-3 divide-y text-sm">{[
          ["Remitos emitidos", row.issuedRevenue], ["Devoluciones emitidas", row.returnedRevenue === null ? null : -row.returnedRevenue], ["Ingreso neto", row.revenue],
          ["Ingreso neto promedio por unidad", row.quantity !== null && row.quantity > 0 && row.revenue !== null ? row.revenue / row.quantity : null],
        ].map(([label, value]) => <div key={String(label)} className="flex justify-between gap-2 py-3"><dt>{label}</dt><dd className="shrink-0 font-semibold tabular-nums">{moneyOrUnknown(value as number | null)}</dd></div>)}</dl><Coverage row={row} /></Card>
      </div>
      {canViewDocuments && record(data.capabilities).documents === true ? <Card className="min-w-0 border-border/70 shadow-none"><div className="border-b p-4"><h2 className="font-semibold">Documentos del producto</h2><p className="text-xs text-muted-foreground">Remitos y devoluciones emitidos del período</p></div>
        {records(data.documents).length ? <div className="divide-y" data-table-id="dashboard-product-documents" data-table-pattern="ledger" data-table-layout="ranked-list">{records(data.documents).map((doc, i) => {
          const documentId = textValue(doc.documentId), isReturn = doc.documentType === "REMITO_DEVOLUCION";
          const number = doc.number !== null && doc.number !== undefined ? `${String(doc.pointOfSale ?? "").padStart(4, "0")}-${String(doc.number).padStart(8, "0")}` : "Sin número";
          return <div key={documentId ?? i} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-4 py-3 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto_minmax(0,1fr)_auto]"><div><p className="font-medium tabular-nums">{number}</p><p className="text-xs text-muted-foreground">{typeof doc.issueDate === "string" ? formatBusinessDate(doc.issueDate) : "Sin fecha"}</p></div><div><StatusBadge tone={isReturn ? "info" : "default"}>{isReturn ? "Devolución" : "Remito"}</StatusBadge></div><span className="text-right tabular-nums">{qtyLabel(numeric(doc.quantity), row.unit)}</span><span className="text-right font-semibold tabular-nums">{moneyOrUnknown(numeric(doc.revenue))}</span>{documentId ? <Button asChild variant="ghost" size="sm" className="col-span-2 justify-self-end sm:col-span-1"><Link to={`/documents?document_id=${encodeURIComponent(documentId)}`}>Ver documento <ChevronRight className="h-4 w-4" /></Link></Button> : null}</div>;
        })}</div> : <DataState variant="empty" title="No hay documentos para mostrar" />}
        <RankPager page={selected.page} total={numeric(data.documentTotal)} onPage={page => select({ ...selected, page })} />
      </Card> : <p className="text-sm text-muted-foreground">Los comprobantes individuales requieren permiso Documentos.</p>}
    </> : null}
  </div>;
}
