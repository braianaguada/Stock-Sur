import { knownBaseCost } from "@/features/price-lists/margin";
import { itemCommercialAttributesText } from "@/lib/item-display";
import { useCallback, useMemo, useState } from "react";
import type { ColumnDef, VisibilityState } from "@tanstack/react-table";
import { Pencil, TrendingDown, TrendingUp } from "lucide-react";
import { RowActionButton, RowActions } from "@/components/common/RowActions";
import { MoneyCell, PrimaryCell } from "@/components/common/VisualSystem";
import { OverflowTooltip } from "@/components/common/OverflowTooltip";
import { DataTable } from "@/components/data-table/DataTable";
import { Button } from "@/components/ui/button";
import { EntityDialog } from "@/components/common/EntityDialog";
import { UnsavedChangesDialog } from "@/components/common/UnsavedChangesDialog";
import { useDialogDiscardGuard } from "@/hooks/use-dialog-discard-guard";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StockBadge } from "@/features/price-lists/components/StockBadge";
import type { BasePriceRow } from "@/features/price-lists/types";
import { formatTimestampDate } from "@/lib/formatters";
import { formatPercentDelta, parsePriceDraft } from "@/features/price-lists/utils";

type BasePricesTableProps = {
  isLoading?: boolean;
  hasFilters?: boolean;
  canEdit?: boolean;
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
  rows, isLoading, errorMessage, onRetry, hasFilters, canEdit = true,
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
  const [editing, setEditing] = useState(false);

  const openBaseCostDialog = useCallback((row: BasePriceRow, edit = true) => {
    setEditing(edit && canEdit);
    setEditingRow(row);
    setSaveError(false);
    const confirmed = knownBaseCost(row.base_cost,row.cost_known);
    setBaseCostDraft(confirmed === null ? "" : String(confirmed));
  }, [canEdit]);

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const parsedCost = parsePriceDraft(baseCostDraft);
  const busy = saving || isSaving;
  const guard = useDialogDiscardGuard({ open: Boolean(editingRow), snapshot: baseCostDraft, busy, onClose: () => setEditingRow(null) });
  const saveBaseCost = async () => {
    if (!canEdit || !editing || !editingRow || busy || parsedCost === null) return;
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
      accessorKey: "name",
      header: () => "Producto",
      cell: ({ row }) => (
        <PrimaryCell title={<button type="button" onClick={() => openBaseCostDialog(row.original, false)} className="w-full break-words text-left font-semibold hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">{row.original.name}</button>} metadata={[showAttributesInline ? itemCommercialAttributesText(row.original) : null, columnVisibility.brand === false ? row.original.brand : null, columnVisibility.model === false ? row.original.model : null, columnVisibility.category === false ? row.original.category : null].filter(Boolean).join(" · ")} />
      ),
      meta: {
        className: "min-w-[13rem]",
      },
    },
    {
      accessorKey: "sku",
      header: () => "SKU",
      cell: ({ row }) => <OverflowTooltip text={row.original.sku} className="block break-words text-xs text-muted-foreground md:whitespace-nowrap" />,
      meta: {
        className: "min-w-[6rem]",
      },
    },
    {
      id: "stock",
      header: () => "Stock",
      cell: ({ row }) => <StockBadge total={stockByItemId?.get(row.original.item_id)} unit={row.original.unit} />,
      meta: {
        className: "min-w-[9.5rem]",
      },
    },
    {
      accessorKey: "attributes",
      header: () => "Atributos",
      cell: ({ row }) => <OverflowTooltip text={itemCommercialAttributesText(row.original)} className="block break-words text-xs text-muted-foreground md:whitespace-nowrap" />,
      meta: {
        className: "min-w-[8rem]",
      },
    },
    {
      accessorKey: "brand",
      header: () => "Marca",
      cell: ({ row }) => <OverflowTooltip text={row.original.brand} className="block break-words" />,
      meta: {
        className: "min-w-[6rem]",
      },
    },
    {
      accessorKey: "model",
      header: () => "Modelo",
      cell: ({ row }) => <OverflowTooltip text={row.original.model} className="block break-words" />,
      meta: {
        className: "min-w-[6rem]",
      },
    },
    {
      accessorKey: "category",
      header: () => "Categoría",
      cell: ({ row }) => <OverflowTooltip text={row.original.category} className="block break-words" />,
      meta: {
        className: "min-w-[6rem]",
      },
    },
    {
      accessorKey: "previous_base_cost",
      header: () => <div className="text-right">Costo anterior</div>,
      cell: ({ row }) => (
        row.original.previous_base_cost !== null
          ? <MoneyCell value={row.original.previous_base_cost} className="text-muted-foreground" />
          : <div className="text-right text-muted-foreground">—</div>
      ),
    },
    {
      accessorKey: "base_cost",
      header: () => <div className="text-right">Costo base</div>,
      cell: ({ row }) => (
        <RowActions>
          {knownBaseCost(row.original.base_cost,row.original.cost_known) === null ? <span className="text-xs text-muted-foreground">Sin costo confirmado</span> : <MoneyCell value={row.original.base_cost} />}
          {canEdit && <RowActionButton
            label="Cambiar costo base"
            tone="edit"
            onClick={() => openBaseCostDialog(row.original)}
            disabled={isSaving}
          >
            <Pencil className="h-4 w-4" />
          </RowActionButton>}
        </RowActions>
      ),
      meta: {
        className: "whitespace-nowrap",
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
          <div className={`flex items-center justify-end gap-1 whitespace-nowrap text-sm font-medium tabular-nums ${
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
        className: "whitespace-nowrap",
      },
    },
    {
      accessorKey: "updated_at",
      header: () => "Última actualización",
      cell: ({ row }) => <span className="whitespace-nowrap text-sm text-muted-foreground">{formatTimestampDate(row.original.updated_at)}</span>,
      meta: {
        className: "whitespace-nowrap",
      },
    },
    {
      accessorKey: "updated_by",
      header: () => "Usuario",
      cell: ({ row }) => <span className="text-sm text-muted-foreground">{renderUserName(row.original.updated_by)}</span>,
    },
  ], [isSaving, canEdit, openBaseCostDialog, renderUserName, showAttributesInline, stockByItemId, columnVisibility]);

  return (
    <>
      <DataTable tableId="base-price-list" pattern="ledger" mobile={{primary:"name",labels:{sku:"SKU",stock:"Stock",attributes:"Atributos",brand:"Marca",model:"Modelo",category:"Categoría",previous_base_cost:"Costo anterior",base_cost:"Costo base",cost_variation_pct:"Variación",updated_by:"Usuario",updated_at:"Última actualización"},wide:["stock","attributes","base_cost"]}}
        isLoading={isLoading} errorMessage={errorMessage} onRetry={onRetry}
          columns={columns}
          data={rows}
          emptyMessage={hasFilters ? "No hay productos que coincidan con los filtros." : "No hay productos para mostrar."}
          columnVisibility={columnVisibility}
          getRowId={(row) => row.item_id}
          reserveEmptyRows={pageSize}
      />
      <EntityDialog open={Boolean(editingRow)} onOpenChange={open => { if (!open) guard.requestClose(); }} title={editing ? "Cambiar costo base" : "Detalle del costo"} description={editingRow ? `${editingRow.sku ?? "Sin SKU"} · ${editingRow.name}` : undefined} busy={busy} focusHeading contentClassName="sm:max-w-lg" footer={<><Button type="button" variant="outline" disabled={busy} onClick={guard.requestClose}>{editing ? "Cancelar" : "Cerrar"}</Button>{editing ? <Button data-ux-control="prices.cost" type="button" onClick={() => void saveBaseCost()} disabled={busy || parsedCost === null || !canEdit}>{busy ? "Guardando…" : "Guardar"}</Button> : canEdit ? <Button type="button" onClick={() => setEditing(true)}><Pencil className="mr-2 h-4 w-4" /> Cambiar costo base</Button> : null}</>}>
        {editingRow && <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 rounded-md border bg-muted/20 p-3"><div><p className="text-xs text-muted-foreground">Costo actual</p>{knownBaseCost(editingRow.base_cost,editingRow.cost_known)===null?<p className="text-sm">Sin costo confirmado</p>:<MoneyCell className="text-left text-base" value={editingRow.base_cost}/>}</div><div><p className="text-xs text-muted-foreground">Costo anterior</p>{editingRow.previous_base_cost == null ? <p className="text-sm">Sin datos</p> : <MoneyCell className="text-left" value={editingRow.previous_base_cost}/>}</div><div><p className="text-xs text-muted-foreground">Variación</p><p className="text-sm tabular-nums">{formatPercentDelta(editingRow.cost_variation_pct)}</p></div><div><p className="text-xs text-muted-foreground">Existencia</p><StockBadge total={stockByItemId?.get(editingRow.item_id)} unit={editingRow.unit}/></div></div>
          {editing ? <>
            <div className="space-y-2"><Label htmlFor="base-cost-draft">Nuevo costo</Label><Input id="base-cost-draft" type="number" min={0} step="any" value={baseCostDraft} disabled={busy} onChange={event => { setBaseCostDraft(event.target.value); setSaveError(false); }} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); void saveBaseCost(); } }} /></div>
            {parsedCost !== null && <div className="rounded-md border p-3"><p className="text-xs text-muted-foreground">Diferencia respecto del costo actual</p>{knownBaseCost(editingRow.base_cost,editingRow.cost_known)===null?<p className="text-sm">Sin referencia anterior confirmada</p>:<MoneyCell value={parsedCost - editingRow.base_cost} className="text-left" />}<p className="mt-1 text-xs text-muted-foreground">Las listas por fórmula se actualizan automáticamente al guardar. Los precios personalizados se conservan.</p></div>}
            {parsedCost === 0 && <p className="text-sm text-muted-foreground">Estás registrando costo cero de forma explícita; no habrá margen calculable.</p>}
            {saveError && <p role="alert" className="text-sm text-destructive">No se confirmó el cambio. Conservamos el valor ingresado para que puedas revisarlo.</p>}
          </> : <dl className="grid grid-cols-2 gap-3 rounded-md border p-3">{[["Marca",editingRow.brand],["Modelo",editingRow.model],["Categoría",editingRow.category],["Unidad",editingRow.unit],["Última actualización",formatTimestampDate(editingRow.updated_at)],["Usuario",renderUserName(editingRow.updated_by)]].filter(([label,value]) => ["Última actualización","Usuario","Unidad"].includes(label ?? "") || Boolean(value)).map(([label,value]) => <div key={label} className="min-w-0"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="break-words text-sm">{value || "—"}</dd></div>)}{itemCommercialAttributesText(editingRow) && <div className="col-span-2"><dt className="text-xs text-muted-foreground">Atributos</dt><dd className="break-words text-sm">{itemCommercialAttributesText(editingRow)}</dd></div>}</dl>}
        </div>}
      </EntityDialog>
      <UnsavedChangesDialog open={guard.confirmOpen} onOpenChange={guard.setConfirmOpen} onDiscard={guard.discard}/>
    </>
  );
}
