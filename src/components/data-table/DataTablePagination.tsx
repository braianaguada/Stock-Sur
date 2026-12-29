import { useId } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const singularLabels: Record<string, string> = {
  registros: "registro", movimientos: "movimiento", cierres: "cierre", productos: "producto",
  clientes: "cliente", documentos: "documento", ítems: "ítem", órdenes: "orden",
  ofertas: "oferta", presupuestos: "presupuesto", egresos: "egreso", ingresos: "ingreso", alertas: "alerta",
  proveedores: "proveedor", técnicos: "técnico",
};

type DataTablePaginationProps = {
  page: number;
  totalPages: number;
  totalItems: number;
  rangeStart: number;
  rangeEnd: number;
  pageSize?: number;
  pageSizeOptions?: readonly number[];
  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  itemLabel?: string;
};

export function DataTablePagination({
  page,
  totalPages,
  totalItems,
  rangeStart,
  rangeEnd,
  pageSize,
  pageSizeOptions,
  onPageChange,
  onPageSizeChange,
  itemLabel = "registros",
}: DataTablePaginationProps) {
  const pageSizeId = useId();
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-b-md border-t bg-card px-2 py-2 sm:px-3 md:flex-row md:flex-wrap md:items-center md:justify-between">
      <p className="text-xs tabular-nums text-muted-foreground" role="status">
        {rangeEnd < rangeStart || totalItems === 0 ? `0 ${itemLabel} visibles` : `${rangeStart}–${rangeEnd} de ${totalItems} ${totalItems === 1 ? singularLabels[itemLabel] ?? itemLabel : itemLabel}`}
      </p>
      <div className="flex flex-wrap items-center justify-between gap-1 sm:gap-2 sm:justify-end">
        {pageSize !== undefined && pageSizeOptions && onPageSizeChange ? (
          <div className="flex items-center gap-2">
            <Label htmlFor={pageSizeId} className="whitespace-nowrap text-xs text-muted-foreground">
              Por página
            </Label>
            <Select value={String(pageSize)} onValueChange={(value) => onPageSizeChange(Number(value))}>
              <SelectTrigger id={pageSizeId} className="h-11 w-[64px] md:h-9 md:w-[80px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {pageSizeOptions.map((option) => (
                  <SelectItem key={option} value={String(option)}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-11 w-11 md:h-9 md:w-9"
            aria-label="Página anterior"
            onClick={() => onPageChange(Math.max(1, page - 1))}
            disabled={page <= 1}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="min-w-[3.75rem] text-center text-xs tabular-nums text-muted-foreground">
            Página {page} de {totalPages}
          </span>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-11 w-11 md:h-9 md:w-9"
            aria-label="Página siguiente"
            onClick={() => onPageChange(Math.min(totalPages, page + 1))}
            disabled={page >= totalPages}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
