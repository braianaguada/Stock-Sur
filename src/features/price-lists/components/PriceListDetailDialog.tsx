import { itemCommercialAttributesText } from "@/lib/item-display";
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from "@/components/ui/table";
import { TableEmptyState } from "@/components/common/TableEmptyState";
import { parsePriceDraft } from "@/features/price-lists/utils";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { VisibilityState } from "@tanstack/react-table";
import { EntityDialog } from "@/components/common/EntityDialog";
import { UnsavedChangesDialog } from "@/components/common/UnsavedChangesDialog";
import { useNavigationRisk } from "@/hooks/use-navigation-risk";
import { useDialogDiscardGuard } from "@/hooks/use-dialog-discard-guard";
import { CategoryBadge, MoneyCell, StatusBadge } from "@/components/common/VisualSystem";
import { DataTablePagination } from "@/components/data-table/DataTablePagination";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ClearableSearchInput } from "@/components/common/ClearableSearchInput";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FilterToolbar, PageTabs } from "@/components/ui/page";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { AlertTriangle, ChevronDown, CircleDollarSign, Trash2 } from "lucide-react";
import { PriceListProductsTable } from "@/features/price-lists/components/PriceListProductsTable";
import { PRICE_LIST_STATUS_LABEL, PRICE_LIST_STATUS_TONE } from "@/features/price-lists/constants";
import type { PriceListFormState, PriceListHistoryRow, PriceListProductRow, PriceListSummary } from "@/features/price-lists/types";
import { formatDateTime } from "@/features/price-lists/utils";
import type { PriceRoundingConfig } from "@/features/pricing/rounding";
import { calculateGrossMargin, knownBaseCost, markupToGrossMargin, summarizePriceListMargins } from "@/features/price-lists/margin";
import { getOperationalPrice } from "@/features/pricing/operational-price";

type PriceListDetailDialogProps = {
  serverMarginSummary?: ReturnType<typeof summarizePriceListMargins> | null;
  isLoading?: boolean;
  metricsUnavailable?: boolean;
  errorMessage?: string;
  onRetry?: () => void;
  open: boolean;
  canEdit?: boolean;
  selectedList: PriceListSummary | null;
  selectedListHistory: PriceListHistoryRow[];
  pagedProducts: PriceListProductRow[];
  allProducts: PriceListProductRow[];
  detailSearch: string;
  detailTab: string;
  detailPage: number;
  detailTotalItems: number;
  detailTotalPages: number;
  productColumnsOpen: boolean;
  productColumnVisibility: VisibilityState;
  configDraft: PriceListFormState | null;
  isSavingConfig: boolean;
  isDeleting: boolean;
  stockByItemId?: Map<string, number>;
  priceRoundingConfig?: PriceRoundingConfig | null;
  renderUserName: (userId: string | null) => string;
  renderPricingSummary: (values: { flete_pct: number | null; utilidad_pct: number | null; impuesto_pct: number | null }) => JSX.Element;
  onOpenChange: (open: boolean) => void;
  onDetailTabChange: (value: string) => void;
  onDetailSearchChange: (value: string) => void;
  onDetailPageChange: (page: number) => void;
  onProductColumnsOpenChange: (open: boolean) => void;
  onProductColumnVisibilityChange: (columnId: string, checked: boolean) => void;
  onResetProductColumns: () => void;
  onConfigDraftChange: (updater: (prev: PriceListFormState | null) => PriceListFormState | null) => void;
  onSaveConfig: () => void;
  onUpdateProductOverride: (itemId: string, values: { enabled: boolean; price: number | null }) => Promise<unknown> | void;
  isSavingProductOverride: boolean;
  onDelete: () => void;
};

const PRODUCT_COLUMN_OPTIONS: Array<{ id: string; label: string }> = [
  { id: "sku", label: "SKU" },
  { id: "name", label: "Nombre" },
  { id: "stock", label: "Stock" },
  { id: "attributes", label: "Atributos" },
  { id: "calculated_price", label: "Precio operativo" },
  { id: "price_source", label: "Tipo de precio" },
  { id: "estimated_margin", label: "Margen bruto" },
  { id: "needs_recalculation", label: "Estado" },
  { id: "actions", label: "Acciones" },
];

