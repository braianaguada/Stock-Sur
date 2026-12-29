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
import { DocumentArticle } from "./DocumentArticle";
import type { InternalDocumentContext } from "../print";
import type { CompanySettings } from "@/contexts/company-brand-context";
import { DOC_LABEL, STATUS_LABEL } from "@/features/documents/constants";
import { canDuplicateDocumentType } from "@/features/documents/lib/duplicate";
import type { DocEventRow, DocLineRow, DocRow } from "@/features/documents/types";
import { describeDocumentHistoryEvent, formatNumber } from "@/features/documents/utils";
import { formatTimestampDate, formatTimestampTime } from "@/lib/formatters";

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
  internalContext?: InternalDocumentContext | null;
  internalContextLoading?: boolean;
  internalContextError?: string | null;
  onIssueRemito?: (document: DocRow) => void;
  onApproveBudget?: (document: DocRow) => void;
  onConvertBudget?: (document: DocRow) => void;
  budgetActionPending?: boolean;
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

function formatMoney(value: number | string | null | undefined) {
  return value == null || !Number.isFinite(Number(value)) ? "Sin verificar" : moneyFormatter.format(Number(value));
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
    onOpenService, workflowPanel, originInternal, onIssueRemito, onApproveBudget, onConvertBudget, budgetActionPending, internalContext, internalContextLoading, internalContextError,
  } = props;
  const [mobilePanel, setMobilePanel] = useState<"document" | "history">("document");
  const detailReady = Boolean(selectedDocument && !detailLoading && !detailError);
  const internal = Boolean(internalContext || originInternal || selectedDocument?.customer_kind === "INTERNO");
  const displayRecipient = selectedDocument && internal ? { ...selectedDocument, customer_kind: "INTERNO" as const } : selectedDocument;
  const showPrices = Boolean(detailReady && selectedDocument && !internalContext && selectedDocument.internal_remito_type !== "MATERIALES_TRABAJO" && documentShowsPrices(displayRecipient ?? selectedDocument, selectedLines));
  const canShowVat = Boolean(selectedDocument && showPrices && documentHasVat(selectedDocument));
  const outputReady = detailReady && !internalContextLoading && !internalContextError;
  const title = selectedDocument ? `${DOC_LABEL[selectedDocument.doc_type]}${selectedDocument.document_number == null ? "" : ` ${formatNumber(selectedDocument.document_number, selectedDocument.point_of_sale)}`}` : "";

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent aria-describedby={undefined} className="flex h-[min(94dvh,960px)] max-w-[min(98vw,1560px)] max-sm:inset-0 max-sm:h-[100dvh] max-sm:max-h-[100dvh] max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none flex-col gap-0 overflow-hidden border-border bg-muted p-0 shadow-lg sm:p-0 [&>button]:right-2 [&>button]:top-1.5 [&>button]:z-20 [&>button]:flex [&>button]:h-9 [&>button]:w-9 [&>button]:items-center [&>button]:justify-center [&>button]:rounded-full [&>button]:border [&>button]:border-border [&>button]:bg-card [&>button]:text-muted-foreground [&>button]:opacity-100 [&>button]:shadow-sm [&>button]:transition [&>button]:hover:bg-muted [&>button]:hover:text-foreground [&>button]:focus:ring-ring [&>button]:focus:ring-offset-background [&>button_svg]:h-4 [&>button_svg]:w-4">
        <DialogHeader className="shrink-0 border-b border-border bg-card px-3 py-3 pr-14">
          <DialogTitle className="text-left text-sm font-semibold tracking-tight text-foreground">Vista previa del documento</DialogTitle>
          {title ? <p className="mt-1 break-words text-base font-semibold text-foreground sm:text-lg">{title}</p> : null}
        </DialogHeader>

        {detailReady ? <div className="grid shrink-0 grid-cols-2 gap-1 border-b border-border bg-card px-2 py-1 xl:hidden" role="tablist" aria-label="Contenido de la vista previa">
          <Button type="button" size="sm" variant={mobilePanel === "document" ? "default" : "ghost"} role="tab" aria-selected={mobilePanel === "document"} onClick={() => setMobilePanel("document")}>Documento</Button>
          <Button type="button" size="sm" variant={mobilePanel === "history" ? "default" : "ghost"} role="tab" aria-selected={mobilePanel === "history"} onClick={() => setMobilePanel("history")}>Historial{historyLoading || historyError ? "" : ` (${selectedEvents.length})`}</Button>
        </div> : null}

        {detailError ? <div className="flex-1 min-h-0 overflow-auto p-6"><DataState variant="error" title="No se pudo cargar el documento completo" description={detailError} actionLabel={onRetryDetail ? "Reintentar" : undefined} onAction={onRetryDetail} /></div> : detailLoading ? <div className="flex-1 p-6"><DataState variant="loading" title="Cargando documento y productos" /></div> : selectedDocument ? (
          <div className="grid min-h-0 flex-1 gap-2 overflow-hidden p-2 xl:grid-cols-[minmax(0,1.9fr)_minmax(300px,370px)]">
            <div className={`${mobilePanel === "document" ? "block" : "hidden"} min-h-0 min-w-0 overflow-y-auto [scrollbar-gutter:stable] xl:block xl:pr-1`}>
              {workflowPanel}
              <section data-table-id="documents-preview-lines" data-table-pattern="preview" className="mx-auto max-w-[1040px] p-2 sm:p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-3">
                  <div>
                    <h2 className="text-sm font-semibold">Documento</h2>
                    <p className="text-xs text-muted-foreground">La impresión y el PDF conservan estos datos.</p>
                  </div>
                  {canShowVat && onVatDisplayChange ? <DocumentVatDisplayButton value={vatDisplay} onChange={onVatDisplayChange} /> : null}
                </div>
                {internalContextLoading ? <p className="mb-3 text-sm text-muted-foreground">Verificando destino del retiro...</p> : null}
                {internalContextError ? <div role="alert" className="mb-3 rounded-md border border-destructive/25 bg-destructive/5 p-3 text-sm text-destructive">No se pudo verificar el destino del retiro. {internalContextError}</div> : null}
                <DocumentArticle document={selectedDocument} lines={selectedLines} companySettings={companySettings} technicianName={technicianName} vatDisplay={vatDisplay} internalContext={internalContext} originInternal={originInternal} sourceDocumentLabel={sourceDocumentLabel} />
              </section>
            </div>

            <aside className={`${mobilePanel === "history" ? "block" : "hidden"} min-h-0 overflow-y-auto [scrollbar-gutter:stable] xl:block xl:min-w-[300px] xl:pr-1`}>
              <section className="mb-3 rounded-xl border border-border bg-card p-4 shadow-sm">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Resumen</p>
                {showPrices ? <>
                    <div className="text-xs text-muted-foreground">Total guardado</div>
                    <p className="mt-1 text-2xl font-bold tabular-nums">{formatMoney(selectedDocument.total)}</p>
                  </> : <p className="text-base font-semibold">Sin importe comercial</p>}
                <div className="mt-3 flex flex-wrap justify-between gap-2 border-t border-border pt-3 text-sm">
                  <span className="text-muted-foreground">Líneas</span><b>{selectedLines.length}</b>
                </div>
                {internalContext ? <p className="mt-3 rounded-md bg-muted p-2 text-xs">Retiro de materiales · sólo inventario. Sin Caja, cuenta corriente ni facturación.</p> : null}
                {internal && !internalContext && selectedDocument.internal_remito_type !== "MATERIALES_TRABAJO" ? <p className="mt-3 rounded-md bg-muted p-2 text-xs">Clasificación histórica del documento. Revisar antes de atribuir efectos financieros.</p> : null}
                {selectedDocument.doc_type === "PRESUPUESTO" ? <div className="mt-3 space-y-2 border-t border-border pt-3">
                  <h3 className="text-sm font-semibold">Próximo paso</h3>
                  {selectedDocument.status === "ENVIADO" ? <>
                    <p className="text-xs text-muted-foreground">La aprobación no mueve stock ni registra cobros.</p>

                  </> : selectedDocument.status === "APROBADO" ? <>
                    <p className="text-xs text-muted-foreground">Convertí el presupuesto a remito y vinculá los productos libres al catálogo.</p>

                  </> : <p className="text-xs text-muted-foreground">Revisá el estado e historial del presupuesto.</p>}
                </div> : null}
              </section>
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
          {detailReady && selectedDocument?.doc_type === "PRESUPUESTO" && selectedDocument.status === "ENVIADO" && onApproveBudget ? <Button type="button" size="sm" disabled={budgetActionPending} onClick={() => onApproveBudget(selectedDocument)}>Registrar aprobación</Button> : null}
          {detailReady && selectedDocument?.doc_type === "PRESUPUESTO" && selectedDocument.status === "APROBADO" && onConvertBudget ? <Button type="button" size="sm" disabled={budgetActionPending} onClick={() => onConvertBudget(selectedDocument)}>Convertir a remito</Button> : null}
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
            disabled={!outputReady || !canPrintDocument || Boolean(printingDocumentId || downloadingDocumentId)}
          >
            {printingDocumentId ? "Preparando impresión..." : "Abrir impresion"}
          </Button>
          {onDownloadPdf && selectedDocument ? (
            <Button type="button" size="sm" variant="outline" onClick={() => onDownloadPdf(selectedDocument)} disabled={!outputReady || !canPrintDocument || Boolean(printingDocumentId || downloadingDocumentId)}>
              {downloadingDocumentId === selectedDocument.id ? "Descargando..." : "Descargar PDF"}
            </Button>
          ) : null}
          {selectedDocument && !internalContext && selectedDocument.internal_remito_type !== "MATERIALES_TRABAJO" && canDuplicateDocumentType(selectedDocument.doc_type) ? (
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
