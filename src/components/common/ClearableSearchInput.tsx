import { Search, X } from "lucide-react";
import { useRef } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type ClearableSearchInputProps = Omit<React.ComponentProps<typeof Input>, "type" | "value" | "onChange"> & {
  value: string;
  onValueChange: (value: string) => void;
};

export function ClearableSearchInput({ value, onValueChange, className, disabled, readOnly, ...props }: ClearableSearchInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const clearable = Boolean(value) && !readOnly && !disabled;
  return (
    <div className="relative min-w-0 w-full">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      <Input ref={inputRef} type="text" value={value} disabled={disabled} readOnly={readOnly} onChange={(event) => onValueChange(event.target.value)} className={cn("h-11 pl-9 md:h-9", clearable && "pr-12 md:pr-10", className)} {...props} />
      {clearable ? <Button type="button" variant="ghost" size="icon" className="absolute right-0 top-1/2 h-11 w-11 md:right-1 md:h-8 md:w-8 -translate-y-1/2 text-muted-foreground hover:text-foreground" onClick={() => { onValueChange(""); inputRef.current?.focus(); }} aria-label="Limpiar búsqueda"><X className="h-4 w-4" /></Button> : null}
    </div>
  );
}
