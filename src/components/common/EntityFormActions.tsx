import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";

/** Form-associated actions live in the fixed EntityDialog footer, not the scrolling body. */
export function EntityFormActions({ formId, onCancel, label = "Guardar", isSaving = false, disabled = false, cancelDisabled = false, showRequired = false, uxControl }: {
  formId: string;
  onCancel: () => void;
  label?: string;
  isSaving?: boolean;
  disabled?: boolean;
  cancelDisabled?: boolean;
  showRequired?: boolean;
  uxControl?: string;
}) {
  return <>
    {showRequired && <span className="mr-auto hidden text-xs text-muted-foreground sm:block">* Campo obligatorio</span>}
    <Button type="button" variant="outline" disabled={isSaving || cancelDisabled} onClick={onCancel}>Cancelar</Button>
    <Button data-ux-control={uxControl} type="submit" form={formId} disabled={isSaving || disabled}>
      {isSaving && <Loader2 aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />}
      {isSaving ? "Guardando…" : label}
    </Button>
  </>;
}
