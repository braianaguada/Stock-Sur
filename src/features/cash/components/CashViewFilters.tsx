import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CASH_EXPENSE_CATEGORY_LABEL, CASH_EXPENSE_KIND_LABEL, PAYMENT_LABEL, STATUS_LABEL } from "../constants";
import type { SituationFilter } from "../types";
import { EMPTY_EXPENSE_FILTERS, EMPTY_MOVEMENT_FILTERS, EMPTY_HISTORY_FILTERS, type ExpenseFilters, type MovementFilters, type HistoryFilters } from "../lib/view-filters";
import type { ReactNode } from "react";

type Option = [string,string];
function Criterion({label,value,options,onChange}:{label:string;value:string;options:Option[];onChange:(value:string)=>void}) {
  return <div className="min-w-0 space-y-1"><Label className="text-xs">{label}</Label><Select value={value} onValueChange={onChange}><SelectTrigger aria-label={label} className="w-full min-w-0"><SelectValue/></SelectTrigger><SelectContent>{options.map(([value,label])=><SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></div>;
}
function Toolbar({children,onClear}:{children:ReactNode;onClear:()=>void}) {return <div className="grid min-w-0 grid-cols-2 items-end gap-2 px-4 pb-4 lg:grid-cols-[minmax(180px,2fr)_repeat(4,minmax(110px,1fr))_auto]">{children}<Button type="button" variant="ghost" onClick={onClear} className="justify-self-start text-xs">Limpiar filtros</Button></div>}
export function MovementFilterBar({filters,onChange,situation,onSituationChange}:{filters:MovementFilters;onChange:(f:MovementFilters)=>void;situation:SituationFilter;onSituationChange:(s:SituationFilter)=>void}) {
  return <Toolbar onClear={()=>{onChange(EMPTY_MOVEMENT_FILTERS);onSituationChange("TODAS")}}>
    <div className="col-span-2 min-w-0 space-y-1 lg:col-span-1"><Label htmlFor="cash-movement-search" className="text-xs">Buscar</Label><Input id="cash-movement-search" placeholder="Comprobante, cliente o importe" value={filters.search} onChange={e=>onChange({...filters,search:e.target.value})}/></div>
    <Criterion label="Medio" value={filters.payment} options={[["ALL","Todos"],...Object.entries(PAYMENT_LABEL).filter(([code])=>code!=="EFECTIVO"),["UNATTRIBUTED","Sin medio atribuido"]]} onChange={payment=>onChange({...filters,payment})}/>
    <Criterion label="Estado" value={filters.status} options={[["ALL","Todos"],...Object.entries(STATUS_LABEL)]} onChange={status=>onChange({...filters,status})}/>
    <Criterion label="Tipo" value={filters.kind} options={[["ALL","Todos"],["SALE","Venta"],["ADJUSTMENT","Devolución"]]} onChange={kind=>onChange({...filters,kind})}/>
    <Criterion label="Situación" value={situation} options={[["TODAS","Todas"],["PENDIENTE_CIERRE","Pendiente de cierre"],["EN_CAJA_CERRADA","En caja cerrada"],["POST_CIERRE","Post-cierre"],["ANULADA","Anuladas"]]} onChange={v=>onSituationChange(v as SituationFilter)}/>
  </Toolbar>;
}
export function ExpenseFilterBar({filters,onChange}:{filters:ExpenseFilters;onChange:(f:ExpenseFilters)=>void}) {return <Toolbar onClear={()=>onChange(EMPTY_EXPENSE_FILTERS)}>
    <div className="col-span-2 min-w-0 space-y-1 lg:col-span-1"><Label htmlFor="cash-expense-search" className="text-xs">Buscar</Label><Input id="cash-expense-search" value={filters.search} onChange={e=>onChange({...filters,search:e.target.value})} placeholder="Concepto o comprobante"/></div>
    <Criterion label="Categoría" value={filters.category} options={[["ALL","Todas"],...Object.entries(CASH_EXPENSE_CATEGORY_LABEL)]} onChange={category=>onChange({...filters,category})}/>
    <Criterion label="Medio" value={filters.medium} options={[["ALL","Todos"],...Object.entries(CASH_EXPENSE_KIND_LABEL)]} onChange={medium=>onChange({...filters,medium})}/>
    <Criterion label="Estado" value={filters.status} options={[["ALL","Todos"],["ACTIVE","Registrados"],["CANCELLED","Anulados"]]} onChange={status=>onChange({...filters,status})}/>
  </Toolbar>}
export function HistoryFilterBar({filters,onChange}:{filters:HistoryFilters;onChange:(f:HistoryFilters)=>void}) {return <Toolbar onClear={()=>onChange(EMPTY_HISTORY_FILTERS)}>
    <div className="space-y-1"><Label htmlFor="cash-history-from" className="text-xs">Desde</Label><Input id="cash-history-from" type="date" value={filters.from} onChange={e=>onChange({...filters,from:e.target.value})}/></div>
    <div className="space-y-1"><Label htmlFor="cash-history-to" className="text-xs">Hasta</Label><Input id="cash-history-to" type="date" value={filters.to} onChange={e=>onChange({...filters,to:e.target.value})}/></div>
    <Criterion label="Estado" value={filters.status} options={[["ALL","Todos"],["ABIERTO","Abierto"],["CERRADO","Cerrado"]]} onChange={status=>onChange({...filters,status})}/>
    <Criterion label="Conteo" value={filters.counted} options={[["ALL","Todos"],["COUNTED","Con conteo"],["UNCOUNTED","Sin conteo"]]} onChange={counted=>onChange({...filters,counted})}/>
  </Toolbar>}
