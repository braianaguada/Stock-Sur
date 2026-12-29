import { Button } from "@/components/ui/button";
import type { DocumentVatDisplay } from "../lib/presentation";

export function DocumentVatDisplayButton({ value, onChange, disabled = false }: {
  value: DocumentVatDisplay;
  onChange: (value: DocumentVatDisplay) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-col items-start gap-1">
      <Button type="button" variant="outline" size="sm" className="h-9"
        disabled={disabled}
        onClick={() => onChange(value === "compact" ? "detailed" : "compact")}>
        {value === "compact" ? "Mostrar desglose de IVA" : "Ocultar desglose de IVA"}
      </Button>
      <p className="text-xs text-muted-foreground">Solo cambia la presentación. El precio final no cambia.</p>
    </div>
  );
}
