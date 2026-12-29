import { useState, type ReactNode } from "react";
import {
  ArrowRightCircle,
  ArrowRightLeft,
  CheckCircle2,
  Clock,
  Copy,
  FilePenLine,
  FilePlus2,
  Link2,
  LucideIcon,
  PlayCircle,
  ReceiptText,
  XCircle,
} from "lucide-react";
import { CountBadge, InfoBadge, StatusBadge } from "@/components/common/VisualSystem";
import { DataState } from "@/components/common/DataState";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { CompanySettings } from "@/contexts/company-brand-context";
import { CUSTOMER_KIND_LABEL, DOC_LABEL, DOCUMENT_STATUS_TONE, INTERNAL_REMITO_LABEL, STATUS_LABEL } from "@/features/documents/constants";
import { canDuplicateDocumentType } from "@/features/documents/lib/duplicate";
import type { DocEventRow, DocLineRow, DocRow } from "@/features/documents/types";
import { describeDocumentHistoryEvent, formatNumber, resolveDocumentRecipient } from "@/features/documents/utils";
import { formatBusinessDate, formatTimestampDate, formatTimestampTime } from "@/lib/formatters";
import { buildPrintVat, formatPrintUnitPrice } from "@/lib/print-vat";
import { documentHasVat, documentShowsPrices, type DocumentVatDisplay } from "../lib/presentation";
import { DocumentVatDisplayButton } from "./DocumentVatDisplayButton";

interface DocumentsPreviewDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedDocument: DocRow | null;
  selectedLines: DocLineRow[];
  selectedEvents: DocEventRow[];
  detailLoading?: boolean;
  detailError?: string | null;
  onRetryDetail?: () => void;
  historyLoading?: boolean;
  historyError?: string | null;
  onRetryHistory?: () => void;
  eventUserNamesById: Map<string, string>;
  sourceDocumentLabel: string | null;
  technicianName: string | null;
  companySettings: CompanySettings;
  vatDisplay?: DocumentVatDisplay;
  onVatDisplayChange?: (value: DocumentVatDisplay) => void;
  canPrintDocument: boolean;
  canEditDraft?: boolean;
  openingDraft?: boolean;
  onEditDraft?: (document: DocRow) => void;
  onOpenPrint: (document: DocRow) => void;
  onDownloadPdf?: (document: DocRow) => void;
  downloadingDocumentId?: string | null;
  printingDocumentId?: string | null;
  onDuplicateDocument: (document: DocRow) => void;
  isDuplicatingDocument: boolean;
  canDuplicateDocument: boolean;
  canRegisterInCash: boolean;
  isRegisteredInCash: boolean;
  onRegisterInCash: (document: DocRow) => void;
  serviceLinkLabel?: string | null;
  onOpenService?: () => void;
  workflowPanel?: ReactNode;
  originInternal?: boolean;
  onIssueRemito?: (document: DocRow) => void;
}

const HISTORY_TONE_COLORS: Record<string, { bg: string; border: string; text: string; line: string; icon: LucideIcon }> = {
  neutral: { bg: "bg-slate-100", border: "border-slate-200", text: "text-slate-700", line: "bg-slate-200", icon: PlayCircle },
  info: { bg: "bg-sky-100", border: "border-sky-200", text: "text-sky-700", line: "bg-sky-200", icon: FilePenLine },
  success: { bg: "bg-emerald-100", border: "border-emerald-200", text: "text-emerald-700", line: "bg-emerald-200", icon: CheckCircle2 },
  warning: { bg: "bg-amber-100", border: "border-amber-200", text: "text-amber-700", line: "bg-amber-200", icon: Clock },
  danger: { bg: "bg-rose-100", border: "border-rose-200", text: "text-rose-700", line: "bg-rose-200", icon: XCircle },
};

const moneyFormatter = new Intl.NumberFormat("es-AR", {
  style: "currency",
  currency: "ARS",
  minimumFractionDigits: 2,
});

