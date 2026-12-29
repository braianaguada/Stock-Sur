import { useId, type ReactNode } from "react";
import { SlidersHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export function ListFilterDialog({ open, onOpenChange, count, children, onApply, onClear, applyDisabled }: {
  open: boolean; onOpenChange: (open: boolean) => void; count: number; children: ReactNode; onApply: () => void; onClear: () => void; applyDisabled?: boolean;
}) {
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogTrigger asChild>
      <Button type="button" variant="outline" className="h-11 shrink-0 md:h-9" aria-label={`Filtros${count ? ` (${count} activos)` : ""}`}>
        <SlidersHorizontal aria-hidden="true" /> Filtros{count ? ` (${count})` : ""}
      </Button>
    </DialogTrigger>
    <DialogContent variant="quick" className="flex max-h-[90dvh] flex-col gap-4">
      <DialogHeader><DialogTitle>Filtros</DialogTitle><DialogDescription>Elegí los criterios y aplicalos al listado.</DialogDescription></DialogHeader>
      <DialogBody className="space-y-4 px-1 pb-1">{children}</DialogBody>
      <DialogFooter className="shrink-0 border-t pt-3 sm:justify-between">
        <Button type="button" variant="ghost" onClick={onClear}>Limpiar</Button>
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button type="button" disabled={applyDisabled} onClick={onApply}>Aplicar filtros</Button>
        </div>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

export function FilterChip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return <button type="button" onClick={onRemove} aria-label={`Quitar filtro: ${label}`} data-ui-filter-chip className="filter-chip inline-flex min-h-11 max-w-full flex-wrap items-center gap-1.5 rounded-[7px] px-2 text-xs font-semibold leading-4 text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-8">
    <span className="min-w-0 break-words">{label}</span><X className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
  </button>;
}

export function DateRangeFields({ label = "Fecha", from, to, onFromChange, onToChange, className }: { label?: string; from: string; to: string; onFromChange: (value: string) => void; onToChange: (value: string) => void; className?: string }) {
  const id = useId();
  const invalid = Boolean(from && to && from > to);
  return <fieldset className={cn("min-w-0 space-y-1.5", className)}>
    <legend className="text-xs font-medium text-muted-foreground">{label}</legend>
    <div className="grid min-w-0 grid-cols-2 gap-2">
      <div className="min-w-0 space-y-1"><Label htmlFor={`${id}-from`} className="text-xs">Desde</Label><Input id={`${id}-from`} className="min-w-0 px-2" type="date" value={from} max={to || undefined} aria-invalid={invalid} aria-describedby={invalid ? `${id}-error` : undefined} onChange={(e) => onFromChange(e.target.value)} /></div>
      <div className="min-w-0 space-y-1"><Label htmlFor={`${id}-to`} className="text-xs">Hasta</Label><Input id={`${id}-to`} className="min-w-0 px-2" type="date" value={to} min={from || undefined} aria-invalid={invalid} aria-describedby={invalid ? `${id}-error` : undefined} onChange={(e) => onToChange(e.target.value)} /></div>
    </div>
    {invalid ? <p id={`${id}-error`} role="alert" className="text-xs text-destructive">La fecha desde debe ser anterior o igual a la fecha hasta.</p> : null}
  </fieldset>;
}
