import { AmountDisplay, CategoryBadge, InfoBadge, StatusBadge } from "@/components/common/VisualSystem";
import { Link } from "react-router-dom";
import { DataState } from "@/components/common/DataState";
import { Button } from "@/components/ui/button";
import { LineItemsTable } from "@/components/common/LineItemsTable";
import { EntityDialog } from "@/components/common/EntityDialog";
import { currency, formatBusinessDate, formatDocumentNumber, formatTimestampDate, formatTimestampTime } from "@/lib/formatters";
import { getCustomerDisplayName } from "@/features/documents/utils";
import { DOC_STATUS_LABEL, PAYMENT_LABEL, RECEIPT_LABEL, STATUS_LABEL } from "../constants";
import type { CashMovementRow, DocumentEventQuickRow, DocumentLineQuickRow, DocumentQuickRow } from "../types";
import { describeDocumentEvent } from "../utils";

type CashDocumentPreviewDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  detailSale: CashMovementRow | null;
  linkedDocument: DocumentQuickRow | null;
  linkedDocumentLines: DocumentLineQuickRow[];
  linkedDocumentEvents: DocumentEventQuickRow[];
  companyBrand: {
    appName: string;
    logoUrl: string | null;
    documentTagline: string | null;
  };
  canAttachReceipt: (sale: CashMovementRow) => boolean;
  canViewReturnDocument?: boolean;
  canCancelSale: (sale: CashMovementRow) => boolean;
  onAssignReceipt: (sale: CashMovementRow) => void;
  onCancelSale: (saleId: string) => void;
  cancelPending: boolean;
  readOnly?: boolean;
  loading?: boolean;
  error?: unknown;
  onRetry?: ()=>void;
};

