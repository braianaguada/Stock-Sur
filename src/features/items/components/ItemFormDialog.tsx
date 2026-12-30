import { useId, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Check, Copy, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CategoryBadge } from "@/components/common/VisualSystem";
import { EntityDialog } from "@/components/common/EntityDialog";
import { ITEM_UNIT_OPTIONS } from "@/features/items/constants";
import { normalizeSaleUnit } from "@/lib/stock-quantity";
import { validateItemCode } from "../utils";
import { productDetailsPayload, type ItemFormState } from "../form";
import type { Item, ItemAlias } from "../types";
import { ItemSupplierSelect } from "./ItemSupplierSelect";
import { ProductPhysicalFields } from "./ProductPhysicalFields";
import { CategoryCharacteristicsEditor, ItemCommercialPreview } from "./CategoryCharacteristicsEditor";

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

type Step = ItemFormState["editor_step"];
const stepLabel: Record<Step, string> = { identity: "Identificación", characteristics: "Características", operations: "Stock y precios", review: "Revisión" };
const money = (value: string) => value.trim() ? (Number.isFinite(Number(value.replace(",", "."))) ? Number(value.replace(",", ".")).toLocaleString("es-AR", { style: "currency", currency: "ARS" }) : value) : "Sin confirmar";

function InternalDetails({ form, onChange }: { form: ItemFormState; onChange: (next: ItemFormState) => void }) {
  return <details className="rounded-lg border p-4">
    <summary className="cursor-pointer font-semibold text-sm">Datos internos y logística</summary>
    <p className="mb-3 mt-1 text-xs text-muted-foreground">Opcionales. Estos datos no aparecen en remitos ni presupuestos.</p>
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1">
        <Label htmlFor="item-description">Descripción interna</Label>
        <Textarea id="item-description" value={form.description} onChange={e=>onChange({...form,description:e.target.value})} rows={3}/>
      </div>
      <div className="space-y-1">
        <Label htmlFor="item-notes">Observaciones técnicas</Label>
        <Textarea id="item-notes" value={form.technical_notes} onChange={e=>onChange({...form,technical_notes:e.target.value})} rows={3}/>
      </div>
    </div>
    <div className="mt-4 border-t pt-4">
      <ProductPhysicalFields form={form} onChange={onChange}/>
    </div>
  </details>;
}

function DemandFields({ form, onChange }: { form: ItemFormState; onChange: (next: ItemFormState) => void }) {
  return <details className="rounded-lg border p-4">
    <summary className="cursor-pointer font-semibold text-sm">Demanda y alertas de stock</summary>
    <p className="mt-1 text-xs text-muted-foreground">Influye en la cobertura y salud de stock. Una estimación vacía no afirma consumo real.</p>
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      <div className="space-y-1"><Label htmlFor="item-demand">Tipo de demanda</Label>
        <Select value={form.demand_profile} onValueChange={(value) => onChange({...form,demand_profile:value as Item["demand_profile"]})}>
          <SelectTrigger id="item-demand"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="LOW">Baja rotación</SelectItem><SelectItem value="MEDIUM">Rotación media</SelectItem><SelectItem value="HIGH">Alta rotación</SelectItem></SelectContent>
        </Select>
      </div>
      <div className="space-y-1"><Label htmlFor="item-estimate">Consumo mensual estimado ({form.unit}/mes)</Label>
        <Input id="item-estimate" type="number" min={0} step="any" placeholder="Sin estimar" value={form.demand_monthly_estimate} onChange={e=>onChange({...form,demand_monthly_estimate:e.target.value})}/>
      </div>
    </div>
  </details>;
}

