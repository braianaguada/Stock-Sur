import { useId, type ReactNode } from "react";
import { buildItemDisplayName } from "@/lib/item-display";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CategoryBadge } from "@/components/common/VisualSystem";
import { Trash2 } from "lucide-react";
import { EntityDialog } from "@/components/common/EntityDialog";
import { EntityFormActions } from "@/components/common/EntityFormActions";
import type { ItemFormState } from "@/features/items/form";
import { ItemSupplierSelect } from "./ItemSupplierSelect";
import { ProductPhysicalFields } from "./ProductPhysicalFields";
import { ITEM_UNIT_OPTIONS } from "@/features/items/constants";
import type { Item, ItemAlias } from "@/features/items/types";

type ItemFormDialogProps = {
  companyId: string;
  aliasSupplierId: string;
  onAliasSupplierChange: (id: string) => void;
  open: boolean;
  editingItem: Item | null;
  isDuplicating?: boolean;
  initialOperations?: ReactNode;
  form: ItemFormState;
  aliases: ItemAlias[];
  newAlias: string;
  isSupplierCode: boolean;
  isSaving: boolean;
  errorMessage?: string;
  aliasesError?: boolean;
  aliasesLoading?: boolean;
  onRetryAliases?: () => void;
  onOpenChange: (open: boolean) => void;
  onSubmit: () => void;
  onFormChange: (next: ItemFormState) => void;
  onGenerateSku: () => void;
  onNewAliasChange: (value: string) => void;
  onSupplierCodeChange: (checked: boolean) => void;
  onAddAlias: () => void;
  onDeleteAlias: (alias: ItemAlias) => void;
};