const DOC_ACCENT_CLASS: Record<DocRow["doc_type"], string> = {
  PRESUPUESTO: "from-blue-500 via-sky-400 to-slate-900",
  REMITO: "from-emerald-500 via-sky-500 to-slate-900",
  REMITO_DEVOLUCION: "from-amber-500 via-orange-400 to-slate-900",
};

const DOC_TOTAL_ACCENT_CLASS: Record<DocRow["doc_type"], string> = {
  PRESUPUESTO: "border-blue-500/60",
  REMITO: "border-emerald-500/60",
  REMITO_DEVOLUCION: "border-amber-500/70",
};

function formatMoney(value: number | string | null | undefined) {
  return moneyFormatter.format(Number(value) || 0);
}

function getHistoryIcon(eventType: string, fallback: LucideIcon) {
  switch (eventType) {
    case "CREATED":
      return FilePlus2;
    case "UPDATED":
      return FilePenLine;
    case "STATUS_CHANGED":
      return ArrowRightCircle;
    case "REMITO_EMITIDO":
      return CheckCircle2;
    case "EXTERNAL_INVOICE_SET":
    case "EXTERNAL_INVOICE_CLEARED":
      return ReceiptText;
    case "REMITO_CREATED_FROM_BUDGET":
    case "REMIO_CREATED_FROM_BUDGET":
      return ArrowRightLeft;
    case "DUPLICATED_FROM_DOCUMENT":
      return Copy;
    default:
      return fallback;
  }
}

function getEventActorName(event: DocEventRow, eventUserNamesById: Map<string, string>) {
  if (!event.created_by) return "Sistema";
  return eventUserNamesById.get(event.created_by) ?? "Usuario sin nombre";
}

function PreviewField({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">{label}</p>
      <p className="mt-1 break-words text-sm font-semibold text-slate-900">{value || "-"}</p>
    </div>
  );
}