export function PriceListDetailDialog({
  open, canEdit = true,
  selectedList,
  selectedListHistory,
  pagedProducts,
  allProducts, serverMarginSummary, isLoading, metricsUnavailable, errorMessage, onRetry,
  detailSearch,
  detailTab,
  detailPage,
  detailTotalItems,
  detailTotalPages,
  productColumnsOpen,
  productColumnVisibility,
  configDraft,
  isSavingConfig,
  isDeleting,
  renderUserName,
  renderPricingSummary,
  stockByItemId,
  priceRoundingConfig,
  onOpenChange,
  onDetailTabChange,
  onDetailSearchChange,
  onDetailPageChange,
  onProductColumnsOpenChange,
  onProductColumnVisibilityChange,
  onResetProductColumns,
  onConfigDraftChange,
  onSaveConfig,
  onUpdateProductOverride,
  isSavingProductOverride,
  onDelete,
}: PriceListDetailDialogProps) {
  const configTabRef = useRef<HTMLDivElement | null>(null);
  const historyTabRef = useRef<HTMLDivElement | null>(null);
  const [overrideRow, setOverrideRow] = useState<PriceListProductRow | null>(null);
  const [overrideEnabled, setOverrideEnabled] = useState(false);
  const [overridePrice, setOverridePrice] = useState("");
  const [overrideEditing, setOverrideEditing] = useState(false);
  const targetMarginPct = markupToGrossMargin(selectedList?.utilidad_pct);
  const marginSummary = useMemo(() => serverMarginSummary !== undefined ? serverMarginSummary : selectedList
    ? summarizePriceListMargins({
        rows: allProducts,
        freightPct: selectedList.flete_pct,
        taxPct: selectedList.impuesto_pct,
        targetMarginPct,
        resolveOperationalPrice: (row) => getOperationalPrice({
          calculatedPrice: row.calculated_price,
          manualOverridePrice: row.final_price_override,
          manualPriceEnabled: row.manual_price_enabled,
          config: priceRoundingConfig,
        }).price,
      })
    : null, [allProducts, priceRoundingConfig, selectedList, targetMarginPct, serverMarginSummary]);

  const scrollActiveTabToTop = useCallback(() => {
    if (detailTab === "config") {
      configTabRef.current?.scrollTo({ top: 0, behavior: "auto" });
    }

    if (detailTab === "history") {
      historyTabRef.current?.scrollTo({ top: 0, behavior: "auto" });
    }
  }, [detailTab]);

  useEffect(() => {
    if (!open) return;

    const frame = requestAnimationFrame(() => {
      scrollActiveTabToTop();
    });

    return () => cancelAnimationFrame(frame);
  }, [open, selectedList?.id, scrollActiveTabToTop]);

  const openOverrideDialog = (row: PriceListProductRow, edit = true) => {
    setOverrideEditing(edit && canEdit);
    setOverrideRow(row);
    setOverrideError(false);
    setOverrideEnabled(row.manual_price_enabled);
    setOverridePrice(row.final_price_override !== null ? String(row.final_price_override) : "");
  };

  const [overrideSaving, setOverrideSaving] = useState(false);
  const [overrideError, setOverrideError] = useState(false);
  const parsedOverride = parsePriceDraft(overridePrice);
  const overrideBusy = overrideSaving || isSavingProductOverride;
  const overrideGuard = useDialogDiscardGuard({ open: Boolean(overrideRow), snapshot: JSON.stringify({ enabled: overrideEnabled, price: overridePrice }), busy: overrideBusy, onClose: () => setOverrideRow(null) });
  const configBusy = isSavingConfig || isDeleting;
  const [configConfirm, setConfigConfirm] = useState(false);
  // Closing after a successful save must not ask to discard the saved snapshot.
  const configChanged = Boolean(configDraft && selectedList && (configDraft.name !== selectedList.name || configDraft.description !== (selectedList.description ?? "") || Number(configDraft.flete_pct) !== selectedList.flete_pct || Number(configDraft.utilidad_pct) !== selectedList.utilidad_pct || Number(configDraft.impuesto_pct) !== selectedList.impuesto_pct));
  useNavigationRisk({ dirty: open && canEdit && configChanged, busy: open && configBusy, protectReload: true });
  const selectedPrice = overrideRow ? getOperationalPrice({ calculatedPrice: overrideRow.calculated_price, manualOverridePrice: overrideRow.final_price_override, manualPriceEnabled: overrideRow.manual_price_enabled, config: priceRoundingConfig }) : null;
  const margin = overrideRow && selectedPrice && (!overrideRow.needs_recalculation || selectedPrice.isProductOverride) && selectedList ? calculateGrossMargin({ baseCost: overrideRow.base_cost, baseCostKnown: overrideRow.cost_known, grossPrice: selectedPrice.price, freightPct: selectedList.flete_pct, taxPct: selectedList.impuesto_pct }) : null;
  const saveOverride = async () => {
    if (!canEdit || !overrideEditing || !overrideRow || overrideBusy || (overrideEnabled && parsedOverride === null)) return;
    setOverrideSaving(true);
    setOverrideError(false);
    try {
      await onUpdateProductOverride(overrideRow.item_id, {
        enabled: overrideEnabled,
        price: overrideEnabled ? parsedOverride : null,
      });
      setOverrideRow(null);
    } catch {
      setOverrideError(true);
    } finally {
      setOverrideSaving(false);
    }
  };

  const requestCloseList = () => {
    if (configBusy || overrideBusy || overrideRow || configConfirm) return;
    if (canEdit && configChanged) setConfigConfirm(true);
    else onOpenChange(false);
  };
  return (
    <>
    <Dialog open={open} onOpenChange={next => { if (next) onOpenChange(true); else requestCloseList(); }}>
      <DialogContent className="flex h-[92vh] max-h-[92vh] max-w-6xl flex-col overflow-hidden" onEscapeKeyDown={event => { event.preventDefault(); requestCloseList(); }} onKeyDownCapture={event => { if (event.key === "Escape" && event.currentTarget.contains(event.target as Node)) { event.preventDefault(); event.stopPropagation(); requestCloseList(); } }}>
        <DialogHeader className="shrink-0">
          <DialogTitle>{selectedList?.name ?? "Detalle de lista"}</DialogTitle>
          <DialogDescription>Productos, configuración e historial de la lista seleccionada.</DialogDescription>
        </DialogHeader>
        {selectedList ? (
          <Tabs
            key={`${selectedList.id}-${open ? "open" : "closed"}`}
            value={detailTab}
            onValueChange={onDetailTabChange}
            className="flex min-h-0 flex-1 flex-col overflow-hidden"
          >
            <PageTabs
              tabs={[
                { label: "Productos", value: "products" },
                { label: "Configuración", value: "config" },
                { label: "Historial", value: "history" },
              ]}
              value={detailTab}
              onValueChange={onDetailTabChange}
            />

            <TabsContent value="products" className="mt-2 flex min-h-0 flex-1 flex-col overflow-y-auto md:overflow-hidden">
              <div className="shrink-0 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/60 bg-[hsl(var(--panel))]/42 px-3 py-2 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {renderPricingSummary(selectedList)}
                    <StatusBadge tone={metricsUnavailable ? "muted" : PRICE_LIST_STATUS_TONE[selectedList.status]}>
                      {metricsUnavailable ? "Sin verificar" : PRICE_LIST_STATUS_LABEL[selectedList.status]}
                    </StatusBadge>
                  </div>
                  <div className="text-muted-foreground">
                    Última actualización automática: {formatDateTime(selectedList.last_recalculated_at)} - {renderUserName(selectedList.last_recalculated_by)}
                  </div>
                </div>
                {marginSummary ? (
                  <Collapsible className="rounded-xl border border-border/60 bg-card/70 px-3 py-2">
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
                      <span className="flex items-center gap-2 font-semibold"><CircleDollarSign className="h-4 w-4 text-primary" /> Salud de márgenes</span>
                      <span>Promedio <strong>{marginSummary.averageMarginPct === null ? "-" : `${marginSummary.averageMarginPct.toLocaleString("es-AR", { maximumFractionDigits: 1 })}%`}</strong> ({marginSummary.evaluableCount} evaluados)</span>
                      <span className={marginSummary.belowTargetCount > 0 ? "flex items-center gap-1 text-amber-700 dark:text-amber-300" : ""}>
                        {marginSummary.belowTargetCount > 0 ? <AlertTriangle className="h-3.5 w-3.5" /> : null}<strong>{marginSummary.belowTargetCount}</strong> bajo objetivo · {marginSummary.missingCostCount} sin datos evaluables
                      </span>
                      <CollapsibleTrigger asChild><Button type="button" variant="ghost" size="sm" className="ml-auto h-7">Detalle <ChevronDown className="ml-1 h-3.5 w-3.5" /></Button></CollapsibleTrigger>
                    </div>
                    <CollapsibleContent className="pt-2 text-xs text-muted-foreground">
                      El recargo de {selectedList.utilidad_pct.toLocaleString("es-AR")}% equivale a un margen bruto objetivo de {targetMarginPct.toLocaleString("es-AR", { maximumFractionDigits: 1 })}% sobre la venta neta. Se descuenta IVA y se suma flete al costo.{marginSummary.negativeMarginCount > 0 ? ` ${marginSummary.negativeMarginCount} productos tienen margen negativo.` : ""}
                    </CollapsibleContent>
                  </Collapsible>
                ) : null}
                <Collapsible open={productColumnsOpen} onOpenChange={onProductColumnsOpenChange}>
                  <FilterToolbar className="grid grid-cols-[minmax(0,1fr)_auto]">
                    <div className="min-w-0 space-y-1">
                      <Label htmlFor="price-detail-search">Buscar</Label>
                      <ClearableSearchInput id="price-detail-search" placeholder="Nombre o SKU" value={detailSearch} onValueChange={onDetailSearchChange} />
                    </div>
                    <CollapsibleTrigger asChild><Button className="self-end" variant="outline" type="button">Columnas</Button></CollapsibleTrigger>
                  </FilterToolbar>
                  <CollapsibleContent>
                    <Card className="mt-3">
                      <CardContent className="space-y-3 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <h3 className="text-sm font-semibold">Columnas visibles</h3>
                            <p className="text-sm text-muted-foreground">La preferencia se guarda por usuario.</p>
                          </div>
                          <Button type="button" variant="ghost" size="sm" onClick={onResetProductColumns}>
                            Restaurar
                          </Button>
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                          {PRODUCT_COLUMN_OPTIONS.map((column) => (
                            <label key={column.id} className="flex items-center gap-2 text-sm">
                              <Checkbox
                                checked={productColumnVisibility[column.id] !== false}
                                onCheckedChange={(checked) => onProductColumnVisibilityChange(column.id, checked === true)}
                              />
                              <span>{column.label}</span>
                            </label>
                          ))}
                        </div>
                      </CardContent>
                    </Card>
                  </CollapsibleContent>
                </Collapsible>
              </div>
              <div className="mt-2 flex min-h-0 shrink-0 flex-col rounded-lg border-0 md:flex-1 md:shrink md:overflow-hidden md:border">
                <div className="min-h-0 flex-1 md:overflow-auto">
                  <PriceListProductsTable
                    isLoading={isLoading} errorMessage={errorMessage} onRetry={onRetry}
                    rows={pagedProducts}
                    columnVisibility={productColumnVisibility}
                    stockByItemId={stockByItemId}
                    priceRoundingConfig={priceRoundingConfig}
                    freightPct={selectedList.flete_pct}
                    taxPct={selectedList.impuesto_pct}
                    canEdit={canEdit}
                    onViewProduct={row => openOverrideDialog(row, false)}
                    onEditProductOverride={openOverrideDialog}
                  />
                </div>
                <div className="shrink-0">
                  <DataTablePagination
                    page={detailPage}
                    totalPages={detailTotalPages}
                    totalItems={detailTotalItems}
                    rangeStart={detailTotalItems === 0 ? 0 : (detailPage - 1) * 10 + 1}
                    rangeEnd={Math.min(detailPage * 10, detailTotalItems)}
                    onPageChange={onDetailPageChange}
                    itemLabel="productos"
                  />
                </div>
              </div>
            </TabsContent>

            <TabsContent ref={configTabRef} value="config" className="mt-4 min-h-0 flex-1 overflow-auto">
              {configDraft ? (
                <div className="mx-auto w-full max-w-4xl space-y-4 px-1 pb-6 pt-1">
                  <div className="space-y-2">
                    <Label htmlFor="detail-config-name">Nombre</Label>
                    <Input id="detail-config-name" disabled={!canEdit || configBusy} value={configDraft.name} onChange={(event) => onConfigDraftChange((prev) => (prev ? { ...prev, name: event.target.value } : prev))} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="detail-config-description">Descripción</Label>
                    <Textarea id="detail-config-description" disabled={!canEdit || configBusy} value={configDraft.description} onChange={(event) => onConfigDraftChange((prev) => (prev ? { ...prev, description: event.target.value } : prev))} />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="space-y-2">
                      <Label htmlFor="detail-config-freight">Flete %</Label>
                      <Input id="detail-config-freight" disabled={!canEdit || configBusy} type="number" min={0} step="any" value={configDraft.flete_pct} onChange={(event) => onConfigDraftChange((prev) => (prev ? { ...prev, flete_pct: event.target.value } : prev))} />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="detail-config-margin">Recargo sobre costo %</Label>
                      <Input id="detail-config-margin" disabled={!canEdit || configBusy} type="number" min={0} step="any" value={configDraft.utilidad_pct} onChange={(event) => onConfigDraftChange((prev) => (prev ? { ...prev, utilidad_pct: event.target.value } : prev))} />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="detail-config-iva">IVA %</Label>
                      <Input id="detail-config-iva" disabled={!canEdit || configBusy} type="number" min={0} step="any" value={configDraft.impuesto_pct} onChange={(event) => onConfigDraftChange((prev) => (prev ? { ...prev, impuesto_pct: event.target.value } : prev))} />
                    </div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="rounded-md border p-3">
                      <p className="text-xs uppercase tracking-wide text-muted-foreground">Última actualización</p>
                      <p className="mt-1 text-sm">{formatDateTime(selectedList.updated_at)}</p>
                      <p className="text-sm text-muted-foreground">{renderUserName(selectedList.updated_by)}</p>
                    </div>
                    <div className="rounded-md border p-3">
                      <p className="text-xs uppercase tracking-wide text-muted-foreground">Última actualización automática</p>
                      <p className="mt-1 text-sm">{formatDateTime(selectedList.last_recalculated_at)}</p>
                      <p className="text-sm text-muted-foreground">{renderUserName(selectedList.last_recalculated_by)}</p>
                    </div>
                  </div>
                  <div className="rounded-md border bg-muted/20 p-3 space-y-1 text-sm">
                    <p className="font-semibold">Cálculo automático</p>
                    <p className="text-muted-foreground">Los cambios en costo o porcentajes actualizan los precios por fórmula. Los importes personalizados se mantienen. No hace falta recalcular manualmente. Un precio por fórmula positivo nunca se redondea a cero.</p>
                    <p>{metricsUnavailable ? "No se pudo verificar la cantidad de pendientes todavía." : selectedList.pending_items_count === 0 ? "Todos los productos están verificados." : `${selectedList.pending_items_count} ${selectedList.pending_items_count === 1 ? "producto sin verificar" : "productos sin verificar"}. Volvé a consultar si persiste.`}</p>
                  </div>
                  {canEdit && <div className="flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button onClick={onSaveConfig} disabled={configBusy || !configChanged}>
                        Guardar configuración
                      </Button>

                    </div>
                    <Button
                      variant="outline"
                      className="border-rose-200 text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                      onClick={onDelete}
                      disabled={isDeleting}
                    >
                      <Trash2 className="mr-2 h-4 w-4" /> Eliminar lista
                    </Button>
                  </div>}
                </div>
              ) : null}
            </TabsContent>

            <TabsContent ref={historyTabRef} value="history" className="mt-4 min-h-0 flex-1 overflow-auto">
              <div className="rounded-md border min-w-0">
                <Table tableId="price-list-history" pattern="ledger" data-density="compact">
                  <TableHeader><TableRow><TableHead>Evento</TableHead><TableHead className="text-right">Productos afectados</TableHead><TableHead>Fecha y usuario</TableHead></TableRow></TableHeader>
                  <TableBody>{selectedListHistory.length === 0 ? <TableEmptyState colSpan={3} title="Todavía no hay historial para esta lista"/> : selectedListHistory.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell className="font-semibold">{row.event_type === "LIST_CREATED" ? "Lista creada" : row.event_type === "RECALCULATED" ? "Lista recalculada" : "Configuración actualizada"}</TableCell>
                      <TableCell className="text-right tabular-nums">{row.affected_items_count}</TableCell>
                      <TableCell><p>{formatDateTime(row.created_at)}</p><p className="text-xs text-muted-foreground">{renderUserName(row.created_by)}</p></TableCell>
                    </TableRow>
                  ))}</TableBody>
                </Table>
              </div>
            </TabsContent>
          </Tabs>
        ) : null}
      </DialogContent>
    </Dialog>
      <EntityDialog open={Boolean(overrideRow)} onOpenChange={next => { if (!next) overrideGuard.requestClose(); }} title={overrideEditing ? "Precio personalizado" : "Detalle de precio"} description={overrideRow ? `${overrideRow.name} · ${overrideRow.sku ?? "Sin SKU"} · ${selectedList?.name ?? ""}` : undefined} busy={overrideBusy} focusHeading contentClassName="sm:max-w-lg"
        footer={<><Button type="button" variant="outline" disabled={overrideBusy} onClick={overrideGuard.requestClose}>{overrideEditing ? "Cancelar" : "Cerrar"}</Button>{overrideEditing ? <Button data-ux-control="prices.override" type="button" disabled={overrideBusy || !canEdit || (overrideEnabled && parsedOverride === null)} onClick={() => void saveOverride()}>{overrideBusy ? "Guardando…" : "Guardar"}</Button> : canEdit ? <Button onClick={() => setOverrideEditing(true)}>Precio personalizado</Button> : null}</>}>
        {overrideRow && <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 rounded-md border bg-muted/20 p-3"><div><p className="text-xs text-muted-foreground">Precio operativo actual</p><MoneyCell value={!selectedPrice?.isProductOverride && (overrideRow.needs_recalculation || knownBaseCost(overrideRow.base_cost,overrideRow.cost_known)===null || overrideRow.calculated_price===0) ? null : selectedPrice?.price ?? overrideRow.calculated_price} className="text-left text-base"/></div><div><p className="text-xs text-muted-foreground">Precio por fórmula</p><MoneyCell value={overrideRow.needs_recalculation || knownBaseCost(overrideRow.base_cost,overrideRow.cost_known)===null ? null : overrideRow.calculated_price} className="text-left"/></div><div><p className="text-xs text-muted-foreground">Margen bruto actual</p><p className="text-sm tabular-nums">{margin == null ? "Sin datos" : margin.toLocaleString("es-AR", { maximumFractionDigits: 1 }) + "%"}</p></div><div><p className="text-xs text-muted-foreground">Origen del precio</p><CategoryBadge>{overrideRow.manual_price_enabled ? "Personalizado" : "Fórmula"}</CategoryBadge></div></div>
          {overrideEditing ? <><label className="flex items-center gap-2 text-sm"><Checkbox checked={overrideEnabled} disabled={overrideBusy} onCheckedChange={checked => setOverrideEnabled(checked === true)} /><span>Usar precio personalizado</span></label>
          <div className="space-y-2"><Label htmlFor="override-price">Precio particular</Label><Input type="number" min={0} step="any" id="override-price" value={overridePrice} disabled={!overrideEnabled || overrideBusy} onChange={event => setOverridePrice(event.target.value)}/>{overrideEnabled && parsedOverride === null && <p className="text-xs text-destructive">Ingresá un precio válido, mayor o igual a 0.</p>}</div>
          {!overrideEnabled && <p className="text-sm text-muted-foreground">Se usará el precio por fórmula de la lista cuando guardes.</p>}{overrideError && <p role="alert" className="text-sm text-destructive">No se confirmó el precio. Conservamos los cambios ingresados.</p>}</> : <dl className="grid grid-cols-2 gap-3 rounded-md border p-3">{[["Costo base",knownBaseCost(overrideRow.base_cost,overrideRow.cost_known)===null?"Sin costo confirmado":overrideRow.base_cost.toLocaleString("es-AR",{style:"currency",currency:"ARS"})],["Marca",overrideRow.brand],["Modelo",overrideRow.model],["Categoría",overrideRow.category],["Unidad",overrideRow.unit],["Estado",overrideRow.needs_recalculation ? "Sin verificar" : overrideRow.calculated_price === 0 && !overrideRow.manual_price_enabled ? "Sin precio" : knownBaseCost(overrideRow.base_cost,overrideRow.cost_known)===null ? "Sin costo" : "Actualizado"]].map(([label,value]) => <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="break-words text-sm">{value || "—"}</dd></div>)}{itemCommercialAttributesText(overrideRow) && <div className="col-span-2"><dt className="text-xs text-muted-foreground">Atributos</dt><dd className="break-words text-sm">{itemCommercialAttributesText(overrideRow)}</dd></div>}</dl>}
        </div>}
      </EntityDialog>
      <UnsavedChangesDialog open={overrideGuard.confirmOpen} onOpenChange={overrideGuard.setConfirmOpen} onDiscard={overrideGuard.discard}/>
      <UnsavedChangesDialog open={configConfirm} onOpenChange={setConfigConfirm} onDiscard={() => { setConfigConfirm(false); onOpenChange(false); }}/>
    </>
  );
}
