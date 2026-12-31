import { useState, type ReactNode } from "react";
import { ClearableSearchInput } from "@/components/common/ClearableSearchInput";
import { FilterChip, ListFilterDialog } from "@/components/common/ListFilterDialog";
import { FilterToolbar } from "@/components/ui/page";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";

type Criteria = { status: "active" | "inactive" | "all"; stock: "all" | "in_stock" | "no_stock"; category: string; supplier: string };
const defaults: Criteria = { status: "active", stock: "all", category: "all", supplier: "all" };
const states = { active: "Activos", inactive: "Inactivos", all: "Todos los estados" };
const stocks = { all: "Todo el stock", in_stock: "Con stock", no_stock: "Sin stock" };
export function ItemsListFilters({ search, onSearchChange, criteria, onChange, categories, suppliers, children }: { search: string; onSearchChange: (search: string) => void; criteria: Criteria; onChange: (criteria: Criteria) => void; categories: string[]; suppliers: string[]; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(criteria);
  const chips = [
    criteria.status !== defaults.status ? { label: states[criteria.status], next: { ...criteria, status: defaults.status } } : null,
    criteria.stock !== "all" ? { label: stocks[criteria.stock], next: { ...criteria, stock: defaults.stock } } : null,
    criteria.category !== "all" ? { label: `Categoría: ${criteria.category}`, next: { ...criteria, category: "all" } } : null,
    criteria.supplier !== "all" ? { label: `Proveedor: ${criteria.supplier}`, next: { ...criteria, supplier: "all" } } : null,
  ].filter((chip) => chip !== null);
  return <div className="space-y-2">
    <FilterToolbar className="[&&]:flex-row [&&]:flex-wrap [&&]:items-center">
      <div className="min-w-[min(100%,10rem)] flex-1"><ClearableSearchInput aria-label="Buscar ítems" placeholder="SKU o producto" title="Buscar por SKU, producto o marca" value={search} onValueChange={onSearchChange} /></div>
      <div className="hidden min-w-36 lg:block"><Select value={criteria.status} onValueChange={(value) => onChange({ ...criteria, status: value as Criteria["status"] })}><SelectTrigger aria-label="Filtrar por estado"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(states).map(([value,label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></div>
      <div className="hidden min-w-36 lg:block"><Select value={criteria.stock} onValueChange={(value) => onChange({ ...criteria, stock: value as Criteria["stock"] })}><SelectTrigger aria-label="Filtrar por stock"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(stocks).map(([value,label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></div>
      <ListFilterDialog count={chips.length} open={open} onOpenChange={(next) => { if(next) setDraft(criteria); setOpen(next); }} onClear={() => setDraft(defaults)} onApply={() => { onChange(draft); setOpen(false); }}>
        <div className="space-y-1.5"><Label htmlFor="items-filter-status">Estado</Label><Select value={draft.status} onValueChange={(value) => setDraft({ ...draft, status: value as Criteria["status"] })}><SelectTrigger id="items-filter-status"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(states).map(([value,label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-1.5"><Label htmlFor="items-filter-stock">Stock</Label><Select value={draft.stock} onValueChange={(value) => setDraft({ ...draft, stock: value as Criteria["stock"] })}><SelectTrigger id="items-filter-stock"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(stocks).map(([value,label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-1.5"><Label htmlFor="items-filter-category">Categoría</Label><Select value={draft.category} onValueChange={(value) => setDraft({ ...draft, category: value })}><SelectTrigger id="items-filter-category"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Todas las categorías</SelectItem>{categories.map((value) => <SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent></Select></div>
        {suppliers.length > 0 || draft.supplier !== "all" ? <div className="space-y-1.5"><Label htmlFor="items-filter-supplier">Proveedor</Label><Select value={draft.supplier} onValueChange={(value) => setDraft({ ...draft, supplier: value })}><SelectTrigger id="items-filter-supplier"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Todos los proveedores</SelectItem>{suppliers.map((value) => <SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent></Select></div> : null}
      </ListFilterDialog>
      {children}
    </FilterToolbar>
    {chips.length || search.trim() ? <div className="flex flex-wrap items-center gap-1.5" aria-label="Filtros activos">{chips.map((chip) => <FilterChip key={chip.label} label={chip.label} onRemove={() => onChange(chip.next)} />)}<Button type="button" variant="ghost" size="sm" className="h-11 md:h-8" onClick={() => { onSearchChange(""); onChange(defaults); }}>Limpiar filtros</Button></div> : null}
  </div>;
}
