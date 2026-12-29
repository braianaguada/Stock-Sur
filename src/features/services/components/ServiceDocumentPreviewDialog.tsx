import { useState, type ReactNode } from "react";
import { CountBadge, InfoBadge, StatusBadge } from "@/components/common/VisualSystem";
import {
  ArrowRightCircle,
  ArrowRightLeft,
  CheckCircle2,
  Clock,
  Copy,
  FilePenLine,
  FilePlus2,
  LucideIcon,
  PlayCircle,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { CompanySettings } from "@/contexts/company-brand-context";
import { buildServiceDocumentPrintHtml } from "@/features/services/print";
import { SERVICE_DOCUMENT_PREFIX, SERVICE_STATUS_LABEL } from "@/features/services/constants";
import type { ServiceDocument, ServiceDocumentEvent, ServiceDocumentLine, ServiceDocumentStatus } from "@/features/services/types";
import { formatBusinessDate, formatMoney, formatTimestampDate, formatTimestampTime } from "@/lib/formatters";

type ServiceDocumentPreviewDialogProps = {
  open: boolean;
  onClose: () => void;
  previewDocument: ServiceDocument | null;
  previewLines: ServiceDocumentLine[];
  previewAttachments?: import("@/features/services/types").ServiceDocumentAttachment[];
  selectedEvents: ServiceDocumentEvent[];
  eventUserNamesById: Map<string, string>;
  settings: CompanySettings;
  onOpenPrint?: (document: ServiceDocument) => void;
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
};

const SERVICE_PREVIEW_STATUS_TONE: Record<ServiceDocumentStatus, "muted" | "info" | "success" | "danger"> = {
  DRAFT: "muted",
  SENT: "info",
  APPROVED: "success",
  REJECTED: "danger",
  CANCELLED: "muted",
};

const SERVICE_PREVIEW_ACCENT_CLASS: Record<ServiceDocument["type"], string> = {
  QUOTE: "from-blue-500 via-sky-400 to-slate-900",
  REMITO: "from-teal-500 via-emerald-400 to-slate-900",
};

const SERVICE_PREVIEW_TOTAL_ACCENT_CLASS: Record<ServiceDocument["type"], string> = {
  QUOTE: "border-blue-500/60",
  REMITO: "border-teal-500/60",
};

const SERVICE_HISTORY_TONE_COLORS: Record<string, { border: string; text: string; line: string; icon: LucideIcon }> = {
  neutral: { border: "border-slate-200", text: "text-slate-700", line: "bg-slate-200", icon: PlayCircle },
  info: { border: "border-sky-200", text: "text-sky-700", line: "bg-sky-200", icon: FilePenLine },
  success: { border: "border-emerald-200", text: "text-emerald-700", line: "bg-emerald-200", icon: CheckCircle2 },
  warning: { border: "border-amber-200", text: "text-amber-700", line: "bg-amber-200", icon: Clock },
  danger: { border: "border-rose-200", text: "text-rose-700", line: "bg-rose-200", icon: XCircle },
};

const formatDocumentNumber = (document: ServiceDocument) =>
  `${SERVICE_DOCUMENT_PREFIX}-${String(document.number).padStart(6, "0")}`;

function describeServiceHistoryEvent(event: ServiceDocumentEvent) {
  switch (event.event_type) {
    case "CREATED":
      return { title: "Documento creado", detail: "Borrador inicial", tone: "neutral" as const };
    case "UPDATED":
      return { title: "Documento actualizado", detail: "Se guardaron cambios", tone: "info" as const };
    case "STATUS_CHANGED": {
      const from = typeof event.payload?.from === "string" ? event.payload.from : null;
      const to = typeof event.payload?.to === "string" ? event.payload.to : null;
      const fromLabel = from && from in SERVICE_STATUS_LABEL ? SERVICE_STATUS_LABEL[from as ServiceDocumentStatus] : from;
      const toLabel = to && to in SERVICE_STATUS_LABEL ? SERVICE_STATUS_LABEL[to as ServiceDocumentStatus] : to;
      const tone = to === "APPROVED" ? "success" : to === "REJECTED" ? "warning" : to === "CANCELLED" ? "danger" : "info";
      return {
        title: "Cambio de estado",
        detail: fromLabel && toLabel ? `${fromLabel} -> ${toLabel}` : toLabel ? `Estado cambiado a ${toLabel}` : "Estado actualizado",
        tone,
      };
    }
    case "DUPLICATED":
      return { title: "Documento duplicado", detail: "Creado a partir de otro documento de servicio", tone: "info" as const };
    case "CONVERTED_TO_REMITO":
      return { title: "Convertido a remito", detail: "Se genero un remito desde este presupuesto", tone: "success" as const };
    default:
      return { title: event.event_type.replaceAll("_", " "), detail: "Evento registrado", tone: "neutral" as const };
  }
}

function getServiceHistoryIcon(eventType: string, fallback: LucideIcon) {
  switch (eventType) {
    case "CREATED":
      return FilePlus2;
    case "UPDATED":
      return FilePenLine;
    case "STATUS_CHANGED":
      return ArrowRightCircle;
    case "DUPLICATED":
      return Copy;
    case "CONVERTED_TO_REMITO":
      return ArrowRightLeft;
    default:
      return fallback;
  }
}

function getServiceEventActorName(event: ServiceDocumentEvent, eventUserNamesById: Map<string, string>) {
  if (!event.created_by) return "Sistema";
  return eventUserNamesById.get(event.created_by) ?? "Usuario sin nombre";
}

export function ServiceDocumentPreviewDialog({
  open,
  onClose,
  previewDocument,
  previewLines,
  previewAttachments = [],
  selectedEvents,
  eventUserNamesById,
  settings,
  onOpenPrint, loading = false, error = false, onRetry,
}: ServiceDocumentPreviewDialogProps) {
  const [mobilePanel, setMobilePanel] = useState<"document" | "history">("document");
  const documentTitle = previewDocument?.type === "REMITO" ? "Remito de servicio" : "Presupuesto de servicio";
  const previewTitle = previewDocument?.type === "REMITO"
    ? "Vista previa del remito de servicio"
    : "Vista previa del presupuesto de servicio";
  const brandName = settings.app_name || settings.legal_name || "Stock Sur";
  const legalName = settings.legal_name || brandName;
  const showLinePrices = previewDocument ? previewDocument.pricing_mode !== "GLOBAL_TOTAL" && !previewDocument.hide_line_prices : true;

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { if (!nextOpen) onClose(); }}>
      <DialogContent className="flex h-[min(94vh,960px)] max-w-[min(97vw,1540px)] flex-col overflow-hidden border-border bg-muted/95 p-0 shadow-2xl backdrop-blur-xl [&>button]:right-5 [&>button]:top-5 [&>button]:z-20 [&>button]:flex [&>button]:h-9 [&>button]:w-9 [&>button]:items-center [&>button]:justify-center [&>button]:rounded-full [&>button]:border [&>button]:border-border [&>button]:bg-card [&>button]:text-muted-foreground [&>button]:opacity-100 [&>button]:shadow-sm [&>button]:transition [&>button]:hover:bg-muted [&>button]:hover:text-foreground [&>button]:focus:ring-ring [&>button]:focus:ring-offset-background [&>button_svg]:h-4 [&>button_svg]:w-4">
        <DialogHeader className="border-b border-border bg-card px-5 py-4">
          <DialogTitle className="text-xl font-semibold tracking-tight text-foreground">{previewTitle}</DialogTitle>
          <DialogDescription>Revision visual antes de imprimir o guardar el PDF.</DialogDescription>
        </DialogHeader>

        <div className="grid shrink-0 grid-cols-2 gap-1 border-b border-border bg-card p-2 xl:hidden" role="tablist" aria-label="Contenido de la vista previa">
          <Button type="button" variant={mobilePanel === "document" ? "default" : "ghost"} role="tab" aria-selected={mobilePanel === "document"} onClick={() => setMobilePanel("document")}>Documento</Button>
          <Button type="button" variant={mobilePanel === "history" ? "default" : "ghost"} role="tab" aria-selected={mobilePanel === "history"} onClick={() => setMobilePanel("history")}>Historial ({selectedEvents.length})</Button>
        </div>

        {previewDocument ? (
          <div className="grid min-h-0 flex-1 gap-4 overflow-hidden p-2 sm:p-4 xl:grid-cols-[minmax(0,1.85fr)_minmax(330px,390px)]">
            <div className={`${mobilePanel === "document" ? "block" : "hidden"} min-h-0 min-w-0 overflow-y-auto [scrollbar-gutter:stable] xl:block xl:pr-1`}>
              {previewDocument.type === "QUOTE" ? (
                <iframe
                  title="Presupuesto de servicio para el cliente"
                  className="block h-full min-h-[240px] w-full rounded-xl border border-slate-300 bg-white"
                  sandbox=""
                  srcDoc={buildServiceDocumentPrintHtml({
                    document: previewDocument,
                    lines: previewLines,
                    attachments: previewAttachments,
                    companySettings: settings,
                    embedded: true,
                  })}
                />
              ) : (
              <section className="mx-auto min-h-full max-w-[1050px] overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-xl">
                <div className={`h-2 bg-gradient-to-r ${SERVICE_PREVIEW_ACCENT_CLASS[previewDocument.type]}`} />

                <div className="grid gap-5 border-b border-slate-200 px-4 py-5 sm:px-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(310px,.8fr)]">
                  <div className="flex min-w-0 flex-col items-start gap-4 sm:flex-row sm:items-center sm:gap-5">
                    <div className="flex h-20 w-36 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-2 sm:h-24 sm:w-44">
                      {settings.logo_url ? (
                        <img src={settings.logo_url} alt={brandName} className="max-h-full max-w-full object-contain" />
                      ) : (
                        <span className="text-2xl font-black tracking-tight text-slate-400">{brandName.slice(0, 2).toUpperCase()}</span>
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-[10px] font-bold uppercase tracking-[0.26em] text-slate-400">Documentacion comercial</p>
                      <h3 className="mt-2 text-2xl font-black tracking-tight text-slate-950">{legalName}</h3>
                      <p className="mt-1 text-sm font-medium text-slate-500">{settings.document_tagline ?? "Servicios tecnicos y presupuestos"}</p>
                      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                        {settings.tax_id ? <span>CUIT {settings.tax_id}</span> : null}
                        {settings.phone ? <span>{settings.phone}</span> : null}
                        {settings.email ? <span>{settings.email}</span> : null}
                      </div>
                    </div>
                  </div>

                  <div className="rounded-2xl bg-slate-950 p-4 text-white shadow-sm">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-[0.26em] text-slate-400">Servicio</p>
                        <h4 className="mt-2 text-2xl font-black tracking-tight">{documentTitle}</h4>
                      </div>
                      <StatusBadge tone={SERVICE_PREVIEW_STATUS_TONE[previewDocument.status]}>
                        {SERVICE_STATUS_LABEL[previewDocument.status]}
                      </StatusBadge>
                    </div>
                    <div className="mt-5 grid grid-cols-2 gap-3 text-xs">
                      <div>
                        <p className="font-bold uppercase tracking-[0.18em] text-slate-500">Numero</p>
                        <p className="mt-1 font-semibold">{formatDocumentNumber(previewDocument)}</p>
                      </div>
                      <div>
                        <p className="font-bold uppercase tracking-[0.18em] text-slate-500">Fecha</p>
                        <p className="mt-1 font-semibold">{formatBusinessDate(previewDocument.issue_date)}</p>
                      </div>
                      <div>
                        <p className="font-bold uppercase tracking-[0.18em] text-slate-500">Estado</p>
                        <p className="mt-1 font-semibold">{SERVICE_STATUS_LABEL[previewDocument.status]}</p>
                      </div>
                      <div>
                        <p className="font-bold uppercase tracking-[0.18em] text-slate-500">Vigencia</p>
                        <p className="mt-1 font-semibold">{previewDocument.valid_until ? formatBusinessDate(previewDocument.valid_until) : "-"}</p>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="grid gap-4 border-b border-slate-200 px-6 py-4 lg:grid-cols-2">
                  <PreviewPanel title="Cliente">
                    <PreviewFact label="Nombre" value={previewDocument.customers?.name ?? "Sin cliente"} strong />
                    <PreviewFact label="CUIT" value={previewDocument.customers?.cuit || "-"} />
                    <PreviewFact label="Referencia" value={previewDocument.reference || "-"} />
                  </PreviewPanel>
                  <PreviewPanel title="Operacion">
                    <PreviewFact label="Plazo" value={previewDocument.delivery_time || "-"} />
                    <PreviewFact label="Pago" value={previewDocument.payment_terms || "-"} />
                    <PreviewFact label="Entrega" value={previewDocument.delivery_location || "-"} />
                  </PreviewPanel>
                </div>

                <div className="space-y-4 px-4 py-5 sm:px-6">
                  <PreviewTextSection title="Introduccion" value={previewDocument.intro_text} />

                  <section>
                    <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
                      <div>
                        <p className="text-[10px] font-black uppercase tracking-[0.26em] text-slate-400">Trabajos</p>
                        <p className="mt-1 text-sm text-slate-500">Detalle del servicio presupuestado.</p>
                      </div>
                      <p className="text-xs font-semibold text-slate-500">{previewLines.length} item{previewLines.length === 1 ? "" : "s"}</p>
                    </div>
                    <Table tableId="service-preview-lines" pattern="preview" role="table"
                      scrollContainerClassName="rounded-md border border-border" className="table-fixed text-sm max-xl:block">
                      <TableHeader role="rowgroup" className="max-xl:sr-only">
                        <TableRow role="row">
                          <TableHead className="w-12">#</TableHead>
                          <TableHead>Descripción</TableHead>
                          <TableHead className="w-20 text-right">Cant.</TableHead>
                          <TableHead className="w-20">Unidad</TableHead>
                          {showLinePrices ? <TableHead className="w-28 text-right">P. unit.</TableHead> : null}
                          {showLinePrices ? <TableHead className="w-28 text-right">Importe</TableHead> : null}
                        </TableRow>
                      </TableHeader>
                      <TableBody role="rowgroup" className="max-xl:block">
                        {previewLines.length > 0 ? (
                          previewLines.map((line, index) => (line.line_type ?? "ITEM") !== "ITEM" ? (
                            <TableRow role="row" key={line.id ?? `${line.sort_order}-${line.description}`} className="max-xl:grid max-xl:grid-cols-2 max-xl:p-3">
                              <TableCell role="cell" aria-hidden="true" className="py-1 max-xl:hidden" />
                              <TableCell role="cell" colSpan={showLinePrices ? 5 : 3} className={`min-w-0 break-words max-xl:col-span-2 max-xl:h-auto max-xl:p-0 ${(line.line_type ?? "ITEM") === "TITLE" ? "py-1.5 text-sm text-foreground" : "py-1 text-xs text-muted-foreground"} ${line.is_bold ? "font-bold" : "font-normal"} ${line.is_underlined ? "underline underline-offset-2" : ""}`}>{line.description}</TableCell>
                            </TableRow>
                          ) : (
                            <TableRow role="row" key={line.id ?? `${line.sort_order}-${line.description}`} className="max-xl:grid max-xl:grid-cols-2 max-xl:gap-x-3 max-xl:gap-y-2 max-xl:p-3">
                              <TableCell role="cell" className="text-xs font-semibold text-muted-foreground max-xl:col-span-2 max-xl:h-auto max-xl:p-0 max-xl:before:content-['#_']">{previewLines.slice(0, index + 1).filter((candidate) => (candidate.line_type ?? "ITEM") === "ITEM").length}</TableCell>
                              <TableCell role="cell" className="min-w-0 break-words text-sm font-semibold leading-5 text-foreground max-xl:col-span-2 max-xl:h-auto max-xl:p-0">{line.description || "-"}</TableCell>
                              <TableCell role="cell" data-label="Cantidad" className="text-right font-medium tabular-nums max-xl:h-auto max-xl:p-0 max-xl:text-left max-xl:before:block max-xl:before:text-xs max-xl:before:font-normal max-xl:before:text-muted-foreground max-xl:before:content-[attr(data-label)]">{line.quantity ?? "-"}</TableCell>
                              <TableCell role="cell" data-label="Unidad" className="text-muted-foreground max-xl:h-auto max-xl:p-0 max-xl:before:block max-xl:before:text-xs max-xl:before:content-[attr(data-label)]">{line.unit || "-"}</TableCell>
                              {showLinePrices ? <TableCell role="cell" data-label="Precio unitario" className="break-words text-right tabular-nums max-xl:h-auto max-xl:p-0 max-xl:text-left max-xl:before:block max-xl:before:text-xs max-xl:before:text-muted-foreground max-xl:before:content-[attr(data-label)]">{formatMoney(line.unit_price ?? 0, previewDocument.currency)}</TableCell> : null}
                              {showLinePrices ? <TableCell role="cell" data-label="Importe final" className="break-words text-right font-semibold tabular-nums text-foreground max-xl:h-auto max-xl:p-0 max-xl:before:block max-xl:before:text-xs max-xl:before:font-normal max-xl:before:text-muted-foreground max-xl:before:content-[attr(data-label)]">{formatMoney(line.line_total ?? 0, previewDocument.currency)}</TableCell> : null}
                            </TableRow>
                          ))
                        ) : (
                          <TableRow role="row" className="max-xl:block">
                            <TableCell role="cell" colSpan={showLinePrices ? 6 : 4} className="py-8 text-center text-muted-foreground max-xl:block">Sin trabajos cargados</TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </section>

                  <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
                    <div className="space-y-4">
                      <PreviewTextSection title="Cierre" value={previewDocument.closing_text} />
                      {previewAttachments.filter((attachment) => attachment.include_in_print).length > 0 ? (
                        <section className="rounded-xl border border-slate-200 bg-white p-4">
                          <p className="text-[10px] font-black uppercase tracking-[0.26em] text-slate-400">Imagenes / referencias</p>
                          <div className="mt-3 grid gap-3 sm:grid-cols-2">
                            {previewAttachments.filter((attachment) => attachment.include_in_print).map((attachment) => (
                              <figure key={attachment.id} className="rounded-lg border border-slate-200 bg-slate-50 p-2">
                                {attachment.signed_url ? <img src={attachment.signed_url} alt={attachment.title || attachment.file_name} className="h-36 w-full rounded-md object-contain" /> : null}
                                {attachment.title ? <figcaption className="mt-2 text-xs font-bold text-slate-900">{attachment.title}</figcaption> : null}
                                {attachment.description ? <p className="mt-1 text-xs text-slate-500">{attachment.description}</p> : null}
                              </figure>
                            ))}
                          </div>
                        </section>
                      ) : null}
                    </div>
                    <div className={`self-start rounded-2xl border border-slate-200 border-t-4 bg-slate-50 p-4 ${SERVICE_PREVIEW_TOTAL_ACCENT_CLASS[previewDocument.type]}`}>
                      <div className="flex items-center justify-between border-b border-slate-200 pb-2 text-sm text-slate-600">
                        <span>Subtotal sin IVA</span>
                        <span className="font-semibold text-slate-950">{formatMoney(previewDocument.subtotal ?? previewDocument.total ?? 0, previewDocument.currency)}</span>
                      </div>
                      <div className="flex items-center justify-between border-b border-slate-200 py-2 text-sm text-slate-600">
                        <span>{previewDocument.include_tax ? `IVA (${Number(previewDocument.tax_rate ?? 0).toLocaleString("es-AR")}%)` : "IVA"}</span>
                        <span className="font-semibold text-slate-500">{previewDocument.include_tax ? formatMoney(previewDocument.tax_total ?? 0, previewDocument.currency) : "No incluido"}</span>
                      </div>
                      <div className="pt-3">
                        <p className="text-[10px] font-black uppercase tracking-[0.22em] text-slate-400">{previewDocument.include_tax ? "Total con IVA" : "Total sin IVA"}</p>
                        <p className="mt-1 text-3xl font-black tracking-tight text-slate-950">{formatMoney(previewDocument.total ?? 0, previewDocument.currency)}</p>
                        {previewDocument.currency === "USD" && previewDocument.exchange_rate ? (
                          <p className="mt-2 text-xs font-semibold leading-5 text-slate-600">
                            BNA: 1 USD = {formatMoney(previewDocument.exchange_rate, "ARS")} · Estimado {formatMoney(Number(previewDocument.total ?? 0) * Number(previewDocument.exchange_rate), "ARS")}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </div>
              </section>
              )}
            </div>

            <aside className={`${mobilePanel === "history" ? "block" : "hidden"} min-h-0 overflow-y-auto [scrollbar-gutter:stable] xl:block xl:pr-1`}>
              <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
                <div className="border-b border-border p-4">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-[10px] font-black uppercase tracking-[0.26em] text-muted-foreground">Historial</p>
                      <p className="mt-1 text-sm text-muted-foreground">Trazabilidad del documento.</p>
                    </div>
                    <CountBadge>
                      {selectedEvents.length} evento{selectedEvents.length === 1 ? "" : "s"}
                    </CountBadge>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 border-b border-border bg-muted/40 p-4">
                  <div className="rounded-2xl border border-border bg-card p-3">
                    <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">Estado actual</p>
                    <p className="mt-2 text-sm font-black text-foreground">{SERVICE_STATUS_LABEL[previewDocument.status]}</p>
                  </div>
                  <div className="rounded-2xl border border-border bg-card p-3">
                    <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">Creado</p>
                    <p className="mt-2 text-sm font-black text-foreground">{formatTimestampDate(previewDocument.created_at)}</p>
                    <p className="mt-1 font-mono text-xs text-slate-500">{formatTimestampTime(previewDocument.created_at)}</p>
                  </div>
                </div>

                {selectedEvents.length === 0 ? (
                  <div className="m-4 rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-3 py-6 text-center">
                    <Clock className="mx-auto h-8 w-8 text-slate-300" />
                    <p className="text-sm font-semibold text-slate-500">Sin eventos registrados</p>
                  </div>
                ) : (
                  <div className="p-4">
                    {selectedEvents.map((event, index) => {
                      const described = describeServiceHistoryEvent(event);
                      const toneColors = SERVICE_HISTORY_TONE_COLORS[described.tone] || SERVICE_HISTORY_TONE_COLORS.neutral;
                      const Icon = getServiceHistoryIcon(event.event_type, toneColors.icon);
                      const actorName = getServiceEventActorName(event, eventUserNamesById);
                      const isLast = index === selectedEvents.length - 1;
                      return (
                        <div key={event.id} className="grid grid-cols-[32px_minmax(0,1fr)] gap-3 pb-5 last:pb-0">
                          <div className="relative flex justify-center">
                            {!isLast ? <div className={`absolute top-9 bottom-[-20px] w-px ${toneColors.line}`} /> : null}
                            <div className={`relative flex h-8 w-8 items-center justify-center rounded-full border bg-white shadow-sm ${toneColors.border}`}>
                              <Icon className={`h-4 w-4 ${toneColors.text}`} strokeWidth={2.5} />
                            </div>
                          </div>
                          <div className="min-w-0 rounded-2xl border border-border bg-muted/40 p-4">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-sm font-black leading-5 text-foreground">{described.title}</p>
                              {index === 0 ? <InfoBadge>Reciente</InfoBadge> : null}
                            </div>
                            <p className="mt-1 text-sm leading-5 text-muted-foreground">{described.detail}</p>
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
        ) : (
          <div className="flex flex-1 items-center justify-center p-8 text-center text-sm text-slate-500"><div role={error ? "alert" : "status"}>{loading ? "Cargando vista previa…" : "No se pudo cargar la vista previa."}{error && onRetry && <Button type="button" variant="outline" className="mt-3 block mx-auto" onClick={onRetry}>Reintentar</Button>}</div></div>
        )}

        <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-border bg-card px-3 py-3 sm:px-5 sm:py-4">
          <Button type="button" variant="outline" onClick={onClose}>Volver a presupuestos</Button>
          {onOpenPrint && <Button type="button" onClick={() => { if (previewDocument) onOpenPrint(previewDocument); }} disabled={!previewDocument || loading || error}>
            Abrir impresión
          </Button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function PreviewPanel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-slate-50 p-4">
      <p className="text-[10px] font-black uppercase tracking-[0.26em] text-slate-400">{title}</p>
      <div className="mt-3 space-y-2">{children}</div>
    </section>
  );
}

function PreviewFact({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="grid grid-cols-[94px_minmax(0,1fr)] gap-3 border-b border-slate-200 pb-1.5 last:border-b-0 last:pb-0">
      <span className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">{label}</span>
      <span className={strong ? "text-sm font-black text-slate-950" : "text-sm font-semibold text-slate-700"}>{value}</span>
    </div>
  );
}

function PreviewTextSection({ title, value }: { title: string; value: string | null }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <p className="text-[10px] font-black uppercase tracking-[0.26em] text-slate-400">{title}</p>
      <p className="mt-2 whitespace-pre-line text-sm font-medium leading-6 text-slate-700">{value?.trim() || "-"}</p>
    </section>
  );
}