export function DocumentsPreviewDialog(props: DocumentsPreviewDialogProps) {
  const {
    open,
    onOpenChange,
    selectedDocument,
    selectedLines,
    selectedEvents,
    detailLoading = false, detailError, onRetryDetail,
    historyLoading = false, historyError, onRetryHistory,
    eventUserNamesById,
    sourceDocumentLabel,
    technicianName,
    companySettings,
    vatDisplay = "detailed",
    onVatDisplayChange,
    canPrintDocument,
    canEditDraft, openingDraft, onEditDraft,
    canRegisterInCash, isRegisteredInCash, onRegisterInCash,
    onOpenPrint,
    onDownloadPdf,
    downloadingDocumentId,
    printingDocumentId,
    onDuplicateDocument,
    isDuplicatingDocument,
    canDuplicateDocument,
    serviceLinkLabel,
    onOpenService, workflowPanel, originInternal, onIssueRemito,
  } = props;
  const [mobilePanel, setMobilePanel] = useState<"document" | "history">("document");
  const detailReady = Boolean(selectedDocument && !detailLoading && !detailError);
  const internal = Boolean(originInternal || selectedDocument?.customer_kind === "INTERNO");
  const displayRecipient = selectedDocument && originInternal ? { ...selectedDocument, customer_kind: "INTERNO" as const } : selectedDocument;
  const showPrices = Boolean(detailReady && selectedDocument && documentShowsPrices(displayRecipient ?? selectedDocument, selectedLines));
  const canShowVat = Boolean(selectedDocument && showPrices && documentHasVat(selectedDocument));
  const showVat = canShowVat && vatDisplay === "detailed";
  const vat = showVat && selectedDocument
    ? buildPrintVat(selectedLines.map((line) => Number(line.line_total)), selectedDocument, 21, "gross")
    : null;
  const adjustment = vat?.adjustment;
  const colSpan = vat ? 8 : showPrices ? 6 : 4;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent aria-describedby={undefined} className="flex h-[min(94dvh,960px)] max-w-[min(98vw,1560px)] max-sm:inset-0 max-sm:h-[100dvh] max-sm:max-h-[100dvh] max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none flex-col gap-0 overflow-hidden border-border bg-muted p-0 shadow-lg sm:p-0 [&>button]:right-2 [&>button]:top-1.5 [&>button]:z-20 [&>button]:flex [&>button]:h-9 [&>button]:w-9 [&>button]:items-center [&>button]:justify-center [&>button]:rounded-full [&>button]:border [&>button]:border-border [&>button]:bg-card [&>button]:text-muted-foreground [&>button]:opacity-100 [&>button]:shadow-sm [&>button]:transition [&>button]:hover:bg-muted [&>button]:hover:text-foreground [&>button]:focus:ring-ring [&>button]:focus:ring-offset-background [&>button_svg]:h-4 [&>button_svg]:w-4">
        <DialogHeader className="shrink-0 border-b border-border bg-card px-3 py-3 pr-14">
          <DialogTitle className="text-left text-sm font-semibold tracking-tight text-foreground">Vista previa del documento</DialogTitle>
        </DialogHeader>

        {detailReady ? <div className="grid shrink-0 grid-cols-2 gap-1 border-b border-border bg-card px-2 py-1 2xl:hidden" role="tablist" aria-label="Contenido de la vista previa">
          <Button type="button" size="sm" variant={mobilePanel === "document" ? "default" : "ghost"} role="tab" aria-selected={mobilePanel === "document"} onClick={() => setMobilePanel("document")}>Documento</Button>
          <Button type="button" size="sm" variant={mobilePanel === "history" ? "default" : "ghost"} role="tab" aria-selected={mobilePanel === "history"} onClick={() => setMobilePanel("history")}>Historial{historyLoading || historyError ? "" : ` (${selectedEvents.length})`}</Button>
        </div> : null}

        {detailError ? <div className="flex-1 min-h-0 overflow-auto p-6"><DataState variant="error" title="No se pudo cargar el documento completo" description={detailError} actionLabel={onRetryDetail ? "Reintentar" : undefined} onAction={onRetryDetail} /></div> : detailLoading ? <div className="flex-1 p-6"><DataState variant="loading" title="Cargando documento y productos" /></div> : selectedDocument ? (
          <div className="grid min-h-0 flex-1 gap-2 overflow-hidden p-2 2xl:grid-cols-[minmax(0,1.9fr)_minmax(360px,440px)]">
            <div className={`${mobilePanel === "document" ? "block" : "hidden"} min-h-0 min-w-0 overflow-y-auto [scrollbar-gutter:stable] 2xl:block 2xl:pr-1`}>
              {workflowPanel}
              <div className="mx-auto max-w-[1040px] rounded-xl border border-slate-300 bg-white p-3 shadow-sm sm:p-5">
                <div className="overflow-hidden rounded-lg border border-slate-200">
                  <div className={`h-1 w-full bg-gradient-to-r ${DOC_ACCENT_CLASS[selectedDocument.doc_type]}`} />

                  <header className="grid gap-3 border-b border-slate-200 p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-4">
                    <div className="flex min-w-0 items-center gap-3">
                      {companySettings.logo_url ? <img src={companySettings.logo_url} alt={companySettings.app_name} className="h-12 w-24 shrink-0 object-contain" /> : null}
                      <div className="min-w-0">
                        <p className="break-words text-lg font-semibold tracking-tight text-slate-950">{companySettings.app_name}</p>
                        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600">
                          {companySettings.tax_id ? <span>CUIT {companySettings.tax_id}</span> : null}
                          {companySettings.phone ? <span>Tel. {companySettings.phone}</span> : null}
                          {companySettings.email ? <span className="break-all">{companySettings.email}</span> : null}
                        </div>
                      </div>
                    </div>
                    <div className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-lg font-semibold">{DOC_LABEL[selectedDocument.doc_type]}</p>
                        <StatusBadge tone={DOCUMENT_STATUS_TONE[selectedDocument.status]}>{STATUS_LABEL[selectedDocument.status]}</StatusBadge>
                      </div>
                      <p className="mt-1 font-mono text-sm text-slate-700">{selectedDocument.document_number === null ? "Pendiente de numeración" : formatNumber(selectedDocument.document_number, selectedDocument.point_of_sale)}</p>
                      <p className="mt-1 text-xs text-slate-600">Fecha: {formatBusinessDate(selectedDocument.issue_date)}</p>
                    </div>
                  </header>

                  <section className="grid grid-cols-2 gap-x-4 gap-y-3 border-b border-slate-200 p-3 sm:grid-cols-3 xl:grid-cols-4 sm:p-4">
                    <div className="col-span-2 sm:col-span-1 min-w-0"><PreviewField label={internal ? "Destinatario" : "Cliente"} value={resolveDocumentRecipient(displayRecipient ?? selectedDocument, { technicianName }).primaryName} /></div>
                    {selectedDocument.customer_kind === "INTERNO" && selectedDocument.internal_remito_type ? <PreviewField label="Tipo / motivo interno" value={INTERNAL_REMITO_LABEL[selectedDocument.internal_remito_type]} /> : null}
                    {!internal && resolveDocumentRecipient(selectedDocument, { technicianName }).secondaryName ? <PreviewField label="Nombre ocasional" value={resolveDocumentRecipient(selectedDocument, { technicianName }).secondaryName} /> : null}
                    <PreviewField label="Tipo" value={internal ? CUSTOMER_KIND_LABEL.INTERNO : CUSTOMER_KIND_LABEL[selectedDocument.customer_kind]} />
                    {!internal && selectedDocument.customer_tax_id ? <PreviewField label="CUIT" value={<span className="font-mono">{selectedDocument.customer_tax_id}</span>} /> : null}
                    {!internal && selectedDocument.customer_tax_condition ? <PreviewField label="Cond. fiscal" value={selectedDocument.customer_tax_condition} /> : null}
                    {selectedDocument.valid_until ? <PreviewField label="Validez" value={formatBusinessDate(selectedDocument.valid_until)} /> : null}
                    {!internal && selectedDocument.payment_terms ? <PreviewField label="Condición" value={selectedDocument.payment_terms} /> : null}
                    {selectedDocument.salesperson ? <PreviewField label="Vendedor" value={selectedDocument.salesperson} /> : null}
                    {technicianName && selectedDocument.customer_kind !== "INTERNO" ? <PreviewField label="Técnico" value={technicianName} /> : null}
                    {selectedDocument.delivery_address ? <PreviewField label="Entrega" value={selectedDocument.delivery_address} /> : null}
                    {sourceDocumentLabel ? <PreviewField label="Origen" value={<span className="font-mono">{sourceDocumentLabel}</span>} /> : null}
                    {selectedDocument.document_number === null ? <PreviewField label="Punto de venta" value={String(selectedDocument.point_of_sale).padStart(4, "0")} /> : null}
                    {selectedDocument.doc_type === "REMITO" || selectedDocument.external_invoice_number ? <PreviewField label="Factura externa" value={selectedDocument.external_invoice_number ?? "Sin factura asociada"} /> : null}
                    {selectedDocument.doc_type === "REMITO_DEVOLUCION" ? <div className="col-span-full rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">La devolución ingresa stock contra el remito origen al emitirse.</div> : null}
                  </section>
                  {selectedDocument.notes?.trim() ? <section className="border-b border-slate-200 bg-slate-50/70 p-3 sm:p-4">
                    <p className="text-xs font-medium text-slate-600">Notas</p>
                    <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-5 text-slate-800">{selectedDocument.notes}</p>
                  </section> : null}

                  <section className="p-3 sm:p-4">
                    <div className="mb-3 flex flex-wrap items-end justify-between gap-4">
                      <div>
                        <p className="text-[10px] font-black uppercase tracking-[0.24em] text-slate-400">Productos</p>
                        <p className="mt-1 text-xs text-slate-500">
                          {selectedLines.length} producto{selectedLines.length === 1 ? "" : "s"} cargado{selectedLines.length === 1 ? "" : "s"}
                        </p>
                      </div>
                      {canShowVat && onVatDisplayChange ? <DocumentVatDisplayButton value={vatDisplay} onChange={onVatDisplayChange} /> : null}
                    </div>

                    <Table tableId="documents-preview-lines" pattern="preview" role="table"
                      scrollContainerClassName="rounded-md border border-border" className="table-fixed text-sm max-xl:block">
                      <TableHeader role="rowgroup" className="max-xl:sr-only">
                        <TableRow role="row">
                          <TableHead className="w-12">#</TableHead>
                          <TableHead>Descripción</TableHead>
                          <TableHead className="w-20 text-right">Cant.</TableHead>
                          <TableHead className="w-20">Unidad</TableHead>
                          {showPrices ? <TableHead className="w-28 text-right">{vat ? "Unitario sin IVA" : "P. unit."}</TableHead> : null}
                          {vat ? <><TableHead className="w-28 text-right">Subtotal sin IVA</TableHead><TableHead className="w-28 text-right">IVA 21%</TableHead></> : null}
                          {showPrices ? <TableHead className="w-28 text-right">{vat ? "Total con IVA" : "Importe"}</TableHead> : null}
                        </TableRow>
                      </TableHeader>
                      <TableBody role="rowgroup" className="max-xl:block">
                        {selectedLines.length === 0 ? (
                          <TableRow role="row" className="max-xl:block">
                            <TableCell role="cell" colSpan={colSpan} className="py-8 text-center text-muted-foreground max-xl:block">
                              Sin productos para mostrar
                            </TableCell>
                          </TableRow>
                        ) : (
                          selectedLines.map((line, index) => (
                            <TableRow role="row" key={line.id} className="max-xl:grid max-xl:grid-cols-2 max-xl:gap-x-3 max-xl:gap-y-2 max-xl:p-3">
                              <TableCell role="cell" className="text-xs font-semibold text-muted-foreground max-xl:col-span-2 max-xl:h-auto max-xl:p-0 max-xl:before:content-['#_']">{line.line_order}</TableCell>
                              <TableCell role="cell" className="min-w-0 break-words text-sm font-semibold leading-5 text-foreground max-xl:col-span-2 max-xl:h-auto max-xl:p-0">{line.description}</TableCell>
                              <TableCell role="cell" data-label="Cantidad" className="text-right font-medium tabular-nums max-xl:h-auto max-xl:p-0 max-xl:text-left max-xl:before:block max-xl:before:text-xs max-xl:before:font-normal max-xl:before:text-muted-foreground max-xl:before:content-[attr(data-label)]">{Number(line.quantity).toLocaleString("es-AR")}</TableCell>
                              <TableCell role="cell" data-label="Unidad" className="text-muted-foreground max-xl:h-auto max-xl:p-0 max-xl:before:block max-xl:before:text-xs max-xl:before:content-[attr(data-label)]">{line.unit ?? "un"}</TableCell>
                              {showPrices ? <TableCell role="cell" data-label={vat ? "Unitario sin IVA" : "Precio unitario"} className="break-words text-right tabular-nums max-xl:h-auto max-xl:p-0 max-xl:text-left max-xl:before:block max-xl:before:text-xs max-xl:before:text-muted-foreground max-xl:before:content-[attr(data-label)]">{formatPrintUnitPrice(Number(line.unit_price) / (vat ? 1.21 : 1), "ARS")}</TableCell> : null}
                              {vat ? <>
                                <TableCell role="cell" data-label="Subtotal sin IVA" className="break-words text-right tabular-nums max-xl:h-auto max-xl:p-0 max-xl:text-left max-xl:before:block max-xl:before:text-xs max-xl:before:text-muted-foreground max-xl:before:content-[attr(data-label)]">{formatMoney(vat.rows[index].net)}</TableCell>
                                <TableCell role="cell" data-label="IVA 21%" className="break-words text-right tabular-nums max-xl:h-auto max-xl:p-0 max-xl:text-left max-xl:before:block max-xl:before:text-xs max-xl:before:text-muted-foreground max-xl:before:content-[attr(data-label)]">{formatMoney(vat.rows[index].vat)}</TableCell>
                              </> : null}
                              {showPrices ? <TableCell role="cell" data-label={vat ? "Total con IVA" : "Importe final"} className="break-words text-right font-semibold tabular-nums text-foreground max-xl:h-auto max-xl:p-0 max-xl:before:block max-xl:before:text-xs max-xl:before:font-normal max-xl:before:text-muted-foreground max-xl:before:content-[attr(data-label)]">{formatMoney(line.line_total)}</TableCell> : null}
                            </TableRow>
                          ))
                        )}
                        {adjustment && (adjustment.net !== 0 || adjustment.vat !== 0) ? (
                          <TableRow role="row" className="bg-muted/40 max-xl:grid max-xl:grid-cols-2 max-xl:gap-2 max-xl:p-3">
                            <TableCell role="cell" colSpan={5} className="text-xs font-medium max-xl:col-span-2 max-xl:h-auto max-xl:p-0">Ajuste de redondeo</TableCell>
                            <TableCell role="cell" data-label="Subtotal sin IVA" className="break-words text-right tabular-nums max-xl:h-auto max-xl:p-0 max-xl:text-left max-xl:before:block max-xl:before:text-xs max-xl:before:text-muted-foreground max-xl:before:content-[attr(data-label)]">{formatMoney(adjustment.net)}</TableCell>
                            <TableCell role="cell" data-label="IVA 21%" className="break-words text-right tabular-nums max-xl:h-auto max-xl:p-0 max-xl:text-left max-xl:before:block max-xl:before:text-xs max-xl:before:text-muted-foreground max-xl:before:content-[attr(data-label)]">{formatMoney(adjustment.vat)}</TableCell>
                            <TableCell role="cell" data-label="Total con IVA" className="break-words text-right font-semibold tabular-nums max-xl:col-span-2 max-xl:h-auto max-xl:p-0 max-xl:before:block max-xl:before:text-xs max-xl:before:font-normal max-xl:before:text-muted-foreground max-xl:before:content-[attr(data-label)]">{formatMoney(adjustment.gross)}</TableCell>
                          </TableRow>
                        ) : null}
                      </TableBody>
                    </Table>

                    {showPrices ? <div className="mt-5 ml-auto w-full max-w-[320px]">
                      <div className="overflow-hidden rounded-lg border border-slate-200">
                        {(showVat || selectedDocument.doc_type === "REMITO_DEVOLUCION" && Number(selectedDocument.tax_total) > 0) ? <div className="space-y-2 bg-slate-50 p-4 text-sm">
                          <div className="flex justify-between gap-4 text-slate-600">
                            <span>Subtotal neto</span>
                            <span className="font-mono">{formatMoney(selectedDocument.subtotal)}</span>
                          </div>
                          <div className={`flex justify-between gap-4 border-b pb-3 text-slate-600 ${DOC_TOTAL_ACCENT_CLASS[selectedDocument.doc_type]}`}>
                            <span>{selectedDocument.doc_type === "REMITO_DEVOLUCION" ? "IVA incluido (histórico)" : "IVA incluido (21%)"}</span>
                            <span className="font-mono">{formatMoney(selectedDocument.tax_total)}</span>
                          </div>
                        </div> : null}
                        <div className="border-t border-slate-200 bg-white p-4 text-slate-950">
                          <p className="text-[10px] font-black uppercase tracking-[0.22em] text-slate-400">Total documento</p>
                          <p className="mt-1 text-2xl font-bold tabular-nums tracking-tight">{formatMoney(selectedDocument.total)}</p>
                        </div>
                      </div>
                    </div> : null}
                  </section>
                </div>
              </div>
            </div>

            <aside className={`${mobilePanel === "history" ? "block" : "hidden"} min-h-0 overflow-y-auto [scrollbar-gutter:stable] 2xl:block 2xl:min-w-[360px] 2xl:pr-1`}>
              <section className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
                <div className="border-b border-border p-5">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-[10px] font-black uppercase tracking-[0.24em] text-muted-foreground">Historial</p>
                      <p className="mt-1 text-sm text-muted-foreground">Trazabilidad del documento.</p>
                    </div>
                    <CountBadge>
                      {selectedEvents.length} evento{selectedEvents.length === 1 ? "" : "s"}
                    </CountBadge>
                  </div>
                </div>

                <div className="space-y-3 border-b border-border bg-muted/40 p-5">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-lg border border-border bg-card p-3">
                      <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">Estado actual</p>
                      <p className="mt-2 text-sm font-black text-foreground">{STATUS_LABEL[selectedDocument.status]}</p>
                    </div>
                    <div className="rounded-lg border border-border bg-card p-3">
                      <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">Creado</p>
                      <p className="mt-2 text-sm font-black text-foreground">{formatTimestampDate(selectedDocument.created_at)}</p>
                      <p className="mt-1 font-mono text-xs text-slate-500">{formatTimestampTime(selectedDocument.created_at)}</p>
                    </div>
                  </div>

                {sourceDocumentLabel ? (
                    <div className="flex items-start gap-3 rounded-lg border border-sky-200 bg-sky-50 p-3">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-sky-700 shadow-sm">
                        <Link2 className="h-4 w-4" strokeWidth={2.5} />
                      </div>
                      <div className="min-w-0">
                        <p className="text-[10px] font-black uppercase tracking-[0.18em] text-sky-500">Origen</p>
                        <p className="mt-1 break-words text-sm font-black text-slate-950">{sourceDocumentLabel}</p>
                      </div>
                    </div>
                ) : null}
                {serviceLinkLabel ? (
                  <div className="flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-emerald-700 shadow-sm">
                      <Link2 className="h-4 w-4" strokeWidth={2.5} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[10px] font-black uppercase tracking-[0.18em] text-emerald-600">Servicio asociado</p>
                      <p className="mt-1 break-words text-sm font-black text-slate-950">{serviceLinkLabel}</p>
                      {onOpenService ? (
                        <Button type="button" size="sm" variant="outline" className="mt-2 h-8 border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-100" onClick={onOpenService}>
                          Abrir trabajo
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ) : null}
                </div>

                {historyError ? <div className="p-4"><DataState variant="error" title="No se pudo cargar el historial" description={historyError} actionLabel={onRetryHistory ? "Reintentar" : undefined} onAction={onRetryHistory} /></div> : historyLoading ? <div className="p-4"><DataState variant="loading" title="Cargando historial" /></div> : selectedEvents.length === 0 ? (
                  <div className="m-5 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center">
                    <Clock className="mx-auto h-8 w-8 text-slate-300" />
                    <p className="mt-3 text-sm font-medium text-slate-500">No hay eventos para mostrar</p>
                  </div>
                ) : (
                  <div className="p-5">
                    {selectedEvents.map((event, index) => {
                      const described = describeDocumentHistoryEvent(event);
                      const toneColors = HISTORY_TONE_COLORS[described.tone] || HISTORY_TONE_COLORS.neutral;
                      const Icon = getHistoryIcon(event.event_type, toneColors.icon);
                      const actorName = getEventActorName(event, eventUserNamesById);
                      const isLast = index === selectedEvents.length - 1;
                      return (
                        <div key={event.id} className="grid grid-cols-[32px_minmax(0,1fr)] gap-3 pb-5 last:pb-0">
                          <div className="relative flex justify-center">
                            {!isLast ? <div className={`absolute top-9 bottom-[-20px] w-px ${toneColors.line}`} /> : null}
                            <div className={`relative flex h-8 w-8 items-center justify-center rounded-full border bg-white shadow-sm ${toneColors.border}`}>
                              <Icon className={`h-4 w-4 ${toneColors.text}`} strokeWidth={2.5} />
                            </div>
                          </div>
                          <div className="min-w-0 rounded-lg border border-border bg-muted/40 p-4">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <p className="text-sm font-black leading-5 text-foreground">{described.title}</p>
                                  {index === 0 ? <InfoBadge>Reciente</InfoBadge> : null}
                                </div>
                                <p className="mt-1 text-sm leading-5 text-muted-foreground">{described.detail}</p>
                              </div>
                            </div>
                            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-200 pt-3 text-xs text-slate-500">
                              <span className="font-semibold text-slate-700">{actorName}</span>
                              <span>{formatTimestampDate(event.created_at)}</span>
                              <span className="font-mono">{formatTimestampTime(event.created_at)}</span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </aside>
          </div>
        ) : <div className="flex-1 p-6"><DataState variant="empty" title="Documento no disponible" description="Puede haber sido eliminado o ya no tenés acceso." actionLabel={onRetryDetail ? "Reintentar" : undefined} onAction={onRetryDetail} /></div>}

        <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-border bg-card px-3 py-2 [&>button]:min-h-11 sm:[&>button]:min-h-9">
          <Button type="button" size="sm" variant="ghost" onClick={() => onOpenChange(false)} className="mr-auto">Volver</Button>
          {detailReady && selectedDocument?.status === "BORRADOR" && selectedDocument.doc_type !== "REMITO_DEVOLUCION" && canEditDraft && onEditDraft ? (
            <Button type="button" size="sm" variant="outline" disabled={openingDraft} onClick={() => onEditDraft(selectedDocument)}>{openingDraft ? "Cargando borrador…" : "Editar borrador"}</Button>
          ) : null}
          {detailReady && selectedDocument?.doc_type === "REMITO" && selectedDocument.status === "BORRADOR" && onIssueRemito ? <Button type="button" size="sm" onClick={() => onIssueRemito(selectedDocument)}>Revisar emisión</Button> : null}
          {detailReady && selectedDocument?.doc_type === "REMITO" && selectedDocument.status === "EMITIDO" ? (
            isRegisteredInCash ? <StatusBadge tone="success">Registrado en Caja</StatusBadge>
            : canRegisterInCash && !internal ? <Button type="button" size="sm" variant="outline" onClick={() => onRegisterInCash(selectedDocument)}>Registrar en Caja</Button> : null
          ) : null}

          <Button
            type="button"
            size="sm"
            onClick={() => {
              if (selectedDocument) onOpenPrint(selectedDocument);
            }}
            disabled={!detailReady || !canPrintDocument || Boolean(printingDocumentId || downloadingDocumentId)}
          >
            {printingDocumentId ? "Preparando impresión..." : "Abrir impresion"}
          </Button>
          {onDownloadPdf && selectedDocument ? (
            <Button type="button" size="sm" variant="outline" onClick={() => onDownloadPdf(selectedDocument)} disabled={!detailReady || !canPrintDocument || Boolean(printingDocumentId || downloadingDocumentId)}>
              {downloadingDocumentId === selectedDocument.id ? "Descargando..." : "Descargar PDF"}
            </Button>
          ) : null}
          {selectedDocument && selectedDocument.internal_remito_type !== "MATERIALES_TRABAJO" && canDuplicateDocumentType(selectedDocument.doc_type) ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 hover:text-indigo-800"
              onClick={() => {
                if (selectedDocument) onDuplicateDocument(selectedDocument);
              }}
              disabled={!detailReady || isDuplicatingDocument || !canDuplicateDocument}
            >
              <Copy className="h-4 w-4" />
              Duplicar
            </Button>
          ) : null}
        </div>
        </DialogContent>
      </Dialog>

    </>
  );
}
