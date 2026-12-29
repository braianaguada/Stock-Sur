import { useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { EntityDialog } from "@/components/common/EntityDialog";
import { DataState } from "@/components/common/DataState";
import { MoneyCell, PrimaryCell, MetricCard, MetricGrid, CategoryBadge } from "@/components/common/VisualSystem";
import { DataTable } from "@/components/data-table/DataTable";
import { DataTablePagination } from "@/components/data-table/DataTablePagination";
import { Button } from "@/components/ui/button";
import { usePaginationSlice } from "@/hooks/use-pagination-slice";
import { formatStockBalance } from "@/lib/stock-existence";
import { type StockCostLot } from "../cost-lots";
import { analyzePurchaseCosts } from "../purchase-cost-insights";
import { CostTimeline, type HistorySeries } from "./CostTimeline";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/query-keys";
import { z } from "zod";
import { useStockCostLots } from "../hooks/useStockCostLots";
import type { StockRow } from "../types";

const kindLabel: Record<StockCostLot["kind"], string> = {
  PURCHASE: "Compra", UNVALUED: "Ingreso sin costo", OPENING: "Saldo anterior", SHORTAGE: "Saldo a compensar",
};
const dateLabel = (value: string) => new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeZone: "America/Argentina/Buenos_Aires" }).format(new Date(value));

const sourceSchema = z.array(z.object({ lot_id:z.string(), order_id:z.string().nullable(), order_number:z.number().nullable(), intake_id:z.string().nullable().optional(), receipt_id:z.string(), reference:z.string().nullable(), supplier:z.string(), currency:z.enum(["ARS","USD"]), net_cost_per_order_unit:z.number().nullable(), exchange_rate:z.number().nullable(), conversion_factor:z.coerce.number() }));

