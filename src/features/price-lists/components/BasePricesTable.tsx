import { useMemo, useState } from "react";
import type { ColumnDef, VisibilityState } from "@tanstack/react-table";
import { Pencil, TrendingDown, TrendingUp } from "lucide-react";
import { RowActionButton, RowActions } from "@/components/common/RowActions";
import { MoneyCell, PrimaryCell } from "@/components/common/VisualSystem";
import { OverflowTooltip } from "@/components/common/OverflowTooltip";
import { DataTable } from "@/components/data-table/DataTable";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StockBadge } from "@/features/price-lists/components/StockBadge";
import type { BasePriceRow } from "@/features/price-lists/types";
import { formatTimestampDate } from "@/lib/formatters";
import { formatPercentDelta, parsePriceDraft } from "@/features/price-lists/utils";

type BasePricesTableProps = {
  isLoading?: boolean;
  errorMessage?: string;
  onRetry?: () => void;
  rows: BasePriceRow[];
  isSaving: boolean;
  pageSize: number;
  columnVisibility: VisibilityState;
  /** Map item_id → total stock qty */
  stockByItemId?: Map<string, number>;
  renderUserName: (userId: string | null) => string;
  onSaveDraftValue: (itemId: string, nextBaseCost: number) => Promise<unknown> | void;
};

