import { EntityDialog } from "@/components/common/EntityDialog";
import { LineItemsTable } from "@/components/common/LineItemsTable";
import { DataState } from "@/components/common/DataState";
import { AmountDisplay, StatusBadge } from "@/components/common/VisualSystem";
import { Button } from "@/components/ui/button";
import { FileDown, Loader2 } from "lucide-react";
import { businessDateFromTimestamp, formatBusinessDate } from "@/lib/formatters";
import { QUOTE_STATUS_LABELS } from "@/features/quotes/constants";
import type { QuoteLineRow, QuoteListRow } from "@/features/quotes/types";

interface QuoteDetailDialogProps {
  lines: QuoteLineRow[];
  quote: QuoteListRow;
  isLoading: boolean;
  isError: boolean;
  exporting: boolean;
  canExport?: boolean;
  onRetry: () => void;
  onExport: () => void;
  onReturnFocus?: () => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function QuoteDetailDialog({ lines, quote, isLoading, isError, exporting, canExport = true, onRetry, onExport, onReturnFocus, open, onOpenChange }: QuoteDetailDialogProps) {
  return (
    <EntityDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Presupuesto #${quote.quote_number}`}
      description="Detalle del presupuesto y sus importes guardados."
      contentClassName="sm:max-w-3xl"
      focusHeading mobileFullScreen onReturnFocus={onReturnFocus}
      footer={<><Button variant="outline" onClick={() => onOpenChange(false)}>Cerrar</Button>{canExport ? <Button disabled={isLoading || isError || !lines.length || exporting} onClick={onExport}>{exporting ? <Loader2 className="animate-spin" /> : <FileDown />} {exporting ? "Preparando…" : "Imprimir / PDF"}</Button> : null}</>}
    >
      <div className="space-y-4">
      <dl className="grid gap-3 sm:grid-cols-3 rounded-md border bg-card p-3">
        <div className="min-w-0"><dt className="text-xs text-muted-foreground">Cliente</dt><dd className="break-words text-sm font-semibold">{quote.customer_name ?? quote.customers?.name ?? "Sin identificar"}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Fecha</dt><dd className="text-sm font-medium">{formatBusinessDate(businessDateFromTimestamp(quote.created_at))}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Estado</dt><dd><StatusBadge tone={quote.status === "ACCEPTED" ? "success" : quote.status === "REJECTED" ? "danger" : quote.status === "SENT" ? "info" : "muted"}>{QUOTE_STATUS_LABELS[quote.status] ?? quote.status}</StatusBadge></dd></div>
      </dl>
      {isLoading ? <DataState variant="loading" title="Cargando líneas del presupuesto…" /> : isError ? <DataState variant="error" title="No se pudieron cargar las líneas" actionLabel="Reintentar" onAction={onRetry} /> : <LineItemsTable
        rows={lines.map((line) => ({
          id: line.id,
          description: line.description,
          quantity: line.quantity,
          unit_price: line.unit_price,
          total: line.subtotal,
        }))}
        showOrder={false}
        showUnit={false}
        mobileCards
      />}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3"><span className="text-sm font-semibold">Total guardado</span><AmountDisplay value={Number(quote.total)} size="lg" /></div>
      {quote.notes ? <section className="rounded-md border bg-muted/30 p-3"><h3 className="text-xs font-medium text-muted-foreground">Notas</h3><p className="mt-1 whitespace-pre-wrap break-words text-sm">{quote.notes}</p></section> : null}
      </div>
    </EntityDialog>
  );
}
