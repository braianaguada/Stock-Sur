import { useRef, useState } from "react";
import { ConfirmDeleteDialog } from "@/components/common/ConfirmDeleteDialog";
import { EntityDialog } from "@/components/common/EntityDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2 } from "lucide-react";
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
    <><EntityDialog open={open} onOpenChange={requestClose} title={editingTechnician ? "Editar tecnico" : "Nuevo tecnico"}>
      <form onSubmit={(e) => { e.preventDefault(); if (!isSaving && form.name.trim()) onSubmit(); }} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="tech-1">Nombre *</Label>
          <Input id="tech-1" value={form.name} onChange={(e) => onFormChange({ ...form, name: e.target.value })} required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="tech-2">Telefono</Label>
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
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => requestClose(false)} disabled={isSaving}>Cancelar</Button>
          <Button type="submit" disabled={isSaving || !form.name.trim()}>
            {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            {isSaving ? "Guardando..." : "Guardar"}
          </Button>
        </div>
      </form>
    </EntityDialog><ConfirmDeleteDialog open={open && confirmDiscard} onOpenChange={setConfirmDiscard} title="¿Descartar cambios?" description="Los datos modificados no se guardaron." confirmLabel="Descartar" cancelLabel="Seguir editando" onConfirm={() => { setConfirmDiscard(false); onOpenChange(false); }} /></>
  );
}