export function ItemFormDialog(props: ItemFormDialogProps) {
  const { companyId, aliasSupplierId, onAliasSupplierChange, open, editingItem, isDuplicating=false, initialOperations,
    form, aliases, newAlias, isSupplierCode, isSaving, errorMessage, aliasesError, aliasesLoading, onRetryAliases,
    onOpenChange, onSubmit, onFormChange, onGenerateSku, onNewAliasChange, onSupplierCodeChange, onAddAlias, onDeleteAlias } = props;
  const formId=useId();
  const [localError,setLocalError]=useState("");
  const steps: Step[] = ["identity","characteristics",...(initialOperations && !editingItem ? ["operations" as const] : []),"review"];
  const current = steps.includes(form.editor_step) ? form.editor_step : "identity";
  const stepIndex = steps.indexOf(current);
  const hasInitialOps = [form.initial_cost,form.initial_lot_cost??"",form.initial_stock,form.initial_aliases].some(value=>value.trim()) || Object.values(form.initial_prices).some(value=>value.trim());

  const identityCheck = () => {
    if (!form.name.trim()) throw new Error("Ingresá el nombre comercial del producto.");
    validateItemCode(form.sku);
    if (!normalizeSaleUnit(form.unit)) throw new Error("Seleccioná una unidad de venta.");
    if (editingItem && normalizeSaleUnit(form.unit)!==normalizeSaleUnit(editingItem.unit)) throw new Error("No se puede reinterpretar la unidad de un ítem existente. Creá una variante nueva.");
    if (form.initial_supplier_code.trim() && !form.supplier_id) throw new Error("Elegí el proveedor del código alternativo.");
  };
  const validateCharacteristics=()=>{productDetailsPayload(form);};
  const go=(step:Step)=>{
    if(isSaving)return;
    try {
      if(steps.indexOf(step)>stepIndex) {
        identityCheck();
        if(steps.indexOf(step)>steps.indexOf("characteristics")) validateCharacteristics();
      }
      setLocalError("");onFormChange({...form,editor_step:step});
    } catch(error) {setLocalError(error instanceof Error ? error.message : "Revisá los campos.");}
  };
  const save=()=>{
    if(isSaving)return;
    try{identityCheck();validateCharacteristics();setLocalError("");onSubmit();}
    catch(error){setLocalError(error instanceof Error ? error.message : "Revisá los campos.");}
  };

  return <EntityDialog open={open} onOpenChange={next=>{if(!next)setLocalError("");onOpenChange(next);}}
    title={editingItem ? "Editar ítem" : isDuplicating ? "Duplicar ítem" : "Nuevo ítem"}
    description={editingItem ? "Actualizá la ficha comercial sin modificar stock ni comprobantes históricos." : "Identificación, características y operación inicial en una sola ficha."}
    contentClassName="sm:max-w-[1280px]" mobileFullScreen busy={isSaving} focusHeading
    footer={<div className="flex w-full flex-wrap items-center justify-between gap-2">
      <span className="text-xs text-muted-foreground">Paso {stepIndex+1} de {steps.length} · * Nombre y unidad obligatorios</span>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button type="button" variant="ghost" disabled={isSaving} onClick={()=>onOpenChange(false)}>Cancelar</Button>
        {stepIndex>0 && <Button type="button" variant="outline" disabled={isSaving} onClick={()=>go(steps[stepIndex-1])}><ArrowLeft className="mr-1 size-4"/> Atrás</Button>}
        {current!=="review" && editingItem && <Button type="button" variant="outline" disabled={isSaving} onClick={save}>Guardar cambios</Button>}
        {current!=="review" && !editingItem && !hasInitialOps && <Button type="button" variant="outline" disabled={isSaving} onClick={save}>Guardar solo ficha</Button>}
        {current!=="review" ? <Button key="next-step" type="button" disabled={isSaving} onClick={event=>{event.preventDefault();go(steps[stepIndex+1]);}}>{steps[stepIndex+1]==="operations"?"Continuar a stock y precios":steps[stepIndex+1]==="characteristics"?"Continuar a características":"Revisar"} <ArrowRight className="ml-1 size-4"/></Button> :
          <Button key="save-review" form={formId} type="submit" disabled={isSaving} data-ux-control="items.save">{isSaving?"Guardando…":editingItem?"Guardar cambios":hasInitialOps?"Guardar ítem completo":"Guardar ficha"}</Button>}
      </div>
    </div>}>
    <form id={formId} noValidate onSubmit={event=>{event.preventDefault();save();}} className="min-w-0 space-y-4">
      {(errorMessage || localError) && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{localError || errorMessage}</p>}
      {isDuplicating && <div className="flex items-start gap-3 rounded-lg border bg-muted/30 p-3"><Copy className="mt-1 size-5 shrink-0"/>
        <div><p className="text-sm font-semibold">Origen: SKU {form.duplicate_source_sku || "anterior"}</p><p className="text-xs text-muted-foreground">Se copia la ficha descriptiva; el código, stock, costo, precios particulares y alias del nuevo ítem son independientes. El original no cambia.</p></div>
      </div>}
      <nav aria-label="Etapas de la ficha" className="flex flex-wrap gap-2">
        {steps.map((step,index)=><Button type="button" variant={current===step?"secondary":"outline"} size="sm" key={step}
          aria-current={current===step?"step":undefined} disabled={isSaving}
          onClick={()=>go(step)} className="min-h-10">
          {index<stepIndex?<Check className="mr-1 size-4"/>:<span className="mr-1 tabular-nums">{index+1}</span>}{stepLabel[step]}
        </Button>)}
      </nav>
      <fieldset disabled={isSaving} className="min-w-0">
        {current==="identity" && <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <section className="min-w-0 space-y-4">
            <div className="rounded-lg border p-4 space-y-3">
              <div><h3 className="font-semibold">Identificación comercial</h3><p className="text-sm text-muted-foreground">Datos necesarios para el catálogo y los documentos.</p></div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="min-w-0 space-y-1"><Label htmlFor="item-name">Nombre *</Label><Input id="item-name" value={form.name} required onChange={e=>onFormChange({...form,name:e.target.value})}/></div>
                <div className="min-w-0 space-y-1"><Label htmlFor="item-sku">Código</Label><div className="flex gap-2"><Input id="item-sku" className="min-w-0" value={form.sku} inputMode="numeric" placeholder={editingItem?.sku || "Automático al guardar"} onChange={e=>onFormChange({...form,sku:e.target.value})}/>
                  {!editingItem && form.sku && <Button type="button" variant="outline" className="shrink-0" onClick={onGenerateSku}>Automático</Button>}</div></div>
                <div className="space-y-1"><Label htmlFor="item-unit">Unidad *</Label><Select value={form.unit || "un"} disabled={!!editingItem} onValueChange={value=>onFormChange({...form,unit:value})}>
                  <SelectTrigger id="item-unit"><SelectValue/></SelectTrigger><SelectContent>{ITEM_UNIT_OPTIONS.map(unit=><SelectItem key={unit} value={unit}>{unit}</SelectItem>)}
                  {!ITEM_UNIT_OPTIONS.includes(form.unit as typeof ITEM_UNIT_OPTIONS[number]) && form.unit && <SelectItem value={form.unit}>{form.unit} (existente)</SelectItem>}</SelectContent></Select>
                  {editingItem && <p className="text-xs text-muted-foreground">Fija para preservar existencias y movimientos anteriores. Otra unidad requiere una variante nueva.</p>}</div>
                <div className="space-y-1"><Label htmlFor="item-category">Categoría</Label><Input id="item-category" value={form.category} onChange={e=>onFormChange({...form,category:e.target.value})} placeholder="Ej.: Mangueras y conexiones"/></div>
                <div className="space-y-1"><Label htmlFor="item-brand">Marca</Label><Input id="item-brand" value={form.brand} onChange={e=>onFormChange({...form,brand:e.target.value})}/></div>
                <div className="space-y-1"><Label htmlFor="item-model">Modelo / referencia</Label><Input id="item-model" value={form.model} onChange={e=>onFormChange({...form,model:e.target.value})}/></div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1"><Label htmlFor="item-supplier">Proveedor habitual</Label><ItemSupplierSelect inputId="item-supplier" inputLabel="Proveedor habitual" companyId={companyId} value={form.supplier_id}
                  onChange={(id,name)=>onFormChange({...form,supplier_id:id,supplier:name,initial_supplier_code:id!==form.supplier_id?"":form.initial_supplier_code})}/>
                  {!form.supplier_id && form.supplier && <p className="text-xs text-muted-foreground">Dato anterior: {form.supplier}. Asociá un proveedor si corresponde.</p>}</div>
                {!editingItem && <div className="space-y-1"><Label htmlFor="item-supplier-code">Código del proveedor (opcional)</Label><Input id="item-supplier-code" disabled={!form.supplier_id} value={form.initial_supplier_code}
                  onChange={e=>onFormChange({...form,initial_supplier_code:e.target.value})} placeholder={form.supplier_id?"Código de lista":"Elegí primero un proveedor"}/></div>}
              </div>
              <div className="rounded-md border bg-muted/20 p-3"><p className="text-sm font-medium">Características del producto</p><p className="text-xs text-muted-foreground">Agregá medidas, material, conexiones y otras características en campos separados, sin escribir barritas.</p>
                <Button type="button" variant="outline" size="sm" className="mt-2" onClick={()=>go("characteristics")}>Editar características →</Button>
              </div>
            </div>
            <InternalDetails form={form} onChange={onFormChange}/>
            {editingItem && <details className="rounded-lg border p-4"><summary className="cursor-pointer font-semibold text-sm">Alias y códigos alternativos</summary><p className="my-2 text-xs text-muted-foreground">Códigos propios o vinculados a proveedores. Se guardan por separado y no sustituyen el SKU.</p>
              <div className="flex flex-wrap gap-2 items-center"><Input aria-label="Nuevo código alternativo" placeholder="Nuevo alias." value={newAlias} onChange={event=>onNewAliasChange(event.target.value)} className="min-w-0 flex-1"/>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={isSupplierCode} onChange={event=>onSupplierCodeChange(event.target.checked)}/> Cód. proveedor</label>
                <Button type="button" size="sm" onClick={onAddAlias}>Agregar</Button>
              </div>
              {isSupplierCode && <div className="mt-2"><ItemSupplierSelect inputLabel="Proveedor del código alternativo" companyId={companyId} value={aliasSupplierId} onChange={id=>onAliasSupplierChange(id)}/></div>}
              <div className="mt-3 space-y-1">{aliasesLoading?<p role="status" className="text-sm text-muted-foreground">Consultando códigos.</p>:aliasesError?<div role="alert" className="text-sm text-destructive">No se pudieron consultar los códigos. {onRetryAliases && <Button type="button" variant="outline" onClick={onRetryAliases}>Reintentar</Button>}</div>:aliases.length===0?<p className="text-sm text-muted-foreground">Sin códigos alternativos.</p>:aliases.map(alias=><div key={alias.id} className="flex min-w-0 items-center justify-between gap-2 border-b py-2 text-sm"><div className="min-w-0 break-all">{alias.alias} {alias.is_supplier_code && <CategoryBadge>Código proveedor</CategoryBadge>}{alias.supplier_id && <span className="ml-1 text-xs text-muted-foreground">Proveedor asociado</span>}</div><Button type="button" variant="ghost" size="icon" className="size-11 shrink-0 sm:size-9" onClick={()=>onDeleteAlias(alias)} aria-label={`Eliminar alias ${alias.alias}`}><Trash2 className="size-4"/></Button></div>)}</div>
            </details>}
          </section>
          <aside className="min-w-0 space-y-4">
            <ItemCommercialPreview form={form} retainedSku={editingItem?.sku}/>
            <div className="rounded-lg border p-4 space-y-2"><h3 className="font-semibold">Qué sigue</h3><p className="text-sm text-muted-foreground">Completá características y revisá el texto comercial. {editingItem ? "Los costos y las existencias se modifican en operaciones separadas." : "Podés registrar stock inicial, costo y precios o guardar solo la ficha."}</p></div>
            <DemandFields form={form} onChange={onFormChange}/>
          </aside>
        </div>}
        {current==="characteristics" && <CategoryCharacteristicsEditor form={form} onChange={onFormChange} retainedSku={editingItem?.sku}/>}
        {current==="operations" && <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <section className="rounded-lg border p-4">{initialOperations}</section><aside className="space-y-4 min-w-0"><ItemCommercialPreview form={form}/><DemandFields form={form} onChange={onFormChange}/><p className="rounded-md border p-3 text-sm text-muted-foreground">Una entrada inicial registra una partida. El costo base es independiente de las existencias históricas. Un precio particular no se sustituye al recalcular fórmulas.</p></aside>
        </div>}
        {current==="review" && <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <section className="rounded-lg border p-4 space-y-3"><h3 className="font-semibold">Resumen antes de guardar</h3>
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 text-sm">
              <div><dt className="text-muted-foreground">Nombre comercial</dt><dd className="break-words font-medium">{form.name || "Pendiente"}</dd></div>
              <div><dt className="text-muted-foreground">Código</dt><dd className="break-all font-medium">{form.sku || editingItem?.sku || "Automático"}</dd></div>
              <div><dt className="text-muted-foreground">Unidad de venta</dt><dd>{form.unit}</dd></div>
              <div><dt className="text-muted-foreground">Categoría</dt><dd>{form.category || "Sin categoría"}</dd></div>
              <div><dt className="text-muted-foreground">Proveedor habitual</dt><dd>{form.supplier || "Sin vincular"}</dd></div>
              <div><dt className="text-muted-foreground">Características</dt><dd>{Array.isArray(form.characteristics_v2)?`${form.characteristics_v2.length} campos · ${form.characteristics_v2.filter(r=>r.commercial).length} comerciales`:"Texto anterior conservado"}</dd></div>
              {!editingItem && <><div><dt className="text-muted-foreground">Stock inicial</dt><dd>{form.initial_stock.trim() ? `${form.initial_stock} ${form.unit}` : "Sin entrada"}</dd></div><div><dt className="text-muted-foreground">Costo base vigente</dt><dd>{money(form.initial_cost)}</dd></div><div><dt className="text-muted-foreground">Costo real del lote inicial</dt><dd>{Number(form.initial_stock.replace(",","."))>0?(form.initial_lot_cost===undefined?"Intento anterior pendiente":money(form.initial_lot_cost)):"Sin entrada"}</dd></div><div><dt className="text-muted-foreground">Proveedor de entrada inicial</dt><dd>{form.initial_lot_supplier_name||"Sin confirmar"}</dd></div><div><dt className="text-muted-foreground">Precios particulares</dt><dd>{Object.values(form.initial_prices).filter(value=>value.trim()).length}</dd></div><div><dt className="text-muted-foreground">Código proveedor</dt><dd>{form.initial_supplier_code || "Sin código"}</dd></div></>}
            </dl>
            <Button type="button" variant="outline" size="sm" onClick={()=>go("identity")}>Revisar ficha</Button>
          </section>
          <aside className="space-y-4 min-w-0"><ItemCommercialPreview form={form} retainedSku={editingItem?.sku}/>
            <div className="rounded-md border p-3 text-sm text-muted-foreground">{editingItem?"Los comprobantes emitidos y borradores anteriores conservan su descripción y unidad.":"Se confirmará un único alta. El stock inicial, los precios particulares y códigos se guardarán solo si los ingresaste."}</div></aside>
        </div>}
      </fieldset>
    </form>
  </EntityDialog>;
}
