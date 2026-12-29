import { useMemo } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { buildItemDisplayName } from "@/lib/item-display";
import { categoryTemplates, suggestProductCharacteristics, suggestProductName, formatCharacteristicValue, type ProductCharacteristic } from "../characteristics";
import type { ItemFormState } from "../form";

function legacyMap(value: string) {
  const pairs = value.split("\n").flatMap(line => {
    const colon = line.indexOf(":");
    return colon > 0 && line.slice(0, colon).trim() && line.slice(colon + 1).trim()
      ? [[line.slice(0, colon).trim(), line.slice(colon + 1).trim()] as const] : [];
  });
  return Object.fromEntries(pairs);
}

function nextCustomKey(rows: ProductCharacteristic[]) {
  let index = 1;
  while (rows.some(row => row.key === `custom_${index}`)) index += 1;
  return `custom_${index}`;
}

export function ItemCommercialPreview({ form, retainedSku }: { form: ItemFormState; retainedSku?: string }) {
  return <section aria-label="Vista previa en comprobantes" className="rounded-lg border bg-muted/30 p-4 space-y-2">
    <h3 className="text-sm font-semibold">Así se verá en documentos nuevos</h3>
    <p className="text-base font-semibold break-words">{form.name.trim() ? buildItemDisplayName(form) : "Completá el nombre del producto"}</p>
    <p className="text-xs text-muted-foreground break-words">SKU: {form.sku || retainedSku || "Automático al guardar"} · Unidad: {form.unit}</p>
    <p className="text-xs text-muted-foreground">El texto comercial se arma automáticamente. Los comprobantes ya guardados conservan sus datos.</p>
  </section>;
}

