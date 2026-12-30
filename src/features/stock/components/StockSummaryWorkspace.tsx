import { itemCommercialAttributesText } from "@/lib/item-display";
import { useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { ArrowUpRight, ChevronDown, Loader2, RefreshCw, Sparkles } from "lucide-react";
import { DataTable } from "@/components/data-table/DataTable";
import { DataTablePagination } from "@/components/data-table/DataTablePagination";
import { ClearableSearchInput } from "@/components/common/ClearableSearchInput";
import { DataState } from "@/components/common/DataState";
import { MetricCard, MetricGrid, PrimaryCell, StatusBadge } from "@/components/common/VisualSystem";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card } from "@/components/ui/card";
import { FilterToolbar } from "@/components/ui/page";
import { cn } from "@/lib/utils";
import { formatStockBalance } from "@/lib/stock-existence";
import { usePaginationSlice } from "@/hooks/use-pagination-slice";
import { getStockInsightKindLabel, type StockInsight } from "../insights";
import { buildStockSummary, DEFAULT_SUMMARY_CRITERIA, filterStockSummary, formatSummaryCoverage, STOCK_REASONS, type StockSummaryCriteria, type StockSummaryEntry, type StockSummaryFilter } from "../summary";
import type { StockRow } from "../types";
import type { StockAiSummaryResult } from "../aiAlerts";

type Props = {
  summary: ReturnType<typeof buildStockSummary>;
  loading: boolean;
  refreshing: boolean;
  error?: unknown;
  onRefresh: () => void;
  onViewAllStock: () => void;
  onView: (row: StockRow) => void;
  onViewMovements: (row: StockRow) => void;
  pageSize: number;
  pageSizeOptions: readonly number[];
  onPageSizeChange: (pageSize: number) => void;
  aiSummary: StockAiSummaryResult | null;
  aiPending: boolean;
  aiError?: string;
  onAiSummary: () => void;
};

const tones = { negative: "danger", urgent: "danger", soon: "warning", opportunity: "info", signal: "muted" } as const;
const count = (n: number) => n.toLocaleString("es-AR");

function SummaryMetric({ label, value, helper, tone, action, onClick }: {
  label: string; value: number; helper: string;
  tone?: "danger" | "info"; action: string; onClick: () => void;
}) {
  return <div className="relative min-w-0 rounded-lg focus-within:outline focus-within:outline-2 focus-within:outline-primary">
    <MetricCard label={label} value={count(value)} format="plain" tone={tone} helper={helper} icon={<ArrowUpRight className="h-4 w-4" />} className="h-full max-sm:[&_span[title]]:text-xl" />
    <button type="button" aria-label={action} onClick={onClick} className="absolute inset-0 rounded-lg outline-none transition-colors hover:bg-muted/10" />
  </div>;
}

