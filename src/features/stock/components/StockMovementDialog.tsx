import { Button } from "@/components/ui/button";
import { useId, useState, useEffect } from "react";
import { ConfirmDeleteDialog } from "@/components/common/ConfirmDeleteDialog";
import { isPositiveIngress } from "../purchase-cost";
import { parsePriceDraft } from "@/features/price-lists/utils";
import { normalizeSaleUnit } from "@/lib/stock-quantity";
import { StockExistence } from "@/components/common/StockExistence";
import { formatStockBalance } from "@/lib/stock-existence";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EntityDialog } from "@/components/common/EntityDialog";
import { EntityFormActions } from "@/components/common/EntityFormActions";
import { UnsavedChangesDialog } from "@/components/common/UnsavedChangesDialog";
import { useDialogDiscardGuard } from "@/hooks/use-dialog-discard-guard";
import { buildItemDisplayMeta } from "@/lib/item-display";
import { cn } from "@/lib/utils";
import { Search } from "lucide-react";
import type { MovementType, SearchableItem, StockMovementForm } from "@/features/stock/types";

type StockMovementDialogProps = {
  open: boolean;
  form: StockMovementForm;
  cleanForm?: StockMovementForm;
  pendingMovement?: boolean;
  attemptStorageError?: string|null;
  onVerifyPending?: ()=>void;
  onRetryPending?: ()=>void;
  itemSearch: string;
  availableItems: SearchableItem[];
  stockByItemId: Map<string, number>;
  selectedItem: SearchableItem | null;
  searchingItems: boolean;
  searchError?: unknown;
  onRetrySearch?: () => void;
  isSaving: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: () => void;
  onFormChange: (form: StockMovementForm) => void;
  onItemSearchChange: (value: string) => void;
  onSelectedItemChange: (item: SearchableItem | null) => void;
};