export function CashDocumentPreviewDialog(props: CashDocumentPreviewDialogProps) {
  const { open, onOpenChange, detailSale, linkedDocument, linkedDocumentLines, linkedDocumentEvents, companyBrand, canAttachReceipt, canCancelSale, onAssignReceipt, onCancelSale, cancelPending,readOnly,loading,error,onRetry } = props;
  const isReturnDocument = linkedDocument?.doc_type === "REMITO_DEVOLUCION";
  const documentLabel = isReturnDocument ? "Remito devolucion" : "Remito";

  return (
    <EntityDialog open={open} onOpenChange={onOpenChange} title="Detalle del movimiento" description="Información del movimiento de Caja y su documento asociado, si existe." mobileFullScreen focusHeading contentClassName="sm:max-w-6xl" footer={        <>
          {!readOnly && detailSale && canAttachReceipt(detailSale) ? (
            <Button variant="default" className="shadow-sm" onClick={() => { onOpenChange(false); onAssignReceipt(detailSale); }}>
              Asignar comprobante
            </Button>
          ) : null}
          {!readOnly && detailSale && detailSale.status !== "ANULADA" && canCancelSale(detailSale) ? (
            <Button variant="ghost" className="text-destructive" onClick={() => {onOpenChange(false);onCancelSale(detailSale.id);}} disabled={cancelPending || !canCancelSale(detailSale)}>
              Anular
            </Button>
          ) : null}
          {detailSale?.movement_kind === "ADJUSTMENT" && detailSale.document_id && props.canViewReturnDocument ? <Button variant="outline" asChild><Link to={`/documents?document_id=${encodeURIComponent(detailSale.document_id)}`}>Ver devolución en Documentos</Link></Button> : null}
          <Button variant="outline" onClick={() => onOpenChange(false)}>Volver a movimientos</Button>
        </>}>
        {detailSale ? (
          <div className="grid grid-cols-2 gap-3 rounded-lg border border-border/60 bg-card p-3 sm:grid-cols-4 shrink-0">
            <div><p className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Cliente</p><p className="mt-1 break-words font-semibold">{detailSale.customer_name_snapshot ?? "Consumidor final"}</p><p className="text-xs text-muted-foreground">{formatBusinessDate(detailSale.business_date)} · {formatTimestampTime(detailSale.sold_at)}</p></div>
            <div><p className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground">{detailSale.movement_kind === "ADJUSTMENT" ? "Ajuste comercial" : "Pago"}</p><p className="mt-1 font-semibold">{detailSale.movement_kind === "ADJUSTMENT" ? "Sin medio atribuido" : PAYMENT_LABEL[detailSale.payment_method]}</p>{detailSale.movement_kind === "ADJUSTMENT" && <p className="text-xs text-muted-foreground">Sin atribución de medio ni salida física de efectivo.</p>}</div>
            <div><p className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Comprobante</p><p className="mt-1 break-all font-semibold">{detailSale.receipt_reference ?? RECEIPT_LABEL[detailSale.receipt_kind]}</p><StatusBadge tone={detailSale.status==="ANULADA"?"muted":detailSale.status==="PENDIENTE_COMPROBANTE"?"warning":"success"}>{STATUS_LABEL[detailSale.status]}</StatusBadge></div>
            <div><p className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Importe</p><AmountDisplay value={Number(detailSale.display_amount)} size="md" allowHorizontalScroll className={detailSale.display_amount<0?"text-destructive":undefined}/></div>
          </div>
        ) : null}

        <div className="mt-4 grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1.8fr)_minmax(260px,1fr)]">
          {loading ? <DataState variant="loading" title="Consultando documento asociado"/> : error ? <DataState variant="error" title="No se pudo verificar el documento completo" actionLabel="Reintentar" onAction={onRetry}/> : linkedDocument ? (
            <>
              <div className="min-w-0 space-y-3">
                <div className="space-y-4">
                  <section className="overflow-hidden rounded-2xl border border-border/60 bg-card/90 shadow-sm">
                  <div className="h-0.5 w-full bg-primary/60" />
                  <div className="border-b border-border/60 px-5 py-4 sm:px-6">
                      <div className="flex flex-wrap items-center justify-between gap-4">
                        <div className="min-w-0">
                          <CategoryBadge>{documentLabel}</CategoryBadge>
                          <div className="mt-3 flex items-center gap-4">
                            {companyBrand.logoUrl ? (
                              <img src={companyBrand.logoUrl} alt={companyBrand.appName} className="h-11 w-auto max-w-[180px] object-contain" />
                            ) : (
                              <p className="text-lg font-semibold tracking-tight text-foreground">{companyBrand.appName}</p>
                            )}
                            <span className="h-8 w-px bg-border/70" />
                            <p className="text-xs uppercase tracking-[0.24em] text-muted-foreground">{companyBrand.documentTagline ?? "Documentacion comercial"}</p>
                          </div>
                        </div>
                        <div className="min-w-0 sm:min-w-[180px] sm:border-l sm:border-border/60 sm:pl-4 sm:text-right">
                          <p className="text-[10px] uppercase tracking-[0.24em] text-muted-foreground">Documento</p>
                          <p className="mt-1 text-lg font-semibold text-foreground">{documentLabel}</p>
                          <p className="mt-2 font-mono text-sm text-foreground/80">{formatDocumentNumber(linkedDocument.point_of_sale, linkedDocument.document_number)}</p>
                        </div>
                      </div>
                    </div>

                    <div className="grid gap-0 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)]">
                      <div className="border-b border-border/60 px-5 py-4 lg:border-b-0 lg:border-r sm:px-6">
                        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                          <div>
                            <p className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground">Cliente</p>
                            <p className="mt-1 text-base font-semibold text-foreground">{getCustomerDisplayName(linkedDocument)}</p>
                            <p className="mt-1 text-xs text-muted-foreground">Movimiento asociado</p>
                          </div>
                          <div>
                            <p className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground">Operación</p>
                            <p className="mt-1 text-sm text-foreground">Fecha: <span className="font-medium">{formatBusinessDate(linkedDocument.issue_date)}</span></p>
                            <p className="mt-1 text-xs text-muted-foreground">Estado: <span className="text-foreground">{DOC_STATUS_LABEL[linkedDocument.status]}</span></p>
                          </div>
                          <div>
                            <p className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground">Referencia</p>
                            <p className="mt-1 text-sm text-foreground">PDV: <span className="font-mono">{String(linkedDocument.point_of_sale).padStart(4, "0")}</span></p>
                          </div>
                          <div>
                            <p className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground">Factura externa</p>
                            <p className="mt-1 text-sm text-foreground">{linkedDocument.external_invoice_number ?? "Sin asociar"}</p>
                          </div>
                        </div>
                      </div>
                      <div className="px-5 py-4 sm:px-6">
                        <p className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground">Operación</p>
                        <div className="mt-3 space-y-1.5 text-sm">
                          <p className="text-muted-foreground">Estado interno: <span className="text-foreground">{DOC_STATUS_LABEL[linkedDocument.status]}</span></p>
                          <p className="text-muted-foreground">Comprobante: <span className="font-mono text-foreground">{formatDocumentNumber(linkedDocument.point_of_sale, linkedDocument.document_number)}</span></p>
                        </div>
                      </div>
                    </div>
                  </section>

                  <section className="rounded-2xl border border-border/60 bg-card/90 p-5 shadow-sm">
                    <div className="flex flex-wrap items-end justify-between gap-4">
                      <div>
                        <p className="text-[10px] uppercase tracking-[0.24em] text-muted-foreground font-semibold">Items</p>
                        <p className="mt-1 text-sm text-muted-foreground">Detalle principal del movimiento asociado.</p>
                      </div>
                      <div className="rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-right">
                        <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Total documento</p>
                        <p className="mt-1 text-3xl font-black tracking-tight text-foreground">{currency.format(Number(linkedDocument.total))}</p>
                      </div>
                    </div>

                    <div className="mt-4 grid gap-4">
                      {detailSale.notes ? (
                        <div className="rounded-xl border border-border/60 bg-background/80 px-4 py-3">
                          <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground font-semibold">Observaciones</p>
                          <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-foreground/85">{detailSale.notes}</p>
                        </div>
                      ) : null}
                      {linkedDocument.notes ? (
                        <div className="rounded-xl border border-border/60 bg-background/80 px-4 py-3">
                          <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground font-semibold">Notas</p>
                          <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-foreground/85">{linkedDocument.notes}</p>
                        </div>
                      ) : null}
                      <div className="overflow-hidden rounded-xl border border-border/60 bg-background">
                        <LineItemsTable
                          rows={linkedDocumentLines.map((line) => ({
                            id: line.id,
                            line_order: line.line_order,
                            description: line.description,
                            quantity: line.quantity,
                            unit: line.unit,
                            unit_price: line.unit_price,
                            total: line.line_total,
                          }))}
                          showOrder
                          currencyFormatter={(value) => currency.format(Number(value))}
                        />
                      </div>
                    </div>
                  </section>
                </div>
              </div>

              <aside className="min-w-0">
                <section className="rounded-2xl border border-border/60 bg-card/90 p-5 shadow-sm">
                  <p className="text-[10px] uppercase tracking-[0.24em] text-muted-foreground font-semibold">Historial del documento</p>
                  <p className="mt-1 text-sm text-muted-foreground">Trazabilidad del movimiento y del documento.</p>

                  {linkedDocumentEvents.length === 0 ? (
                    <div className="mt-5 rounded-2xl border border-dashed border-border/60 bg-muted/20 px-4 py-8 text-center">
                      <p className="text-sm font-medium text-muted-foreground">Todavía no hay eventos registrados para este documento.</p>
                    </div>
                  ) : (
                    <div className="mt-5 space-y-3">
                      {linkedDocumentEvents.map((event, index) => {
                        const described = describeDocumentEvent(event);
                        const toneClass =
                          described.tone === "success"
                            ? "bg-emerald-500"
                            : described.tone === "danger"
                              ? "bg-rose-500"
                              : described.tone === "info"
                                ? "bg-blue-500"
                                : "bg-slate-400";

                        return (
                          <div key={event.id} className="grid grid-cols-[14px_minmax(0,1fr)] gap-3 rounded-xl border border-border/60 bg-background/80 p-4">
                            <div className="relative flex justify-center">
                              <div className="absolute top-0 bottom-0 w-px bg-border/70" />
                              <div className={`relative mt-1.5 h-3.5 w-3.5 rounded-full ring-4 ring-background shadow-md ${toneClass}`} />
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                  <p className="text-sm font-semibold leading-5 text-foreground">{described.title}</p>
                                  {"detail" in described && typeof described.detail === "string" ? <p className="mt-1 text-sm leading-5 text-muted-foreground">{described.detail}</p> : null}
                                </div>
                                <div className="shrink-0 text-right">
                                  <InfoBadge>
                                    {formatTimestampDate(event.created_at)}
                                  </InfoBadge>
                                  <p className="mt-2 text-xs font-mono text-muted-foreground">{formatTimestampTime(event.created_at)}</p>
                                </div>
                              </div>
                              {index === 0 ? <p className="mt-2 text-[10px] uppercase tracking-[0.2em] text-emerald-500 font-semibold">Más reciente</p> : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </aside>
            </>
          ) : (
            <div className="rounded-2xl border border-dashed border-border/60 bg-card/60 p-6 text-sm text-muted-foreground">
              {detailSale?.status === "ANULADA"
                ? "Movimiento anulado: no hay documento asociado visible."
                : "No hay documento interno para previsualizar. La referencia cargada y los datos de Caja se muestran arriba."}
            </div>
          )}
        </div>

    </EntityDialog>
  );
}