export function ItemFormDialog({
  companyId, aliasSupplierId, onAliasSupplierChange,
  open,
  editingItem,
  isDuplicating = false,
  initialOperations,
  form,
  aliases,
  newAlias,
  isSupplierCode,
  isSaving,
  errorMessage,
  aliasesError,
  aliasesLoading,
  onRetryAliases,
  onOpenChange,
  onSubmit,
  onFormChange,
  onGenerateSku,
  onNewAliasChange,
  onSupplierCodeChange,
  onAddAlias,
  onDeleteAlias,
}: ItemFormDialogProps) {
  const formId = useId();
  return (
    <EntityDialog
      open={open}
      onOpenChange={onOpenChange}
      title={editingItem ? "Editar ítem" : isDuplicating ? "Duplicar ítem" : "Nuevo ítem"}
      description={editingItem ? "Información y códigos del producto." : initialOperations ? "Completá la ficha, el stock y los precios en un solo paso." : "Primero guardá la ficha. Luego podrás cargar costo, precios y stock sin salir de Ítems."}
      contentClassName={initialOperations ? "sm:max-w-[1040px]" : "sm:max-w-2xl"}
      mobileFullScreen
      busy={isSaving}
      footer={<EntityFormActions uxControl="items.save" formId={formId} onCancel={() => onOpenChange(false)} isSaving={isSaving} showRequired label={editingItem ? "Guardar cambios" : initialOperations ? "Guardar ítem completo" : "Guardar ficha y continuar"} />}
    >
      <form id={formId}
        onInvalidCapture={(event) => { const target = event.target as HTMLElement; const details = target.closest("details"); if (details) details.open = true; }}
        onSubmit={(event) => {
          event.preventDefault();
          if (!isSaving) onSubmit();
        }}
        className="space-y-4"
      >
        {errorMessage && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{errorMessage}</p>}
        <fieldset disabled={isSaving} className={initialOperations ? "grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]" : "min-w-0"}>
        <div className="min-w-0 space-y-3">
        <h3 className="text-sm font-semibold">Identificación</h3>
        <div className="grid min-w-0 grid-cols-2 gap-x-3 gap-y-4 sm:gap-4">
        <div className="col-span-2 min-w-0 space-y-2 sm:col-span-1">
          <Label htmlFor="item-name">Nombre *</Label>
          <Input id="item-name" value={form.name} onChange={event => onFormChange({ ...form, name: event.target.value })} required />
        </div>
        <div className="space-y-2 min-w-0">
          <Label htmlFor="item-sku">Código</Label>
          <div className="flex min-w-0 gap-2">
            <Input id="item-sku" className="min-w-0" value={form.sku}
              onChange={(event) => onFormChange({ ...form, sku: event.target.value })}
              placeholder={editingItem?.sku || "Automático al guardar"} inputMode="numeric" />
            {!editingItem && <Button type="button" variant="outline" className="hidden shrink-0 sm:inline-flex" onClick={onGenerateSku}>Autogenerar</Button>}
          </div>
          {!editingItem && form.sku && <Button type="button" variant="link" className="h-auto min-h-0 px-0 sm:hidden" onClick={onGenerateSku}>Usar automático</Button>}
        </div>
          <div className="min-w-0 space-y-2">
            <Label htmlFor="item-unit">Unidad *</Label>
            <Select value={form.unit || "un"} onValueChange={(value) => onFormChange({ ...form, unit: value })}>
              <SelectTrigger id="item-unit">
                <SelectValue placeholder="Seleccionar unidad" />
              </SelectTrigger>
              <SelectContent>
                {ITEM_UNIT_OPTIONS.map((unit) => (
                  <SelectItem key={unit} value={unit}>
                    {unit}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="col-span-2 min-w-0 space-y-2 sm:col-span-1">
            <Label htmlFor="item-category">Categoría</Label>
            <Input
              id="item-category"
              value={form.category}
              onChange={(event) => onFormChange({ ...form, category: event.target.value })}
            />
          </div>
        </div>
        <div className="space-y-2 min-w-0">
          <Label htmlFor="item-supplier">Proveedor</Label>
          <ItemSupplierSelect inputId="item-supplier" inputLabel="Proveedor" companyId={companyId} value={form.supplier_id}
              onChange={(id,name) => onFormChange({ ...form, supplier_id: id, supplier: name })} />
          {!form.supplier_id && form.supplier && <p className="text-xs text-muted-foreground">Dato anterior: {form.supplier}. Seleccioná un proveedor para asociarlo.</p>}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="item-brand">Marca</Label>
            <Input id="item-brand"
              value={form.brand}
              onChange={(event) => onFormChange({ ...form, brand: event.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="item-model">Modelo</Label>
            <Input id="item-model"
              value={form.model}
              onChange={(event) => onFormChange({ ...form, model: event.target.value })}
            />
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="item-legacy-attributes">Detalle comercial</Label>
          <Textarea id="item-legacy-attributes"
            value={form.attributes}
            onChange={(event) => onFormChange({ ...form, attributes: event.target.value })}
            placeholder="Ej: 18 x 21 MM x 2 M | CON ADHESIVO"
            rows={3}
          />
          <p className="text-xs text-muted-foreground">Medidas, material u otra característica que deba leer el cliente. No repitas el nombre, la marca ni el modelo.</p>
        </div>
        <section aria-label="Vista previa en comprobantes" className="rounded-md border bg-muted/30 p-3 space-y-1">
          <p className="text-xs font-semibold text-muted-foreground">Así se verá al agregarlo a un presupuesto o remito</p>
          <p className="text-sm font-medium break-words">{form.name.trim() ? buildItemDisplayName(form) : "Completá el nombre del producto"}</p>
          <p className="text-xs text-muted-foreground break-words">SKU: {form.sku || editingItem?.sku || "Automático al guardar"} · Unidad: {form.unit}</p>
          {editingItem ? <p className="text-xs text-muted-foreground">Los comprobantes ya guardados conservan sus datos.</p> : null}
        </section>
        {isDuplicating ? <p role="status" className="text-xs rounded-md border p-3 text-muted-foreground">Se copia la ficha. El nuevo código, stock, costo, precios y alias son independientes; no se copian del producto original.</p> : null}
        <details className="rounded-md border p-3">
          <summary className="cursor-pointer text-sm font-semibold">{editingItem ? "Datos técnicos y códigos alternativos" : "Datos técnicos y demanda"}</summary>
          <p className="mt-1 text-xs text-muted-foreground">Opcional. Estos datos son internos y no se agregan a los comprobantes.</p>
          <div className="mt-4 space-y-4">
        <div className="space-y-2">
          <Label htmlFor="item-description">Descripción interna</Label>
          <Textarea id="item-description" value={form.description} onChange={event => onFormChange({ ...form, description: event.target.value })} rows={2} className="min-h-[64px]" />
          <p className="text-xs text-muted-foreground">Solo en la ficha de ítems. No aparece en presupuestos ni remitos.</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="item-demand">Tipo de demanda</Label>
          <Select
            value={form.demand_profile}
            onValueChange={(value) => onFormChange({ ...form, demand_profile: value as Item["demand_profile"] })}
          >
            <SelectTrigger id="item-demand">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="LOW">Baja rotación</SelectItem>
              <SelectItem value="MEDIUM">Rotación media</SelectItem>
              <SelectItem value="HIGH">Alta rotación</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="item-estimate">Consumo mensual estimado ({form.unit}/mes)</Label>
          <Input id="item-estimate"
            type="number"
            min={0}
            step="any"
            placeholder="Ej: 7"
            value={form.demand_monthly_estimate}
            onChange={(event) => onFormChange({ ...form, demand_monthly_estimate: event.target.value })}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="item-structured">Características</Label>
          <p className="text-xs text-muted-foreground">Una por línea, nombre: valor. Ej.: Material: cobre.</p>
          <Textarea id="item-structured" value={form.structured_attributes} onChange={event => onFormChange({ ...form, structured_attributes: event.target.value })} placeholder="Material: cobre" rows={3} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="item-notes">Observaciones técnicas</Label>
          <Textarea id="item-notes" value={form.technical_notes} onChange={event => onFormChange({ ...form, technical_notes: event.target.value })} rows={2} />
        </div>
        <ProductPhysicalFields form={form} onChange={onFormChange} />
        {editingItem ? (
          <div className="space-y-3 rounded-md border p-3">
            <div>
              <h3 className="text-sm font-semibold">Alias/Códigos</h3>
              <p className="text-xs text-muted-foreground">Administrá códigos alternativos del ítem.</p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Input
                aria-label="Nuevo código alternativo" placeholder="Nuevo alias…"
                value={newAlias}
                onChange={(event) => onNewAliasChange(event.target.value)}
                className="flex-1"
              />
              <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
                <input
                  type="checkbox"
                  checked={isSupplierCode}
                  onChange={(event) => onSupplierCodeChange(event.target.checked)}
                  className="rounded"
                />
                Cód. proveedor
              </label>
              <Button type="button" size="sm" onClick={onAddAlias}>
                Agregar
              </Button>
            </div>
            {isSupplierCode && <ItemSupplierSelect inputLabel="Proveedor del código alternativo" companyId={companyId} value={aliasSupplierId}
              onChange={id => onAliasSupplierChange(id)} />}
            <div className="space-y-1">
              {aliasesLoading ? <p role="status" className="text-sm text-muted-foreground">Consultando códigos…</p> : aliasesError ? <div role="alert" className="text-sm text-destructive">No se pudieron consultar los códigos. {onRetryAliases && <Button type="button" variant="outline" onClick={onRetryAliases}>Reintentar</Button>}</div> : aliases.length === 0 ? (
                <p className="py-2 text-center text-sm text-muted-foreground">Sin alias</p>
              ) : aliases.map((alias) => (
                <div key={alias.id} className="flex items-center justify-between rounded px-2 py-1.5 hover:bg-muted">
                  <div className="flex items-center gap-2">
                    <span className="text-sm">{alias.alias}</span>
                    {alias.supplier_id && <span className="text-xs text-muted-foreground">Proveedor asociado</span>}
                    {alias.is_supplier_code ? (
                      <CategoryBadge>
                        código
                      </CategoryBadge>
                    ) : null}
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-11 sm:size-9"
                    onClick={() => onDeleteAlias(alias)}
                    aria-label={`Eliminar alias ${alias.alias}`}
                    title={`Eliminar alias ${alias.alias}`}
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </div>
              ))}
            </div>
          </div>
        ) : null}
          </div>
        </details>
        </div>
        {!editingItem && initialOperations && <div className="min-w-0 lg:border-l lg:pl-6">{initialOperations}</div>}
        </fieldset>
      </form>
    </EntityDialog>
  );
}
