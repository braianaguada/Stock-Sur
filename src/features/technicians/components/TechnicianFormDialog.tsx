import { useId } from "react";
import { UnsavedChangesDialog } from "@/components/common/UnsavedChangesDialog";
import { useDialogDiscardGuard } from "@/hooks/use-dialog-discard-guard";
import { EntityFormActions } from "@/components/common/EntityFormActions";
import { EntityDialog } from "@/components/common/EntityDialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Technician } from "../types";

export type TechnicianFormState = {
  name: string;
  phone: string;
  notes: string;
  is_active: boolean;
};

type Props = {
  open: boolean;
  editingTechnician: Technician | null;
  form: TechnicianFormState;
  isSaving: boolean;
  onOpenChange: (open: boolean) => void;
  onFormChange: (next: TechnicianFormState) => void;
  onSubmit: () => void;
};

export function TechnicianFormDialog({ open, editingTechnician, form, isSaving, onOpenChange, onFormChange, onSubmit }: Props) {
  const formId = useId();
  const guard = useDialogDiscardGuard({ open, snapshot: JSON.stringify(form), busy: isSaving, onClose: () => onOpenChange(false) });
  const requestClose = (next: boolean) => { if (next) onOpenChange(true); else guard.requestClose(); };
  return (
    <><EntityDialog open={open} onOpenChange={requestClose} title={editingTechnician ? "Editar técnico" : "Nuevo técnico"}
      busy={isSaving} footer={<EntityFormActions formId={formId} onCancel={guard.requestClose} isSaving={isSaving} disabled={!form.name.trim()} showRequired />}>
      <form id={formId} onSubmit={(e) => { e.preventDefault(); if (!isSaving && form.name.trim()) onSubmit(); }} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="tech-1">Nombre *</Label>
          <Input id="tech-1" value={form.name} onChange={(e) => onFormChange({ ...form, name: e.target.value })} required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="tech-2">Teléfono</Label>
          <Input id="tech-2" value={form.phone} onChange={(e) => onFormChange({ ...form, phone: e.target.value })} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="tech-3">Notas</Label>
          <Input id="tech-3" value={form.notes} onChange={(e) => onFormChange({ ...form, notes: e.target.value })} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="tech-status">Estado</Label>
          <Select value={form.is_active ? "active" : "inactive"} onValueChange={(value) => onFormChange({ ...form, is_active: value === "active" })}>
            <SelectTrigger id="tech-status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="active">Activo</SelectItem>
              <SelectItem value="inactive">Inactivo</SelectItem>
            </SelectContent>
          </Select>
        </div>
        </form>
    </EntityDialog><UnsavedChangesDialog open={guard.confirmOpen} onOpenChange={guard.setConfirmOpen} onDiscard={guard.discard} /></>
  );
}