export function StockSummaryWorkspace(props: Props) {
  const { summary, loading, refreshing, error, onRefresh, onViewAllStock, onView, onViewMovements,
    pageSize, pageSizeOptions, onPageSizeChange, aiSummary, aiPending, aiError, onAiSummary } = props;
  const [criteria, setCriteria] = useState<StockSummaryCriteria>(DEFAULT_SUMMARY_CRITERIA);
  const [page, setPage] = useState(1);
  const [advanced, setAdvanced] = useState(false);
  const changeCriteria = (patch: Partial<StockSummaryCriteria>) => { setCriteria(current => ({ ...current, ...patch })); setPage(1); };
  const setPriority = (priority: StockSummaryFilter) => changeCriteria({ priority, kind: "ALL" });
  const clear = () => { setCriteria(DEFAULT_SUMMARY_CRITERIA); setPage(1); };
  const filtered = useMemo(() => filterStockSummary(summary.entries, criteria), [summary.entries, criteria]);
  const pagination = usePaginationSlice({ items: filtered, page, pageSize });
  const { counts } = summary;
  const kinds = Object.keys(STOCK_REASONS) as StockInsight["kind"][];
  const priorityOptions: { value: StockSummaryFilter; label: string; count: number }[] = [
    { value: "all", label: "Todos", count: summary.alertCount },
    { value: "negative", label: "Negativos", count: counts.negative },
    { value: "urgent", label: "Reponer", count: counts.urgent },
    { value: "soon", label: "Revisar pronto", count: counts.soon },
    { value: "opportunity", label: "Oportunidades", count: counts.opportunity },
  ];
  const hasDetailedFilters = Boolean(criteria.search.trim()) || criteria.kind !== "ALL" || criteria.demand !== "ALL";
  const hasFilters = criteria.priority !== "all" || hasDetailedFilters;
  const columns = useMemo<ColumnDef<StockSummaryEntry, unknown>[]>(() => [
    { id: "product", header: "Producto / SKU", cell: ({ row }) => {
      const item = row.original.row;
      const metadata = [item.item_sku, item.item_brand, item.item_model, itemCommercialAttributesText({attributes:item.item_attributes,characteristics_v2:item.item_characteristics_v2}), item.item_category, item.item_supplier]
        .filter((value, index, values) => Boolean(value) && value !== item.item_name && values.indexOf(value) === index).join(" · ");
      return <PrimaryCell title={item.item_name} metadata={metadata} />;
    }},
    { id: "reason", header: "Motivo", cell: ({ row }) => <div className="space-y-1">
      <StatusBadge tone={tones[row.original.priority]}>{getStockInsightKindLabel(row.original.primary.kind)}</StatusBadge>
      {row.original.reasons.length > 1 ? <p className="text-xs text-muted-foreground">+{row.original.reasons.length - 1} {row.original.reasons.length === 2 ? "motivo" : "motivos"}</p> : null}
    </div> },
    { id: "balance", header: "Existencia", meta: { className: "text-right", cellClassName: "text-right" }, cell: ({ row }) =>
      <span className={cn("whitespace-nowrap font-semibold tabular-nums", row.original.row.total <= 0 && row.original.priority !== "signal" && "text-destructive")}>
        {formatStockBalance(row.original.row.total)} {row.original.row.item_unit}
      </span> },
    { id: "coverage", header: "Cobertura", meta: { className: "text-right", cellClassName: "text-right" }, cell: ({ row }) =>
      <span className="whitespace-nowrap tabular-nums">{formatSummaryCoverage(row.original.row)}</span> },
    { id: "suggestion", header: "Acción sugerida", cell: ({ row }) => <span className="text-sm">{STOCK_REASONS[row.original.primary.kind]}</span> },
    { id: "actions", header: "Acciones", cell: ({ row }) => <div className="flex flex-wrap justify-end gap-1 md:flex-nowrap">
      <Button variant="outline" size="sm" type="button" className="min-h-11 flex-1 whitespace-nowrap md:min-h-9 md:flex-none" aria-label={`Ver detalle de ${row.original.row.item_name} ${row.original.row.item_sku}`} onClick={() => onView(row.original.row)}>Ver detalle</Button>
      <Button variant="ghost" size="sm" type="button" className="min-h-11 flex-1 whitespace-nowrap md:min-h-9 md:flex-none" disabled={!row.original.row.item_sku} aria-label={`Buscar movimientos de ${row.original.row.item_name} ${row.original.row.item_sku}`} onClick={() => onViewMovements(row.original.row)}>Movimientos <ArrowUpRight className="h-3.5 w-3.5" /></Button>
    </div> },
  ], [onView, onViewMovements]);

  if (error) return <DataState variant="error" title="No se pudo cargar el stock" description="No se pudieron verificar existencias ni alertas." actionLabel="Reintentar" onAction={onRefresh} />;
  if (loading) return <DataState variant="loading" title="Cargando resumen de Stock" />;
  if (!summary.total) return <DataState variant="empty" title="No hay productos activos para consultar" description="Las alertas se calculan cuando hay productos y existencias disponibles." actionLabel="Ver Stock" onAction={onViewAllStock} />;

  return <div className="space-y-3">
    <MetricGrid className="gap-2 sm:gap-3">
      <SummaryMetric label="Productos consultados" value={summary.total} helper={`${count(summary.withStock)} con existencia`} action="Ver todos los productos en Stock" onClick={onViewAllStock} />
      <SummaryMetric label="Stock negativo" value={counts.negative} helper="Verificar movimientos y saldo" tone="danger" action="Filtrar productos con stock negativo" onClick={() => setPriority("negative")} />
      <SummaryMetric label="Reponer urgente" value={counts.urgent} helper={`${count(summary.stockoutCount)} sin stock · ${count(summary.urgentCoverageCount)} cobertura ≤ 7 días`} tone="danger" action="Filtrar productos para reponer urgente" onClick={() => setPriority("urgent")} />
      <SummaryMetric label="Otras alertas" value={counts.soon + counts.opportunity} helper={`${count(counts.soon)} revisar pronto · ${count(counts.opportunity)} oportunidades`} tone="info" action="Filtrar otras alertas" onClick={() => setPriority("other")} />
    </MetricGrid>
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
      <span><strong className="text-foreground">{count(summary.withoutAlerts)}</strong> sin alertas de estas reglas</span>
      <span aria-hidden="true">·</span>
      <Button type="button" variant="link" className="h-auto min-h-6 whitespace-normal px-0 py-0 text-xs text-primary" onClick={() => setPriority("signal")}>
        {count(counts.signal)} sin saldo ni salidas
      </Button>
      <span className="hidden sm:inline">· Conteo por producto, según su mayor prioridad</span>
    </div>
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0"><h2 className="text-base font-semibold sm:text-lg">Productos para revisar</h2><p className="text-xs text-muted-foreground">Ordenados por prioridad. Consultá el saldo y la cobertura antes de actuar.</p></div>
      <Button size="sm" type="button" variant="outline" className="min-h-11 shrink-0 sm:min-h-9" disabled={refreshing} onClick={onRefresh}>
        <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} /> {refreshing ? "Actualizando…" : "Actualizar"}
      </Button>
    </div>
    <Card className="min-w-0 overflow-hidden border-0 bg-transparent shadow-none md:border md:bg-card">
      <FilterToolbar className="grid grid-cols-2 items-end gap-2 rounded-none border-x-0 border-t-0 md:grid-cols-[minmax(12rem,1fr)_minmax(9rem,auto)_minmax(9rem,auto)_auto]">
        <div className="col-span-2 min-w-0 md:col-span-1">
          <Label htmlFor="summary-search" className="sr-only">Buscar producto para revisar</Label>
          <ClearableSearchInput id="summary-search" placeholder="Nombre, SKU, marca o proveedor" value={criteria.search} onValueChange={search => changeCriteria({ search })} />
        </div>
        <div className="min-w-0 md:hidden">
          <Select value={criteria.priority} onValueChange={value => setPriority(value as StockSummaryFilter)}>
            <SelectTrigger aria-label="Prioridad"><SelectValue /></SelectTrigger>
            <SelectContent>{[...priorityOptions, { value: "other", label: "Otras alertas", count: counts.soon + counts.opportunity }, { value: "signal", label: "Sin señal", count: counts.signal }].map(option =>
              <SelectItem key={option.value} value={option.value}>{option.label} ({count(option.count)})</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <Button type="button" variant="outline" className="md:hidden" aria-expanded={advanced} onClick={() => setAdvanced(!advanced)}>
          Filtros {criteria.kind !== "ALL" || criteria.demand !== "ALL" ? `· ${Number(criteria.kind !== "ALL") + Number(criteria.demand !== "ALL")}` : ""} <ChevronDown className="h-4 w-4" />
        </Button>
        <div className={cn("min-w-0 md:block", !advanced && "hidden")}>
          <Select value={criteria.kind} onValueChange={value => changeCriteria({ kind: value as StockSummaryCriteria["kind"], priority: value === "NO_SIGNAL" ? "signal" : criteria.priority === "signal" && value !== "ALL" ? "all" : criteria.priority })}>
            <SelectTrigger aria-label="Motivo de alerta"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="ALL">Todos los motivos</SelectItem>{kinds.map(kind => <SelectItem key={kind} value={kind}>{getStockInsightKindLabel(kind)}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className={cn("min-w-0 md:block", !advanced && "hidden")}>
          <Select value={criteria.demand} onValueChange={value => changeCriteria({ demand: value as StockSummaryCriteria["demand"] })}>
            <SelectTrigger aria-label="Rotación"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="ALL">Toda rotación</SelectItem><SelectItem value="HIGH">Alta rotación</SelectItem><SelectItem value="MEDIUM">Rotación media</SelectItem><SelectItem value="LOW">Baja rotación</SelectItem></SelectContent>
          </Select>
        </div>
        <Button type="button" variant="ghost" disabled={!hasFilters} className={cn("col-span-2 md:col-span-1 md:inline-flex", !advanced && !hasDetailedFilters && "hidden")} onClick={clear}>Limpiar filtros</Button>
      </FilterToolbar>
      <div className="hidden flex-wrap gap-2 border-b border-border px-3 py-2 md:flex">
        {priorityOptions.map(option => <Button type="button" variant="outline" size="sm" className={cn("h-8", criteria.priority === option.value && "border-primary/30 bg-primary/10 text-primary hover:bg-primary/10")} key={option.value} aria-pressed={criteria.priority === option.value} onClick={() => setPriority(option.value)}>
          {option.label} <span className={cn("tabular-nums", criteria.priority === option.value ? "text-primary" : "text-muted-foreground")}>{count(option.count)}</span>
        </Button>)}
        {criteria.priority === "other" || criteria.priority === "signal" ? <Button type="button" variant="outline" size="sm" className="h-8 border-primary/30 bg-primary/10 text-primary" aria-pressed>{criteria.priority === "other" ? "Otras alertas" : "Sin señal"}</Button> : null}
      </div>
      <DataTable tableId="stock-summary" pattern="list" columns={columns} data={pagination.pagedItems} getRowId={entry => entry.row.item_id}
        density="compact" mobile={{ primary: "product", labels: { reason: "Motivo", balance: "Existencia", coverage: "Cobertura", suggestion: "Sugerencia" }, wide: ["reason", "suggestion"] }}
        emptyMessage={hasFilters ? "No hay productos que coincidan con estos filtros." : "No hay alertas operativas según las reglas actuales."}
        emptyActionLabel={hasFilters ? "Limpiar filtros" : undefined} onEmptyAction={hasFilters ? clear : undefined} />
      <DataTablePagination page={pagination.page} totalPages={pagination.totalPages} totalItems={filtered.length}
        rangeStart={pagination.rangeStart} rangeEnd={pagination.rangeEnd} pageSize={pageSize} pageSizeOptions={pageSizeOptions}
        onPageChange={setPage} onPageSizeChange={size => { onPageSizeChange(size); setPage(1); }} itemLabel="productos" />
    </Card>
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-3">
      <div className="min-w-0 flex-1 space-y-1 text-xs text-muted-foreground">
        <p><strong className="text-foreground">Fuente:</strong> salidas reales de 30, 90 y 365 días y cobertura estimada. Las sugerencias no registran compras ni movimientos.</p>
        {aiSummary?.summary ? <p className="break-words text-sm text-foreground">{aiSummary.summary}</p> : null}
        {aiSummary?.model ? <p>Resumen IA: {aiSummary.model}</p> : null}
        {aiError ? <p role="alert" className="text-destructive">{aiError}</p> : null}
      </div>
      <Button type="button" variant="outline" size="sm" className="min-h-11 shrink-0 sm:min-h-9" disabled={!summary.alertCount || aiPending} onClick={onAiSummary}>
        {aiPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
        {aiPending ? "Generando…" : aiSummary ? "Actualizar resumen IA" : aiError ? "Reintentar IA" : "Resumir con IA"}
      </Button>
    </div>
  </div>;
}
