import { useId } from "react";
import { Plus, X } from "lucide-react";
import { EntityDialog } from "@/components/common/EntityDialog";
import { EntityFormActions } from "@/components/common/EntityFormActions";
import { RowActionButton } from "@/components/common/RowActions";
import { UnsavedChangesDialog } from "@/components/common/UnsavedChangesDialog";
import { useDialogDiscardGuard } from "@/hooks/use-dialog-discard-guard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { QuoteFormState, QuoteLine } from "@/features/quotes/types";

interface QuoteEditorDialogProps {
  customers: Array<{ id: string; name: string }>;
  form: QuoteFormState;
  isSaving: boolean;
  lines: QuoteLine[];
  open: boolean;
  onAddLine: () => void;
  onFormChange: (form: QuoteFormState) => void;
  onLineChange: (index: number, field: keyof QuoteLine, value: QuoteLine[keyof QuoteLine]) => void;
  onOpenChange: (open: boolean) => void;
  onRemoveLine: (index: number) => void;
  onSubmit: () => void;
}

export function QuoteEditorDialog({
  customers,
  form,
  isSaving,
  lines,
  open,
  onAddLine,
  onFormChange,
  onLineChange,
  onOpenChange,
  onRemoveLine,
  onSubmit,
}: QuoteEditorDialogProps) {
  const formId = useId();
  const guard = useDialogDiscardGuard({ open, snapshot: JSON.stringify([form, lines]), busy: isSaving, onClose: () => onOpenChange(false) });
  const columnLayout = "md:grid-cols-[minmax(0,2fr)_minmax(0,.7fr)_minmax(0,1fr)_minmax(0,1fr)_44px]";
  return (
    <>
    <EntityDialog
      open={open}
      onOpenChange={next => { if (next) onOpenChange(true); else guard.requestClose(); }}
      mobileFullScreen
      busy={isSaving}
      title="Nuevo presupuesto"
      contentClassName="sm:max-w-[860px]"
      footer={<EntityFormActions formId={formId} onCancel={guard.requestClose} isSaving={isSaving} label="Crear presupuesto" />}
    >
      <form id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          if (!isSaving) onSubmit();
        }}
        className="space-y-4"
      >
        <fieldset disabled={isSaving} className="min-w-0 space-y-4">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor={`${formId}-customer`}>Cliente registrado</Label>
            <Select
              value={form.customer_id}
              onValueChange={(value) => onFormChange({ ...form, customer_id: value === "__none__" ? "" : value })}
            >
              <SelectTrigger id={`${formId}-customer`}><SelectValue placeholder="Seleccionar (opcional)" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Sin seleccionar</SelectItem>
                {customers.map((customer) => (
                  <SelectItem key={customer.id} value={customer.id}>{customer.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor={`${formId}-name`}>Nombre del cliente</Label>
            <Input id={`${formId}-name`}
              value={form.customer_name}
              onChange={(event) => onFormChange({ ...form, customer_name: event.target.value })}
              placeholder="O escribí un nombre"
            />
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${formId}-notes`}>Notas</Label>
          <Textarea id={`${formId}-notes`} value={form.notes} onChange={(event) => onFormChange({ ...form, notes: event.target.value })} />
        </div>

        <section className="min-w-0 space-y-3" aria-label="Líneas del presupuesto">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Líneas</h3>
            <Button type="button" variant="outline" className="min-h-11 md:min-h-9 md:h-9" onClick={onAddLine}>
              <Plus className="h-4 w-4" /> Agregar línea
            </Button>
          </div>
          <div data-table-id="quote-editor-lines" data-table-pattern="editor" data-table-layout="editor-grid" className="min-w-0 rounded-md border border-border">
            <div aria-hidden="true" className={`hidden min-w-0 items-center gap-2 border-b bg-[hsl(var(--panel))] px-3 py-2 text-xs font-semibold text-muted-foreground md:grid ${columnLayout}`}>
              <span>Descripción</span><span className="text-right">Cantidad</span><span className="text-right">Precio unitario</span><span className="text-right">Importe</span><span className="text-right">Acción</span>
            </div>
            {lines.map((line, index) => (
              <div key={index} role="group" aria-label={`Línea ${index + 1}`} className={`grid min-w-0 grid-cols-2 items-end gap-2 border-b border-border/70 p-3 last:border-0 md:items-center ${columnLayout}`}>
                <div className="col-span-2 min-w-0 space-y-1 md:col-span-1">
                  <Label className="text-xs md:sr-only" htmlFor={`${formId}-description-${index}`}>Descripción {index + 1}</Label>
                  <Input id={`${formId}-description-${index}`} className="min-w-0" placeholder="Descripción" value={line.description} onChange={(event) => onLineChange(index, "description", event.target.value)} />
                </div>
                <div className="min-w-0 space-y-1">
                  <Label className="text-xs md:sr-only" htmlFor={`${formId}-quantity-${index}`}>Cantidad {index + 1}</Label>
                  <Input id={`${formId}-quantity-${index}`} className="min-w-0 text-right tabular-nums" type="number" step="any" placeholder="Cant." value={line.quantity} onChange={(event) => onLineChange(index, "quantity", parseFloat(event.target.value) || 0)} />
                </div>
                <div className="min-w-0 space-y-1">
                  <Label className="text-xs md:sr-only" htmlFor={`${formId}-price-${index}`}>Precio unitario {index + 1}</Label>
                  <Input id={`${formId}-price-${index}`} className="min-w-0 text-right tabular-nums" type="number" step="any" placeholder="Precio" value={line.unit_price} onChange={(event) => onLineChange(index, "unit_price", parseFloat(event.target.value) || 0)} />
                </div>
                <div className="min-w-0 space-y-1 text-left md:text-right">
                  <span className="block text-xs font-medium text-muted-foreground md:sr-only">Importe</span>
                  <span className="block break-words text-sm font-semibold tabular-nums">${(line.quantity * line.unit_price).toLocaleString("es-AR", { minimumFractionDigits: 2 })}</span>
                </div>
                <div className="flex min-w-0 justify-end">
                  {lines.length > 1 ? <RowActionButton label={`Quitar línea ${index + 1}`} tone="danger" onClick={() => onRemoveLine(index)}><X aria-hidden="true" className="h-4 w-4" /></RowActionButton> : null}
                </div>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted/30 p-3">
            <span className="text-sm font-semibold">Total</span>
            <span className="min-w-0 break-words text-lg font-bold tabular-nums">${lines.reduce((sum, line) => sum + line.quantity * line.unit_price, 0).toLocaleString("es-AR", { minimumFractionDigits: 2 })}</span>
          </div>
        </section>
        </fieldset>
      </form>
    </EntityDialog>
    <UnsavedChangesDialog open={guard.confirmOpen} onOpenChange={guard.setConfirmOpen} onDiscard={guard.discard} />
    </>
  );
}
