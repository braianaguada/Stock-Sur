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
import { summarizeStockCostLots, type StockCostLot } from "../cost-lots";
import { useStockCostLots } from "../hooks/useStockCostLots";
import type { StockRow } from "../types";

const kindLabel: Record<StockCostLot["kind"], string> = {
  PURCHASE: "Compra", UNVALUED: "Ingreso sin costo", OPENING: "Saldo anterior", SHORTAGE: "Saldo a compensar",
};
const dateLabel = (value: string) => new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeZone: "America/Argentina/Buenos_Aires" }).format(new Date(value));

export function StockCostLotsDialog({ companyId, item, onClose }: {
  companyId: string; item: StockRow; onClose: () => void;
}) {
  const query = useStockCostLots(companyId, item.item_id);
  const data = query.data ?? [];
  const [page, setPage] = useState(1);
  const [showExhausted, setShowExhausted] = useState(false);
  const [pageSize, setPageSize] = useState(10);
  const visibleLots = data.filter(lot => showExhausted || lot.remaining_quantity !== 0);
  const pagination = usePaginationSlice({ items: visibleLots, page, pageSize });
  const totals = summarizeStockCostLots(data);
  const balanceDiffers = Math.abs(totals.remainingQuantity - item.total) > 1e-8 * Math.max(1, Math.abs(item.total));
  const quantity = (value: number) => `${formatStockBalance(value)} ${item.item_unit}`.trim();
  const columns = useMemo<ColumnDef<StockCostLot, unknown>[]>(() => [
    { id: "origin", header: "Origen", cell: ({ row: { original: lot } }) => <div className="space-y-1"><PrimaryCell title={lot.supplier || kindLabel[lot.kind]} metadata={dateLabel(lot.acquired_at)} />{lot.supplier ? <CategoryBadge>{kindLabel[lot.kind]}</CategoryBadge> : null}</div> },
    { id: "cost", header: "Costo unitario (ARS)", meta: { className: "text-right", cellClassName: "text-right" }, cell: ({ row }) => row.original.unit_cost_ars === null
      ? <span className="text-xs text-muted-foreground">Sin costo registrado</span> : <MoneyCell value={row.original.unit_cost_ars} /> },
    { id: "received", header: "Cantidad de origen", meta: { className: "text-right", cellClassName: "text-right" }, cell: ({ row }) =>
      <span className="whitespace-nowrap tabular-nums">{formatStockBalance(row.original.received_quantity)} {item.item_unit}</span> },
    { id: "remaining", header: "Saldo del lote", meta: { className: "text-right", cellClassName: "text-right" }, cell: ({ row }) =>
      <span className={`whitespace-nowrap font-medium tabular-nums ${row.original.remaining_quantity < 0 ? "text-destructive" : ""}`}>{formatStockBalance(row.original.remaining_quantity)} {item.item_unit}</span> },
    { id: "value", header: "Valor disponible (ARS)", meta: { className: "text-right", cellClassName: "text-right" }, cell: ({ row }) =>
      row.original.remaining_quantity <= 0 || row.original.unit_cost_ars === null || row.original.remaining_value_ars === null
        ? <span className="text-xs text-muted-foreground">{row.original.remaining_quantity > 0 ? "Sin costo registrado" : "No aplica"}</span>
        : <MoneyCell value={row.original.remaining_value_ars} /> },
  ], [item.item_unit]);

  return <EntityDialog open onOpenChange={open => { if (!open) onClose(); }} title="Lotes y costos de compra"
    description={`${item.item_name} · SKU ${item.item_sku}`} contentClassName="sm:max-w-5xl" mobileFullScreen focusHeading
    footer={<Button type="button" variant="outline" onClick={onClose}>Volver a existencias</Button>}>
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">Las salidas consumen primero las existencias más antiguas (FIFO). Los costos de compra se conservan por lote, independientemente del costo base y del precio de venta.</p>
      {query.error ? <DataState variant="error" title="No se pudieron consultar los lotes" description="No se verificó la existencia valuada. Revisá tu acceso o reintentá." actionLabel="Reintentar" onAction={() => void query.refetch()} />
      : query.isLoading ? <DataState variant="loading" title="Consultando lotes y costos" />
      : data.length === 0 ? <DataState variant="empty" title="Sin lotes registrados" description="Todavía no hay lotes de costo asociados a este producto. No se estiman costos a partir del precio base." />
      : <>
        <MetricGrid columns={3}>
          <MetricCard label="Valor con costo registrado" value={totals.knownQuantity > 0 ? totals.knownValue : totals.unvaluedQuantity > 0 ? "Sin costo confirmado" : "Sin saldo positivo"} helper={totals.knownQuantity > 0 ? quantity(totals.knownQuantity) + " valorizadas" : totals.unvaluedQuantity > 0 ? "No equivale a costo cero" : "No hay existencia disponible para valorar"} />
          <MetricCard label="Existencia sin costo" value={quantity(totals.unvaluedQuantity)} format="plain" helper="Saldo sin costo documentado" />
          <MetricCard label="Saldo a compensar" value={quantity(totals.shortageQuantity)} format="plain" tone={totals.shortageQuantity > 0 ? "danger" : "muted"} helper="No tiene valor de inventario" />
        </MetricGrid>
        <p className="text-xs text-muted-foreground">Importes en ARS sin IVA, sólo de saldo positivo con costo registrado. No constituyen una valuación contable total.</p>
        {balanceDiffers ? <div role="alert" className="rounded-md border border-warning/30 bg-warning/10 p-3 text-sm">Saldo de lotes consultado: {quantity(totals.remainingQuantity)}. Existencia de Stock: {quantity(item.total)}. Las consultas pueden corresponder a momentos distintos; actualizá ambas antes de conciliar.</div> : null}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-semibold">Lotes de ingreso</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" aria-pressed={showExhausted} onClick={() => { setShowExhausted(!showExhausted); setPage(1); }}>{showExhausted ? "Ocultar agotados" : "Mostrar agotados"}</Button>
            <Button type="button" variant="outline" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>{query.isFetching ? "Actualizando…" : "Actualizar"}</Button>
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
    </div>
  </EntityDialog>;
}
