import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { ClearableSearchInput } from "@/components/common/ClearableSearchInput";
import { DateRangeFields, FilterChip, ListFilterDialog } from "@/components/common/ListFilterDialog";
import { Label } from "@/components/ui/label";
import { FilterToolbar } from "@/components/ui/page";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatBusinessDate } from "@/lib/formatters";
import type { DocStatus, DocType } from "@/features/documents/types";

export type DocumentListCriteria = { type: DocType | "ALL"; status: DocStatus | "ALL"; customer: string; technician: string; from: string; to: string };
const defaults: DocumentListCriteria = { type: "ALL", status: "ALL", customer: "ALL", technician: "ALL", from: "", to: "" };
const types: Record<DocumentListCriteria["type"], string> = { ALL: "Todos los tipos", PRESUPUESTO: "Presupuestos", REMITO: "Remitos", REMITO_DEVOLUCION: "Devoluciones" };
const statuses: Record<DocumentListCriteria["status"], string> = { ALL: "Todos los estados", BORRADOR: "Borrador", ENVIADO: "Enviado", APROBADO: "Aprobado", RECHAZADO: "Rechazado", EMITIDO: "Emitido", ANULADO: "Anulado" };
type Option = { id: string; name: string; cuit?: string | null };
function permittedStatuses(type:DocumentListCriteria["type"]): readonly DocumentListCriteria["status"][] {
  if(type==="PRESUPUESTO") return ["ALL","BORRADOR","ENVIADO","APROBADO","RECHAZADO","ANULADO"] as const;
  if(type==="ALL") return Object.keys(statuses) as DocumentListCriteria["status"][];
  return ["ALL","BORRADOR","EMITIDO","ANULADO"] as const;
}
function selectDocumentType(criteria:DocumentListCriteria,type:DocumentListCriteria["type"]):DocumentListCriteria {
  return {...criteria,type,status:permittedStatuses(type).includes(criteria.status) ? criteria.status : "ALL"};
}