export function StockMovementDialog({
  open,
  form, cleanForm, pendingMovement, attemptStorageError, onVerifyPending, onRetryPending,
  itemSearch,
  availableItems,
  stockByItemId,
  selectedItem,
  searchingItems, searchError, onRetrySearch,
  isSaving,
  onOpenChange,
  onSubmit,
  onFormChange,
  onItemSearchChange,
  onSelectedItemChange,
}: StockMovementDialogProps) {
  const formId = useId();
  const pendingLocked=Boolean(pendingMovement||attemptStorageError);
  const editingLocked=isSaving||pendingLocked;
  // A durable unresolved request can be closed without discarding it. It
  // will reopen from its own marker, independently of the editable draft.
  const guard = useDialogDiscardGuard({ open, snapshot: JSON.stringify(form), baselineSnapshot: pendingLocked?JSON.stringify(form):cleanForm ? JSON.stringify(cleanForm) : undefined, busy: isSaving, onClose: () => onOpenChange(false) });
  const selectedStock = selectedItem ? stockByItemId.get(selectedItem.id) : undefined;
  const hasSearch = itemSearch.trim().length > 0;
  const [confirmRemove, setConfirmRemove] = useState(false);
  const quantity = parsePriceDraft(form.quantity);
  const validQuantity = quantity !== null && quantity > 0
    && (normalizeSaleUnit(selectedItem?.unit) !== "un" || Number.isInteger(quantity));
  const isRemoval = !isPositiveIngress(form);
  const rawCost = form.unit_cost_ars?.trim() ?? "";
  const costInvalid = !isRemoval && Boolean(rawCost) && parsePriceDraft(rawCost) === null;
  const estimatedStock = selectedStock !== undefined && validQuantity && quantity !== null
    ? selectedStock + (isRemoval ? -quantity : quantity) : null;
  useEffect(() => setConfirmRemove(false), [open, form.item_id, form.type, form.adjustment_direction, form.quantity,pendingLocked]);

  return (
    <>
    <EntityDialog open={open} onOpenChange={(next) => { if (next) onOpenChange(true); else guard.requestClose(); }} title="Nuevo movimiento" busy={isSaving} footer={<EntityFormActions uxControl="stock.save" formId={formId} onCancel={guard.requestClose} isSaving={isSaving} disabled={pendingLocked || !form.item_id || !validQuantity || costInvalid} label="Registrar" showRequired />}>
      <form id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          if (editingLocked || !validQuantity || !form.item_id || costInvalid) return;
          if (isRemoval) setConfirmRemove(true);
          else onSubmit();
        }}
        className="space-y-4"
      >
        {pendingLocked&&<section role="alert" className="space-y-2 rounded-lg border border-warning/30 bg-warning/5 p-3 text-sm">
          <h3 className="font-semibold">{attemptStorageError?"No se pudo verificar la solicitud local":"Hay un movimiento pendiente de confirmación"}</h3>
          <p>{attemptStorageError||"La solicitud original está conservada. Verificá si se registró o reintentá con el mismo identificador. No se enviará un movimiento distinto hasta resolverla. Podés cerrar esta ventana sin perder la solicitud."}</p>
          <div className="flex flex-wrap gap-2">
            {onVerifyPending&&<Button type="button" variant="outline" size="sm" disabled={isSaving} onClick={onVerifyPending}>Verificar resultado</Button>}
            {pendingMovement&&!attemptStorageError&&onRetryPending&&<Button type="button" size="sm" disabled={isSaving} onClick={onRetryPending}>Reintentar misma solicitud</Button>}
          </div>
        </section>}
        <div className="space-y-2">
          <Label htmlFor="movement-item-search">Buscar ítem</Label>
          <div className="overflow-hidden rounded-2xl border border-border/80 bg-background/95 shadow-sm focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="movement-item-search"
                disabled={editingLocked}
                autoFocus
                value={itemSearch}
                onChange={(event) => onItemSearchChange(event.target.value)}
                placeholder="Buscar por nombre, SKU, marca, modelo o atributos..."
                className="border-0 pl-9 shadow-none focus-visible:ring-0 focus-visible:ring-offset-0"
              />
            </div>

            {hasSearch ? (
              <div className="max-h-52 overflow-auto border-t border-border/70">
                {searchingItems ? (
                  <p className="px-3 py-2 text-sm text-muted-foreground">Buscando ítems...</p>
                ) : searchError ? (
                  <div role="alert" className="space-y-2 px-3 py-2 text-sm"><p>No se pudo consultar el catálogo.</p>{onRetrySearch && <Button type="button" size="sm" variant="outline" onClick={onRetrySearch}>Reintentar</Button>}</div>
                ) : availableItems.length === 0 ? (
                  <p className="px-3 py-2 text-sm text-muted-foreground">No se encontraron ítems.</p>
                ) : (
                  availableItems.map((item) => {
                    const itemStock = stockByItemId.get(item.id);

                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          onSelectedItemChange(item);
                          onFormChange({ ...form, item_id: item.id, ...(item.id !== form.item_id ? { unit_cost_ars: "", purchase_supplier: "" } : {}) });
                          onItemSearchChange("");
                        }}
                        className={cn(
                          "flex w-full flex-wrap items-center justify-between gap-3 px-3 py-2.5 text-left text-sm transition-colors hover:bg-muted/80",
                          selectedItem?.id === item.id && "bg-primary/10",
                        )}
                      >
                        <span className="min-w-0 break-words text-foreground">
                          <strong className="block">{item.name}</strong>
                          <span className="text-xs text-muted-foreground">{buildItemDisplayMeta({
                            name: item.name, sku: item.sku,
                            brand: item.brand,
                            model: item.model,
                            attributes: item.attributes,
                            characteristics_v2: item.characteristics_v2,
                          })}</span>
                        </span>
                        <StockExistence total={itemStock} unit={item.unit} low={itemStock !== undefined && itemStock > 0 && itemStock <= 5} withTooltip={false} className="w-auto shrink-0" />
                      </button>
                    );
                  })
                )}
              </div>
            ) : selectedItem ? (
              <div className="flex flex-wrap items-start justify-between gap-3 border-t border-border/70 bg-muted/30 px-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">Producto seleccionado</p>
                  <p className="break-words text-sm font-semibold text-foreground">{selectedItem.name}</p><p className="break-words text-xs text-muted-foreground">{buildItemDisplayMeta({
                      name: selectedItem.name, sku: selectedItem.sku,
                      brand: selectedItem.brand,
                      model: selectedItem.model,
                      attributes: selectedItem.attributes,
                      characteristics_v2: selectedItem.characteristics_v2,
                    })}
                  </p>
                </div>
                <StockExistence total={selectedStock} unit={selectedItem.unit} low={selectedStock !== undefined && selectedStock > 0 && selectedStock <= 5} withTooltip={false} className="w-auto shrink-0" />
              </div>
            ) : (
              <p className="border-t border-border/70 px-3 py-2.5 text-sm text-muted-foreground">
                Seleccioná un producto para registrar el movimiento.
              </p>
            )}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="movement-type">Tipo</Label>
            <Select disabled={editingLocked} value={form.type} onValueChange={(value) => { const next = { ...form, type: value as MovementType }; onFormChange(isPositiveIngress(next) ? next : { ...next, unit_cost_ars: "", purchase_supplier: "" }); }}>
              <SelectTrigger id="movement-type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="IN">Entrada</SelectItem>
                <SelectItem value="OUT">Salida</SelectItem>
                <SelectItem value="ADJUSTMENT">Ajuste</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="movement-quantity">Cantidad</Label>
            <Input
              id="movement-quantity"
              disabled={editingLocked}
              type="number"
              min={0}
              step="any"
              value={form.quantity}
              onChange={(event) => onFormChange({ ...form, quantity: event.target.value })}
            />
          </div>
        </div>

        {form.type === "ADJUSTMENT" ? (
          <div className="space-y-2">
            <Label htmlFor="movement-adjustment">Sentido del ajuste</Label>
            <Select
              disabled={editingLocked} value={form.adjustment_direction}
              onValueChange={(value) => { const next = { ...form, adjustment_direction: value as "ADD" | "REMOVE" }; onFormChange(isPositiveIngress(next) ? next : { ...next, unit_cost_ars: "", purchase_supplier: "" }); }}
            >
              <SelectTrigger id="movement-adjustment">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ADD">Sumar stock</SelectItem>
                <SelectItem value="REMOVE">Restar stock</SelectItem>
              </SelectContent>
            </Select>
          </div>
        ) : null}

        <div className="space-y-2">
          <Label htmlFor="movement-reference">Referencia</Label>
          <Input
            id="movement-reference"
            disabled={editingLocked}
            value={form.reference}
            onChange={(event) => onFormChange({ ...form, reference: event.target.value })}
            placeholder="Ej.: Ajuste, compra, remito..."
          />
        </div>

        {!isRemoval ? <section className="space-y-3 rounded-lg border bg-card p-3" aria-label="Costo de ingreso opcional">
          <div><h3 className="text-sm font-semibold">Costo de ingreso (opcional)</h3>
            <p className="text-xs text-muted-foreground">Registrá un costo documentado si lo conocés. No cambia el costo base ni el precio de venta.</p></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="movement-cost">Costo unitario sin IVA (ARS)</Label>
              <Input id="movement-cost" type="text" inputMode="decimal" disabled={editingLocked} value={form.unit_cost_ars ?? ""}
                onChange={event => onFormChange({ ...form, unit_cost_ars: event.target.value })}
                placeholder="Ej. 450,50" aria-invalid={costInvalid || undefined} aria-describedby="movement-cost-help" />
              <p id="movement-cost-help" className="text-xs text-muted-foreground">Vacío = sin costo registrado. 0 = costo cero. Sin separador de miles.</p>
              {costInvalid ? <p role="alert" className="text-xs text-destructive">Ingresá un importe válido mayor o igual a cero.</p> : null}
            </div>
            <div className="space-y-1">
              <Label htmlFor="movement-purchase-supplier">Proveedor de ingreso</Label>
              <Input id="movement-purchase-supplier" disabled={editingLocked} value={form.purchase_supplier ?? ""}
                onChange={event => onFormChange({ ...form, purchase_supplier: event.target.value })} placeholder="Proveedor (opcional)" />
            </div>
          </div>
        </section> : null}
        {estimatedStock !== null && selectedItem && <div className="rounded-lg border p-3 text-sm">
          <p className="text-muted-foreground">Existencia estimada después del movimiento</p>
          <p className="font-semibold tabular-nums">{formatStockBalance(selectedStock)} → {formatStockBalance(estimatedStock)} {selectedItem.unit}</p>
          {estimatedStock < 0 && <p role="alert" className="text-destructive">El resultado estimado queda negativo. Verificá la cantidad.</p>}
          <p className="text-xs text-muted-foreground">La existencia puede variar si otro operador registra movimientos.</p>
        </div>}
      </form>
    </EntityDialog>
    <UnsavedChangesDialog open={guard.confirmOpen} onOpenChange={guard.setConfirmOpen} onDiscard={guard.discard} />
    <ConfirmDeleteDialog open={confirmRemove} onOpenChange={setConfirmRemove}
      title={form.type === "OUT" ? "Confirmar salida de stock" : "Confirmar ajuste negativo"}
      description={`${selectedItem?.name ?? "Ítem"}: se restarán ${quantity ?? ""} ${selectedItem?.unit ?? ""} de la existencia.${estimatedStock === null ? "" : ` Saldo estimado: ${estimatedStock}.`}`}
      confirmLabel="Registrar movimiento" isPending={isSaving}
      onConfirm={() => { if (!editingLocked && validQuantity && form.item_id) onSubmit(); }} />
    </>
  );
}