type LotSubject = Pick<StockRow, "item_id" | "item_name" | "item_sku" | "item_unit"> & { total: number | null };
export function StockCostLotsPanel({ companyId, item, canReadPurchaseSources = false, priceSeries, days = 90 }: {
  companyId: string; item: LotSubject; canReadPurchaseSources?: boolean; priceSeries?: HistorySeries; days?: number;
}) {
  const query = useStockCostLots(companyId, item.item_id);
  const data = query.data ?? [];
  const [page, setPage] = useState(1);
  const [showExhausted, setShowExhausted] = useState(false);
  const [pageSize, setPageSize] = useState(10);
  const visibleLots = data.filter(lot => showExhausted || lot.remaining_quantity !== 0);
  const pagination = usePaginationSlice({ items: visibleLots, page, pageSize });
  const totals = analyzePurchaseCosts(data);
  const balanceDiffers = item.total !== null && Math.abs(totals.remainingQuantity - item.total) > 1e-8 * Math.max(1, Math.abs(item.total));
  const sourceQuery = useQuery({ queryKey: [...queryKeys.stock.costLots(companyId,item.item_id),"sources"], enabled: canReadPurchaseSources,
    queryFn: async () => { const { data, error } = await supabase.rpc("list_item_purchase_lot_sources", {p_company_id:companyId, p_item_id:item.item_id}); if(error)throw error; return sourceSchema.parse(data); } });
  const sources = useMemo(()=>new Map((sourceQuery.data??[]).map(row=>[row.lot_id,row])),[sourceQuery.data]);
  const priceSeriesForRange = priceSeries ? [priceSeries] : [];
  const cutoff = Date.now()-days*86400000;
  const history: HistorySeries = {name:"Costo de compra neto",color:"#b77923",points:totals.points.filter(p=>Date.parse(p.date)>=cutoff).map(p=>({id:p.id,date:p.date,value:p.unitCost,label:p.supplier??undefined}))};
  const variation = totals.variationPct === null ? "Sin comparación equivalente" : `${totals.variationPct>0?"+":""}${totals.variationPct.toLocaleString("es-AR",{maximumFractionDigits:1})}% vs. compra anterior`;
  const quantity = (value: number) => `${formatStockBalance(value)} ${item.item_unit}`.trim();
  const columns = useMemo<ColumnDef<StockCostLot, unknown>[]>(() => [
    { id: "origin", header: "Origen", cell: ({ row: { original: lot } }) => { const source=sources.get(lot.id); return <div className="space-y-1"><PrimaryCell title={lot.supplier || (lot.valuation_revision?"Compra valuada":kindLabel[lot.kind])} metadata={dateLabel(lot.acquired_at)} />{source && <div className="break-words text-xs text-muted-foreground">{source.order_number===null?"Compra directa":`Pedido #${source.order_number}`}{source.reference ? ` · ${source.reference}` : ""}{source.currency==="USD" && source.exchange_rate!==null ? ` · USD · TC ${source.exchange_rate.toLocaleString("es-AR")}` : ""}</div>}{lot.supplier ? <CategoryBadge>{lot.valuation_revision?"Compra valuada":kindLabel[lot.kind]}</CategoryBadge> : null}</div>; } },
    { id: "cost", header: "Costo unitario (ARS)", meta: { className: "text-right", cellClassName: "text-right" }, cell: ({ row }) => row.original.unit_cost_ars === null
      ? <span className="text-xs text-muted-foreground">Sin costo registrado</span> : <div className="space-y-1"><MoneyCell value={row.original.unit_cost_ars} />{row.original.valuation_revision&&<p className="text-xs text-muted-foreground">Costo puesto confirmado · Rev. {row.original.valuation_revision}<br/>Neto: {row.original.net_unit_cost_ars?.toLocaleString("es-AR",{style:"currency",currency:"ARS"})??"Sin confirmar"}</p>}</div> },
    { id: "received", header: "Cantidad de origen", meta: { className: "text-right", cellClassName: "text-right" }, cell: ({ row }) =>
      <span className="whitespace-nowrap tabular-nums">{formatStockBalance(row.original.received_quantity)} {item.item_unit}</span> },
    { id: "remaining", header: "Saldo del lote", meta: { className: "text-right", cellClassName: "text-right" }, cell: ({ row }) =>
      <span className={`whitespace-nowrap font-medium tabular-nums ${row.original.remaining_quantity < 0 ? "text-destructive" : ""}`}>{formatStockBalance(row.original.remaining_quantity)} {item.item_unit}</span> },
    { id: "value", header: "Valor disponible (ARS)", meta: { className: "text-right", cellClassName: "text-right" }, cell: ({ row }) =>
      row.original.remaining_quantity <= 0 || row.original.unit_cost_ars === null || row.original.remaining_value_ars === null
        ? <span className="text-xs text-muted-foreground">{row.original.remaining_quantity > 0 ? "Sin costo registrado" : "No aplica"}</span>
        : <MoneyCell value={row.original.remaining_value_ars} /> },
  ], [item.item_unit,sources]);

  return <div className="space-y-3">
      <p className="text-sm text-muted-foreground">Las salidas consumen primero las existencias más antiguas (FIFO). Los costos de compra se conservan por lote, independientemente del costo base y del precio de venta.</p>
      {query.error ? <DataState variant="error" title="No se pudieron consultar los lotes" description="No se verificó la existencia valuada. Revisá tu acceso o reintentá." actionLabel="Reintentar" onAction={() => void query.refetch()} />
      : query.isLoading ? <DataState variant="loading" title="Consultando lotes y costos" />
      : data.length === 0 ? <><DataState variant="empty" title="Sin lotes registrados" description="Todavía no hay lotes de costo asociados a este producto. No se estiman costos a partir del precio base." />{priceSeries&&<CostTimeline series={[priceSeries]} />}</>
      : <>
        <MetricGrid columns={4}>
          <MetricCard label="Valor con costo registrado" value={totals.knownQuantity > 0 ? totals.knownValue : totals.unvaluedQuantity > 0 ? "Sin costo confirmado" : "Sin saldo positivo"} helper={totals.knownQuantity > 0 ? quantity(totals.knownQuantity) + " valorizadas" : totals.unvaluedQuantity > 0 ? "No equivale a costo cero" : "No hay existencia disponible para valorar"} />
          <MetricCard label="Costo puesto promedio" value={totals.averageKnownCost??"Sin dato"} helper={`${item.item_unit} · ponderado por saldo`} />
          <MetricCard label="Último costo neto" value={totals.latest?.unitCost??"Sin dato"} helper={variation} />
          <MetricCard label="Existencia sin costo" value={quantity(totals.unvaluedQuantity)} format="plain" helper={totals.shortageQuantity>0?`Saldo a compensar: ${quantity(totals.shortageQuantity)}`:"Saldo sin costo documentado"} />
        </MetricGrid>
        <p className="text-xs text-muted-foreground">Valuación neta ARS, sólo de unidades positivas con costo documentado. {totals.confirmedCoverage===null?"Sin saldo positivo para medir cobertura.":`${totals.confirmedCoverage.toLocaleString("es-AR",{maximumFractionDigits:1})}% de la existencia positiva tiene costo registrado.`} No se revaloriza con el costo base ni se mezcla con el precio de venta.</p>
        <section className="space-y-2 rounded-lg border p-3"><h3 className="text-sm font-semibold">Evolución · últimos {days} días</h3><CostTimeline series={[history,...priceSeriesForRange]} /></section>
        {canReadPurchaseSources&&sourceQuery.isError&&<DataState variant="error" title="Origen de compra no disponible" description="Los lotes siguen visibles. No se pudo comprobar el pedido o remito asociado." actionLabel="Reintentar" onAction={()=>void sourceQuery.refetch()} /> }
        {balanceDiffers ? <div role="alert" className="rounded-md border border-warning/30 bg-warning/10 p-3 text-sm">Saldo de lotes consultado: {quantity(totals.remainingQuantity)}. Existencia de Stock: {quantity(item.total)}. Las consultas pueden corresponder a momentos distintos; actualizá ambas antes de conciliar.</div> : null}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-semibold">Lotes de ingreso</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" aria-pressed={showExhausted} onClick={() => { setShowExhausted(!showExhausted); setPage(1); }}>{showExhausted ? "Ocultar agotados" : "Mostrar agotados"}</Button>
            <Button type="button" variant="outline" size="sm" disabled={query.isFetching} onClick={() => { void query.refetch(); if(canReadPurchaseSources)void sourceQuery.refetch(); }}>{query.isFetching ? "Actualizando…" : "Actualizar"}</Button>
          </div>
        </div>
        <div className="min-w-0 rounded-lg border">
          <DataTable tableId="stock-cost-lots" pattern="ledger" columns={columns} data={pagination.pagedItems} getRowId={lot => lot.id}
            density="compact" mobile={{ primary: "origin", labels: { cost: "Costo unitario (ARS)", received: "Cantidad de origen", remaining: "Saldo del lote", value: "Valor disponible (ARS)" }, wide: ["cost", "value"] }}
            emptyMessage="No hay lotes con saldo. Podés consultar los lotes agotados." emptyActionLabel={!showExhausted ? "Mostrar agotados" : undefined}
            onEmptyAction={!showExhausted ? () => { setShowExhausted(true); setPage(1); } : undefined} />
          <DataTablePagination page={pagination.page} totalPages={pagination.totalPages} totalItems={visibleLots.length}
            rangeStart={pagination.rangeStart} rangeEnd={pagination.rangeEnd} pageSize={pageSize} pageSizeOptions={[10, 50, 100]}
            onPageChange={setPage} onPageSizeChange={size => { setPageSize(size); setPage(1); }} itemLabel="lotes" />
        </div>
      </>}
  </div>;
}

export function StockCostLotsDialog({ companyId, item, onClose, canReadPurchaseSources = false }: { companyId: string; item: StockRow; onClose: () => void; canReadPurchaseSources?: boolean }) {
  return <EntityDialog open onOpenChange={open=>{if(!open)onClose();}} title="Lotes y costos de compra" description={`${item.item_name} · SKU ${item.item_sku}`} contentClassName="sm:max-w-5xl" mobileFullScreen focusHeading footer={<Button type="button" variant="outline" onClick={onClose}>Volver a existencias</Button>}>
    <StockCostLotsPanel companyId={companyId} item={item} canReadPurchaseSources={canReadPurchaseSources}/>
  </EntityDialog>;
}