export function CategoryCharacteristicsEditor({ form, onChange, retainedSku }: {
  form: ItemFormState;
  onChange: (next: ItemFormState) => void;
  retainedSku?: string;
}) {
  const rows = form.characteristics_v2;
  const legacy = Boolean(form.attributes.trim() || form.structured_attributes.trim());
  const templates = useMemo(() => categoryTemplates(form.category), [form.category]);
  const suggestions = useMemo(() => suggestProductCharacteristics({ name: form.name, attributes: form.attributes, category: form.category,
    structured_attributes: legacyMap(form.structured_attributes) }), [form.name, form.attributes, form.category, form.structured_attributes]);
  const nameSuggestion = useMemo(() => suggestProductName(form.name), [form.name]);
  const canonical = Array.isArray(rows);
  const list = canonical ? rows : [];
  const changeRows = (next: ProductCharacteristic[]) => onChange({ ...form, characteristics_v2: next });
  const patch = (key: string, next: Partial<ProductCharacteristic>) => changeRows(list.map(row => row.key === key ? { ...row, ...next } : row));
  const add = (row: ProductCharacteristic) => {
    if (rows === undefined || list.some(current => current.key === row.key) || list.length >= 32) return;
    onChange({ ...form, characteristics_v2: [...list, { ...row, commercial: false, order: (list.length + 1) * 10 }],
      legacy_characteristics_confirmed: canonical ? form.legacy_characteristics_confirmed : !legacy });
  };
  const move = (index: number, offset: number) => {
    const target = index + offset;
    if (target < 0 || target >= list.length) return;
    const next = [...list];
    [next[index], next[target]] = [next[target], next[index]];
    changeRows(next.map((row, i) => ({ ...row, order: (i + 1) * 10 })));
  };

  return <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
    <section className="min-w-0 space-y-4">
      <div className="rounded-lg border p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div><h3 className="font-semibold">Características estructuradas</h3><p className="text-sm text-muted-foreground">Cada dato tiene un campo propio. Elegí qué incluir en comprobantes.</p></div>
          {rows !== undefined && <Button type="button" variant="outline" size="sm" disabled={list.length >= 32}
            onClick={() => add({ key: nextCustomKey(list), label: "", value: "", unit: null, commercial: false, order: 10 })}><Plus className="mr-1 size-4"/> Campo libre</Button>}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">Plantilla sugerida: {form.category.trim() || "Sin categoría"}. No hay valores obligatorios ni conversiones automáticas.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {templates.map(template => <Button type="button" key={template.key} size="sm" variant="outline"
            disabled={rows === undefined || list.some(row => row.key === template.key) || list.length >= 32}
            onClick={() => add({ key:template.key,label:template.label,unit:template.unit ?? null,value:"",commercial:false,order:template.order })}><Plus className="mr-1 size-3"/>{template.label}</Button>)}
        </div>
        {rows === undefined && <p role="status" className="mt-3 rounded-md border p-3 text-sm">Este alta pendiente conserva el formato original enviado. Confirmala antes de modificar las características.</p>}
        {!canonical && rows !== undefined && <div className="mt-3 rounded-md border bg-muted/30 p-3 text-sm">
          <p>El ítem todavía conserva su detalle anterior. Podés preparar una estructura nueva o guardar sin cambiarlo.</p>
          <Button type="button" size="sm" variant="outline" className="mt-2" onClick={() => onChange({ ...form, characteristics_v2: [], legacy_characteristics_confirmed: !legacy })}>Preparar editor estructurado</Button>
        </div>}
        {canonical && list.length === 0 && <p className="mt-3 text-sm text-muted-foreground">Sin características. Agregá solo las que sean útiles.</p>}
        {canonical && list.length > 0 && <div className="mt-4 space-y-2" aria-label="Campos de características">
          {list.map((row, index) => <div key={row.key} className="rounded-md border p-3">
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,.6fr)]">
              <div className="min-w-0"><Label htmlFor={`attr-label-${row.key}`}>Campo</Label><Input id={`attr-label-${row.key}`} maxLength={80} value={row.label} onChange={e=>patch(row.key,{label:e.target.value})} placeholder="Ej.: Material"/></div>
              <div className="min-w-0"><Label htmlFor={`attr-value-${row.key}`}>Valor</Label><Input id={`attr-value-${row.key}`} maxLength={180} value={row.value} onChange={e=>patch(row.key,{value:e.target.value})} placeholder="Ej.: PVC"/></div>
              <div className="min-w-0"><Label htmlFor={`attr-unit-${row.key}`}>Unidad (opcional)</Label><Input id={`attr-unit-${row.key}`} maxLength={32} value={row.unit ?? ""} onChange={e=>patch(row.key,{unit:e.target.value || null})} placeholder="mm, pulg…"/></div>
            </div>
            <div className="mt-2 flex flex-wrap justify-between gap-2">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={row.commercial} onChange={e=>patch(row.key,{commercial:e.target.checked})}/> Incluir en comprobantes</label>
              <div className="flex gap-1">
                <Button type="button" size="icon" variant="ghost" className="size-9" disabled={index===0} onClick={()=>move(index,-1)} aria-label={`Subir ${row.label || "campo"}`}><ArrowUp className="size-4"/></Button>
                <Button type="button" size="icon" variant="ghost" className="size-9" disabled={index===list.length-1} onClick={()=>move(index,1)} aria-label={`Bajar ${row.label || "campo"}`}><ArrowDown className="size-4"/></Button>
                <Button type="button" size="icon" variant="ghost" className="size-9 text-destructive" onClick={()=>changeRows(list.filter(current=>current.key!==row.key))} aria-label={`Quitar ${row.label || "campo"}`}><Trash2 className="size-4"/></Button>
              </div>
            </div>
          </div>)}
        </div>}
      </div>
      {suggestions.length > 0 && rows !== undefined && <section className="rounded-lg border p-4 space-y-3">
        <div><h3 className="font-semibold">Sugerencias para revisar</h3><p className="text-sm text-muted-foreground">Se generan localmente desde texto existente. Ninguna sugerencia se confirma sola.</p></div>
        {suggestions.map((suggestion, index) => {
          const row = suggestion.characteristic, exists = list.some(current=>current.key===row.key);
          return <div key={`${row.key}-${index}`} className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
            <div className="min-w-0"><p className="break-words text-sm font-medium">{row.label}: {formatCharacteristicValue(row)}</p>
              <p className="break-words text-xs text-muted-foreground">Origen: {suggestion.evidence} · {suggestion.status==="review" ? "Significado por confirmar" : "Coincidencia encontrada"}</p></div>
            <Button type="button" size="sm" variant="outline" disabled={exists || list.length>=32} onClick={()=>add(row)}>{exists ? "Campo agregado" : "Agregar para revisar"}</Button>
          </div>;
        })}
      </section>}
      {legacy && <section className="rounded-lg border bg-muted/20 p-4 space-y-2">
        <h3 className="text-sm font-semibold">Datos anteriores · referencia</h3>
        {form.attributes && <p className="whitespace-pre-wrap break-words text-sm">{form.attributes}</p>}
        {form.structured_attributes && <dl className="divide-y text-sm">{Object.entries(legacyMap(form.structured_attributes)).map(([key,value])=>
          <div key={key} className="flex flex-wrap justify-between gap-2 py-1.5"><dt>{key}</dt><dd className="break-words text-muted-foreground">{value}</dd></div>)}</dl>}
        <p className="text-xs text-muted-foreground">Se conserva el original. Revisá cada valor y la vista previa; nunca se inventan campos para texto ambiguo.</p>
        {canonical && !form.legacy_characteristics_confirmed && <label className="flex items-start gap-2 rounded-md border bg-background p-3 text-sm">
          <input type="checkbox" checked={form.legacy_characteristics_confirmed} onChange={e=>onChange({...form,legacy_characteristics_confirmed:e.target.checked})}/>
          Confirmo que las características nuevas representan lo necesario y el resto debe conservarse solo como dato anterior.
        </label>}
        {canonical && <Button type="button" size="sm" variant="outline" onClick={()=>onChange({...form,characteristics_v2:null,legacy_characteristics_confirmed:false})}>Conservar solo formato anterior</Button>}
      </section>}
    </section>
    <aside className="min-w-0 space-y-4">
      <ItemCommercialPreview form={form} retainedSku={retainedSku}/>
      <section className="rounded-lg border p-4 space-y-2">
        <h3 className="font-semibold">Normalización del nombre</h3>
        {nameSuggestion.changed ? <>
          <p className="text-xs text-muted-foreground">Antes</p><p className="break-words text-sm">{nameSuggestion.original}</p>
          <p className="text-xs text-muted-foreground">Propuesta</p><p className="break-words font-medium">{nameSuggestion.suggested}</p>
          <p className="text-xs text-muted-foreground">{nameSuggestion.reason}</p>
          <Button type="button" variant="outline" size="sm" onClick={()=>onChange({...form,name:nameSuggestion.suggested})}>Aceptar sugerencia</Button>
        </> : <p className="text-sm text-muted-foreground">No hay cambios de texto sugeridos.</p>}
        <p className="text-xs text-muted-foreground">SKU, marca, modelo, códigos y unidades se conservan. Solo cambia el catálogo al guardar explícitamente.</p>
      </section>
      <p className="rounded-lg border p-3 text-sm text-muted-foreground">Los separadores se generan automáticamente, y no se necesita escribir barras verticales.</p>
    </aside>
  </div>;
}
