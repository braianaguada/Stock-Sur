import { FormEvent, useEffect, useId, useState } from "react";
import { EntityDialog } from "@/components/common/EntityDialog";
import { EntityFormActions } from "@/components/common/EntityFormActions";
import { UnsavedChangesDialog } from "@/components/common/UnsavedChangesDialog";
import { useDialogDiscardGuard } from "@/hooks/use-dialog-discard-guard";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { normalizeCompanyIdentity, normalizeCompanySlug } from "@/features/users/utils";

export function CreateCompanyDialog(props: {
  open: boolean;
  isCreating: boolean;
  onOpenChange: (open: boolean) => void;
  onCreate: (values: { name: string; slug: string }) => void;
}) {
  const { open, isCreating, onOpenChange, onCreate } = props;
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugWasEdited, setSlugWasEdited] = useState(false);

  useEffect(() => {
    if (!open) {
      setName("");
      setSlug("");
      setSlugWasEdited(false);
    }
  }, [open]);

  const formId = useId();
  const guard = useDialogDiscardGuard({ open, snapshot: JSON.stringify({name,slug}), busy: isCreating, onClose: () => onOpenChange(false) });
  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!isCreating && name.trim() && slug.trim()) onCreate(normalizeCompanyIdentity({ name, slug }));
  };

  return (
    <>
      <EntityDialog open={open} onOpenChange={next => { if (next) onOpenChange(true); else guard.requestClose(); }}
        title="Nueva empresa"
        description="Se creará vacía y aislada. Luego podrás asignarle usuarios desde este panel."
        busy={isCreating}
        footer={<EntityFormActions formId={formId} onCancel={guard.requestClose} label="Crear empresa" isSaving={isCreating} disabled={!name.trim() || !slug.trim()} showRequired />}
      >
        <form id={formId} className="space-y-4" onSubmit={handleSubmit}>
          <div className="space-y-2">
            <Label htmlFor="company-name">Nombre *</Label>
            <Input
              id="company-name" required disabled={isCreating}
              value={name}
              onChange={(event) => {
                const nextName = event.target.value;
                setName(nextName);
                if (!slugWasEdited) setSlug(normalizeCompanySlug(nextName));
              }}
              placeholder="Ej: Sucursal Norte"
              autoFocus
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="company-slug">Identificador *</Label>
            <Input
              id="company-slug" required disabled={isCreating}
              value={slug}
              onChange={(event) => {
                setSlugWasEdited(true);
                setSlug(normalizeCompanySlug(event.target.value));
              }}
              placeholder="sucursal-norte"
            />
            <p className="text-xs text-muted-foreground">
              Debe ser único. Solo admite letras minúsculas, números y guiones.
            </p>
          </div>

        </form>
      </EntityDialog>
      <UnsavedChangesDialog open={guard.confirmOpen} onOpenChange={guard.setConfirmOpen} onDiscard={guard.discard} />
    </>
  );
}
