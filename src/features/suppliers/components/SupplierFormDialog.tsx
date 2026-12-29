import { useId } from "react";
import { UnsavedChangesDialog } from "@/components/common/UnsavedChangesDialog";
import { useDialogDiscardGuard } from "@/hooks/use-dialog-discard-guard";
import { EntityFormActions } from "@/components/common/EntityFormActions";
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

  const formId = useId();
  const guard = useDialogDiscardGuard({ open, snapshot: JSON.stringify(form), busy: isSaving, onClose: () => onOpenChange(false) });
  const requestClose = (next: boolean) => { if (next) onOpenChange(true); else guard.requestClose(); };
  return (
    <><EntityDialog
      open={open}
      onOpenChange={requestClose}
      title={editingName ? "Editar proveedor" : "Nuevo proveedor"}
      busy={isSaving} mobileFullScreen
      footer={<EntityFormActions formId={formId} onCancel={guard.requestClose} isSaving={isSaving} disabled={!form.name.trim()} showRequired />}
    >
        <form id={formId}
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
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1"><Label htmlFor="supplier-vat">IVA del proveedor (%)</Label><Input id="supplier-vat" type="number" min={0} max={100} step="any" value={form.vat_rate ?? ""} onChange={event=>onFormChange({...form,vat_rate:event.target.value})} /></div>
                <div className="space-y-1"><Label htmlFor="supplier-freight">Flete sobre neto (%)</Label><Input id="supplier-freight" type="number" min={0} max={100} step="any" value={form.freight_rate ?? ""} onChange={event=>onFormChange({...form,freight_rate:event.target.value})} /></div>
              </div>
              <p className="text-xs text-muted-foreground">La orden conserva estos porcentajes al crear el borrador. No se recalculan órdenes anteriores.</p>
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
          </form>
    </EntityDialog><UnsavedChangesDialog open={guard.confirmOpen} onOpenChange={guard.setConfirmOpen} onDiscard={guard.discard} /></>
  );
}
