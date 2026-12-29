import { EntityDialog } from "@/components/common/EntityDialog";
import { useId } from "react";
import { EntityFormActions } from "@/components/common/EntityFormActions";
import { UnsavedChangesDialog } from "@/components/common/UnsavedChangesDialog";
import { useDialogDiscardGuard } from "@/hooks/use-dialog-discard-guard";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { PriceListFormState } from "@/features/price-lists/types";

type PriceListCreateDialogProps = {
  open: boolean;
  form: PriceListFormState;
  isSaving: boolean;
  onOpenChange: (open: boolean) => void;
  onFormChange: (updater: (prev: PriceListFormState) => PriceListFormState) => void;
  onSubmit: () => void;
};

export function PriceListCreateDialog({
  open,
  form,
  isSaving,
  onOpenChange,
  onFormChange,
  onSubmit,
}: PriceListCreateDialogProps) {
  const formId = useId();
  const guard = useDialogDiscardGuard({ open, snapshot: JSON.stringify(form), busy: isSaving, onClose: () => onOpenChange(false) });
  return (
    <>
    <EntityDialog
      open={open}
      onOpenChange={next => { if (next) onOpenChange(true); else guard.requestClose(); }}
      busy={isSaving}
      footer={<EntityFormActions formId={formId} onCancel={guard.requestClose} isSaving={isSaving} label="Crear lista" showRequired />}
      title="Nueva lista"
      contentClassName="sm:max-w-xl"
    >
      <form id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          if (!isSaving) onSubmit();
        }}
        className="space-y-4"
      >
        <div className="space-y-2">
          <Label htmlFor="list-name">Nombre *</Label>
          <Input id="list-name" value={form.name} onChange={(event) => onFormChange((prev) => ({ ...prev, name: event.target.value }))} required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="list-description">Descripción</Label>
          <Textarea id="list-description" value={form.description} onChange={(event) => onFormChange((prev) => ({ ...prev, description: event.target.value }))} />
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-2">
            <Label htmlFor="list-flete_pct">Flete %</Label>
            <Input id="list-flete_pct" type="number" min={0} step="any" value={form.flete_pct} onChange={(event) => onFormChange((prev) => ({ ...prev, flete_pct: event.target.value }))} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="list-utilidad_pct">Recargo sobre costo %</Label>
            <Input id="list-utilidad_pct" type="number" min={0} step="any" value={form.utilidad_pct} onChange={(event) => onFormChange((prev) => ({ ...prev, utilidad_pct: event.target.value }))} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="list-impuesto_pct">IVA %</Label>
            <Input id="list-impuesto_pct" type="number" min={0} step="any" value={form.impuesto_pct} onChange={(event) => onFormChange((prev) => ({ ...prev, impuesto_pct: event.target.value }))} />
          </div>
        </div>
        <p className="text-sm text-muted-foreground">Al crear la lista, el sistema calcula los precios de los productos activos según estos porcentajes.</p>
      </form>
    </EntityDialog>
    <UnsavedChangesDialog open={guard.confirmOpen} onOpenChange={guard.setConfirmOpen} onDiscard={guard.discard} />
    </>
  );
}