export function DocumentsListFilters({ search, onSearchChange, criteria, onChange, customers, technicians }: { search: string; onSearchChange: (value: string) => void; criteria: DocumentListCriteria; onChange: (criteria: DocumentListCriteria) => void; customers: Option[]; technicians: Option[] }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(criteria);
  const [customerTerm,setCustomerTerm]=useState("");
  const customerMatches=useMemo(()=>{
    const normalized=customerTerm.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"");
    const digits=normalized.replace(/[^0-9]/g,"");
    const result=customers.filter(c=>!normalized||c.name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").includes(normalized)||(/^[0-9 .-]+$/.test(normalized)&&digits.length>0&&(c.cuit??"").replace(/[^0-9]/g,"").includes(digits))).slice(0,100);
    const selected=customers.find(c=>c.id===draft.customer);
    if(selected&&!result.some(c=>c.id===selected.id))result.unshift(selected);
    return result;
  },[customers,customerTerm,draft.customer]);
  useEffect(()=>{if(!permittedStatuses(criteria.type).includes(criteria.status))onChange({...criteria,status:"ALL"});},[criteria,onChange]);
  const openChange = (next: boolean) => { if (next) {setDraft(criteria);setCustomerTerm("");} setOpen(next); };
  const chips = [
    criteria.type !== "ALL" ? { label: types[criteria.type], next: { ...criteria, type: "ALL" as const } } : null,
    criteria.status !== "ALL" ? { label: `Estado: ${statuses[criteria.status]}`, next: { ...criteria, status: "ALL" as const } } : null,
    criteria.customer !== "ALL" ? { label: `Cliente: ${customers.find((x) => x.id === criteria.customer)?.name ?? "seleccionado"}`, next: { ...criteria, customer: "ALL" } } : null,
    criteria.technician !== "ALL" ? { label: `Técnico: ${technicians.find((x) => x.id === criteria.technician)?.name ?? "seleccionado"}`, next: { ...criteria, technician: "ALL" } } : null,
    criteria.from || criteria.to ? { label: `Fecha: ${criteria.from ? formatBusinessDate(criteria.from) : "—"} – ${criteria.to ? formatBusinessDate(criteria.to) : "—"}`, next: { ...criteria, from: "", to: "" } } : null,
  ].filter((chip) => chip !== null);
  const invalid = Boolean(draft.from && draft.to && draft.from > draft.to);
  return <div className="space-y-2">
    <FilterToolbar className="[&&]:flex-row [&&]:flex-wrap [&&]:items-center">
      <div className="min-w-[min(100%,10rem)] flex-1"><ClearableSearchInput aria-label="Buscar documentos" placeholder="Buscar número, cliente, CUIT o producto…" maxLength={300} value={search} onValueChange={onSearchChange} /></div>
      <div className="hidden min-w-40 md:block"><Select value={criteria.type} onValueChange={(value) => onChange(selectDocumentType(criteria, value as DocumentListCriteria["type"]))}>
        <SelectTrigger aria-label="Tipo de documento"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(types).map(([value,label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
      </Select></div>
      <div className="hidden min-w-40 lg:block"><Select value={criteria.status} onValueChange={status=>onChange({...criteria,status:status as DocumentListCriteria["status"]})}><SelectTrigger aria-label="Estado del documento"><SelectValue/></SelectTrigger><SelectContent>{permittedStatuses(criteria.type).map(value=><SelectItem key={value} value={value}>{statuses[value as DocumentListCriteria["status"]]}</SelectItem>)}</SelectContent></Select></div>
      <ListFilterDialog open={open} onOpenChange={openChange} count={chips.length} applyDisabled={invalid} onClear={() => setDraft(defaults)} onApply={() => { if (!invalid) { onChange(draft); setOpen(false); } }}>
        <div className="space-y-1.5"><Label htmlFor="document-filter-type">Tipo</Label><Select value={draft.type} onValueChange={(value) => setDraft(selectDocumentType(draft, value as DocumentListCriteria["type"]))}><SelectTrigger id="document-filter-type"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(types).map(([value,label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-1.5"><Label htmlFor="document-filter-status">Estado</Label><Select value={draft.status} onValueChange={(value) => setDraft({ ...draft, status: value as DocumentListCriteria["status"] })}><SelectTrigger id="document-filter-status"><SelectValue /></SelectTrigger><SelectContent>{permittedStatuses(draft.type).map(value => <SelectItem key={value} value={value}>{statuses[value as DocumentListCriteria["status"]]}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-1.5"><Label htmlFor="document-filter-customer">Cliente</Label>{customers.length>25?<ClearableSearchInput aria-label="Buscar cliente del filtro" placeholder="Nombre o CUIT" value={customerTerm} onValueChange={setCustomerTerm}/>:null}<Select value={draft.customer} onValueChange={(value) => setDraft({ ...draft, customer: value })}><SelectTrigger id="document-filter-customer"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="ALL">Todos los clientes</SelectItem>{customerMatches.map((entry) => <SelectItem key={entry.id} value={entry.id}>{entry.name}{entry.cuit?` · ${entry.cuit}`:""}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-1.5"><Label htmlFor="document-filter-technician">Técnico</Label><Select value={draft.technician} onValueChange={(value) => setDraft({ ...draft, technician: value })}><SelectTrigger id="document-filter-technician"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="ALL">Todos los técnicos</SelectItem>{technicians.map((entry) => <SelectItem key={entry.id} value={entry.id}>{entry.name}</SelectItem>)}</SelectContent></Select></div>
        <DateRangeFields label="Fecha del documento" from={draft.from} to={draft.to} onFromChange={(from) => setDraft({ ...draft, from })} onToChange={(to) => setDraft({ ...draft, to })} />
      </ListFilterDialog>
    </FilterToolbar>
    {chips.length || search.trim() ? <div className="flex flex-wrap items-center gap-1.5" aria-label="Filtros activos">
      {chips.map((chip) => <FilterChip key={chip.label} label={chip.label} onRemove={() => onChange(chip.next)} />)}
      <Button type="button" variant="ghost" size="sm" className="h-11 md:h-8" onClick={() => { onSearchChange(""); onChange(defaults); }}>Limpiar filtros</Button>
    </div> : null}
  </div>;
}
