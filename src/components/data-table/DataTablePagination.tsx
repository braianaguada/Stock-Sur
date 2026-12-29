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
    <div className="flex min-w-0 flex-col gap-2 border-t bg-card px-3 py-2 md:flex-row md:flex-wrap md:items-center md:justify-between">
      <p className="text-xs tabular-nums text-muted-foreground" role="status">
        {rangeEnd < rangeStart || totalItems === 0 ? `0 ${itemLabel} visibles` : `${rangeStart}–${rangeEnd} de ${totalItems} ${itemLabel}`}
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
        {pageSize !== undefined && pageSizeOptions && onPageSizeChange ? (
          <div className="flex items-center gap-2">
            <Label htmlFor={pageSizeId} className="text-sm text-muted-foreground">
              Por página
            </Label>
            <Select value={String(pageSize)} onValueChange={(value) => onPageSizeChange(Number(value))}>
              <SelectTrigger id={pageSizeId} className="h-11 w-[80px] md:h-9">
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
          <span className="min-w-[5rem] text-center text-xs tabular-nums text-muted-foreground">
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
