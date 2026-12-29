import { useRef, useState } from "react";
import { ConfirmDeleteDialog } from "@/components/common/ConfirmDeleteDialog";
import { ChevronDown } from "lucide-react";
import { EntityDialog } from "@/components/common/EntityDialog";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { SupplierFormState } from "@/features/suppliers/types";

export function SupplierFormDialog(props: {
  open: boolean;
  editingName?: string | null;
  form: SupplierFormState;
  showAdvanced: boolean;
  isSaving: boolean;
  onOpenChange: (open: boolean) => void;
  onShowAdvancedChange: (open: boolean) => void;
  onFormChange: (form: SupplierFormState) => void;
  onSubmit: () => void;
}) {
  const {
    open,
    editingName,
    form,
    showAdvanced,
    isSaving,
    onOpenChange,
    onShowAdvancedChange,
    onFormChange,
    onSubmit,
  } = props;

  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const baseline = useRef({ open: false, snapshot: "" });
  if (open && !baseline.current.open) baseline.current.snapshot = JSON.stringify(form);
  baseline.current.open = open;
  const requestClose = (next: boolean) => {
    if (next) { onOpenChange(true); return; }
    if (isSaving) return;
    if (baseline.current.snapshot !== JSON.stringify(form)) setConfirmDiscard(true);
    else onOpenChange(false);
  };
  return (
    <><EntityDialog
      open={open}
      onOpenChange={requestClose}
      title={editingName ? "Editar proveedor" : "Nuevo proveedor"}
    >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!isSaving && form.name.trim()) onSubmit();
          }}
          className="space-y-4"
        >
          <div className="space-y-2">
            <Label htmlFor="supplier-1">Nombre *</Label>
            <Input id="supplier-1"
              value={form.name}
              onChange={(event) => onFormChange({ ...form, name: event.target.value })}
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="supplier-2">Razón social</Label>
            <Input id="supplier-2" value={form.legal_name} onChange={(event) => onFormChange({ ...form, legal_name: event.target.value })} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="supplier-3">CUIT</Label>
            <Input id="supplier-3"
              inputMode="numeric"
              value={form.tax_id}
              onChange={(event) => onFormChange({ ...form, tax_id: event.target.value })}
              placeholder="11 dígitos, sin guiones"
              pattern="[0-9\- ]{11,13}"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="supplier-4">WhatsApp (opcional)</Label>
            <Input id="supplier-4"
              value={form.whatsapp}
              onChange={(event) => onFormChange({ ...form, whatsapp: event.target.value })}
              placeholder="2991234567 o +542991234567"
            />
          </div>
          <Collapsible open={showAdvanced} onOpenChange={onShowAdvancedChange}>
            <CollapsibleTrigger asChild>
              <Button type="button" variant="ghost" className="px-0 text-muted-foreground">
                Campos avanzados <ChevronDown className="ml-2 h-4 w-4" />
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="space-y-4 pt-2">
              <div className="space-y-2">
                <Label htmlFor="supplier-5">Contacto</Label>
                <Input id="supplier-5"
                  value={form.contact_name}
                  onChange={(event) => onFormChange({ ...form, contact_name: event.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="supplier-6">Teléfono</Label>
                <Input id="supplier-6"
                  value={form.phone}
                  onChange={(event) => onFormChange({ ...form, phone: event.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="supplier-7">Email</Label>
                <Input id="supplier-7"
                  type="email"
                  value={form.email}
                  onChange={(event) => onFormChange({ ...form, email: event.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="supplier-8">Dirección</Label>
                <Input id="supplier-8"
                  value={form.address}
                  onChange={(event) => onFormChange({ ...form, address: event.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="supplier-9">Notas</Label>
                <Input id="supplier-9"
                  value={form.notes}
                  onChange={(event) => onFormChange({ ...form, notes: event.target.value })}
                />
              </div>
            </CollapsibleContent>
          </Collapsible>
          <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => requestClose(false)} disabled={isSaving}>Cancelar</Button>
            <Button type="submit" disabled={isSaving || !form.name.trim()}>
              {isSaving ? "Guardando..." : "Guardar"}
            </Button>
          </div>
        </form>
    </EntityDialog><ConfirmDeleteDialog open={open && confirmDiscard} onOpenChange={setConfirmDiscard} title="¿Descartar cambios?" description="Los datos modificados no se guardaron." confirmLabel="Descartar" cancelLabel="Seguir editando" onConfirm={() => { setConfirmDiscard(false); onOpenChange(false); }} /></>
  );
}