export function BasePricesTable({
  rows, isLoading, errorMessage, onRetry,
  isSaving,
  pageSize,
  columnVisibility,
  stockByItemId,
  renderUserName,
  onSaveDraftValue,
}: BasePricesTableProps) {
  const showAttributesInline = columnVisibility.attributes === false;
  const [editingRow, setEditingRow] = useState<BasePriceRow | null>(null);
  const [baseCostDraft, setBaseCostDraft] = useState("");

  const openBaseCostDialog = (row: BasePriceRow) => {
    setEditingRow(row);
    setSaveError(false);
    setBaseCostDraft(row.base_cost === 0 ? "" : String(row.base_cost));
  };

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const parsedCost = parsePriceDraft(baseCostDraft);
  const busy = saving || isSaving;
  const saveBaseCost = async () => {
    if (!editingRow || busy || parsedCost === null) return;
    setSaving(true);
    setSaveError(false);
    try {
      await onSaveDraftValue(editingRow.item_id, parsedCost);
      setEditingRow(null);
    } catch {
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  };

  const columns = useMemo<ColumnDef<BasePriceRow, unknown>[]>(() => [
    {
      accessorKey: "sku",
      header: () => "SKU",
      cell: ({ row }) => <OverflowTooltip text={row.original.sku} className="block truncate font-mono text-xs" />,
      meta: {
        className: "w-[130px]",
      },
    },
    {
      accessorKey: "name",
      header: () => "Nombre",
      cell: ({ row }) => (
        <PrimaryCell title={row.original.name} metadata={showAttributesInline ? row.original.attributes : undefined} />
      ),
      meta: {
        className: "w-[340px]",
      },
    },
    {
      id: "stock",
      header: () => "Stock",
      cell: ({ row }) => <StockBadge total={stockByItemId?.get(row.original.item_id)} />,
      meta: {
        className: "w-[110px]",
      },
    },
    {
      accessorKey: "attributes",
      header: () => "Atributos",
      cell: ({ row }) => <OverflowTooltip text={row.original.attributes} className="block truncate text-xs text-muted-foreground" />,
      meta: {
        className: "w-[240px]",
      },
    },
    {
      accessorKey: "brand",
      header: () => "Marca",
      cell: ({ row }) => <OverflowTooltip text={row.original.brand} className="block truncate" />,
      meta: {
        className: "w-[120px]",
      },
    },
    {
      accessorKey: "model",
      header: () => "Modelo",
      cell: ({ row }) => <OverflowTooltip text={row.original.model} className="block truncate" />,
      meta: {
        className: "w-[120px]",
      },
    },
    {
      accessorKey: "category",
      header: () => "Categoría",
      cell: ({ row }) => <OverflowTooltip text={row.original.category} className="block truncate" />,
      meta: {
        className: "w-[140px]",
      },
    },
    {
      accessorKey: "previous_base_cost",
      header: () => <div className="text-right">Costo anterior</div>,
      cell: ({ row }) => (
        row.original.previous_base_cost !== null
          ? <MoneyCell value={row.original.previous_base_cost} className="text-muted-foreground" />
          : <div className="text-right text-muted-foreground">-</div>
      ),
    },
    {
      accessorKey: "base_cost",
      header: () => <div className="text-right">Costo base</div>,
      cell: ({ row }) => (
        <RowActions>
          <MoneyCell value={row.original.base_cost} />
          <RowActionButton
            label="Cambiar costo base"
            tone="edit"
            onClick={() => openBaseCostDialog(row.original)}
            disabled={isSaving}
          >
            <Pencil className="h-4 w-4" />
          </RowActionButton>
        </RowActions>
      ),
      meta: {
        className: "w-[150px]",
      },
    },
    {
      accessorKey: "cost_variation_pct",
      header: () => <div className="text-right">Variación</div>,
      cell: ({ row }) => {
        const pct = row.original.cost_variation_pct;
        const isUp = pct !== null && pct > 0;
        const isDown = pct !== null && pct < 0;
        return (
          <div className={`flex items-center justify-end gap-1 text-sm font-medium ${
            isUp ? "text-rose-600 dark:text-rose-400"
            : isDown ? "text-emerald-600 dark:text-emerald-400"
            : "text-muted-foreground"
          }`}>
            {isUp ? <TrendingUp className="h-3.5 w-3.5" /> : isDown ? <TrendingDown className="h-3.5 w-3.5" /> : null}
            {formatPercentDelta(pct)}
          </div>
        );
      },
      meta: {
        className: "w-[100px]",
      },
    },
    {
      accessorKey: "updated_at",
      header: () => "Última actualización",
      cell: ({ row }) => <span className="whitespace-nowrap text-sm text-muted-foreground">{formatTimestampDate(row.original.updated_at)}</span>,
      meta: {
        className: "w-[150px]",
      },
    },
    {
      accessorKey: "updated_by",
      header: () => "Usuario",
      cell: ({ row }) => <span className="text-sm text-muted-foreground">{renderUserName(row.original.updated_by)}</span>,
    },
  ], [isSaving, renderUserName, showAttributesInline, stockByItemId]);

  return (
    <>
      <DataTable
        isLoading={isLoading} errorMessage={errorMessage} onRetry={onRetry}
          columns={columns}
          data={rows}
          emptyMessage="No hay productos para mostrar."
          className="table-fixed min-w-[1780px]"
          columnVisibility={columnVisibility}
          getRowId={(row) => row.item_id}
          density="compact"
          reserveEmptyRows={pageSize}
      />
      <Dialog open={Boolean(editingRow)} onOpenChange={(open) => { if (!open && !busy) setEditingRow(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Cambiar costo base</DialogTitle>
            <DialogDescription>
              {editingRow ? `${editingRow.sku} · ${editingRow.name}` : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="base-cost-draft">Nuevo costo</Label>
            <Input
              id="base-cost-draft"
              type="number"
              min={0}
              step="any"
              value={baseCostDraft}
              disabled={busy}
              onChange={(event) => { setBaseCostDraft(event.target.value); setSaveError(false); }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void saveBaseCost();
                }
              }}
              autoFocus
            />
          </div>
          {editingRow && <p className="text-sm text-muted-foreground">Costo actual: ${editingRow.base_cost.toLocaleString("es-AR")} · las listas pueden quedar pendientes de recálculo.</p>}
          {parsedCost === 0 && <p className="text-sm text-muted-foreground">Estás registrando costo cero de forma explícita; no habrá margen calculable.</p>}
          {saveError && <p role="alert" className="text-sm text-destructive">No se confirmó el cambio. Conservamos el valor ingresado para que puedas revisarlo.</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setEditingRow(null)}>Cancelar</Button>
            <Button data-ux-control="prices.cost" type="button" onClick={() => void saveBaseCost()} disabled={busy || parsedCost === null}>{busy ? "Guardando…" : "Guardar"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
