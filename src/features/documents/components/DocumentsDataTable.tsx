import { useCallback, useMemo } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Ban, Banknote, Check, Copy, Download, Eye, FileText, Loader2, MessageCircle, MoreHorizontal, Pencil, Printer, RotateCcw, Send } from "lucide-react";
import { RowActionButton, RowActions } from "@/components/common/RowActions";
import { MoneyCell, PrimaryCell, StatusBadge } from "@/components/common/VisualSystem";
import { DataTable } from "@/components/data-table/DataTable";
import { DataState } from "@/components/common/DataState";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogActionGrid, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { DOC_LABEL, DOCUMENT_STATUS_TONE, INTERNAL_REMITO_LABEL, STATUS_LABEL } from "@/features/documents/constants";
import { canDuplicateDocumentType } from "@/features/documents/lib/duplicate";
import type { RemitoCapability } from "../lib/remito-workflow";
import type { DocRow, DocStatus } from "@/features/documents/types";
import { formatNumber, resolveDocumentRecipient } from "@/features/documents/utils";
import { formatBusinessDate } from "@/lib/formatters";

function displayDocumentType(doc:DocRow) {
  if(doc.doc_type==="REMITO"&&doc.customer_kind==="INTERNO")return doc.internal_remito_type==="MATERIALES_TRABAJO"?"Retiro interno":"Remito interno histórico";
  if(doc.doc_type==="REMITO_DEVOLUCION")return doc.customer_kind==="INTERNO"?"Devolución interna":"Devolución";
  return DOC_LABEL[doc.doc_type];
}

function documentRowHighlight(doc: DocRow, registeredInCash: boolean): string {
  if (doc.status === "ANULADO" || doc.status === "RECHAZADO") {
    return "bg-destructive/5 hover:bg-destructive/10";
  }
  return registeredInCash ? "bg-emerald-500/5 hover:bg-emerald-500/10" : "";
}

interface DocumentsDataTableProps {
  documents: DocRow[];
  isLoading: boolean;
  errorMessage?: string;
  onRetry?: () => void;
  pageSize: number;
  technicianNamesById?: Map<string, string>;
  onOpenDetail: (documentId: string) => void;
  onPrint: (document: DocRow) => void;
  onDownloadPdf: (document: DocRow) => void;
  downloadingDocumentId?: string | null;
  printingDocumentId?: string | null;
  onShare: (document: DocRow) => void;
  onEditDraft: (documentId: string) => void;
  openingDraftId?: string | null;
  onTransition: (documentId: string, status: DocStatus) => void;
  onIssueRemito: (documentId: string) => void;
  onCloneAsRemito: (documentId: string) => void;
  onDuplicateDocument: (documentId: string) => void;
  onGenerateReturn: (documentId: string) => void;
  onRegisterInCash: (document: DocRow) => void;
  cashRegisteredDocumentIds: Set<string>;
  isIssuingDocument: boolean;
  canPrintDocument: boolean;
  canEditDocumentDraft: boolean;
  canEditInternalMaterial?: boolean;
  canIssueRemito: boolean;
  canCloneBudgetToRemito: boolean;
  canDuplicateDocument: boolean;
  canRegisterInCash: boolean;
  canTransitionDocumentTo: (status: DocStatus) => boolean;
  remitoWorkflow?: RemitoCapability | null;
}
export function DocumentsDataTable({
  documents,
  isLoading,
  errorMessage,
  onRetry,
  pageSize,
  technicianNamesById = new Map(),
  onOpenDetail,
  onPrint,
  onDownloadPdf,
  downloadingDocumentId,
  printingDocumentId,
  onShare,
  onEditDraft,
  openingDraftId,
  onTransition,
  onIssueRemito,
  onCloneAsRemito,
  onDuplicateDocument,
  onGenerateReturn,
  onRegisterInCash,
  cashRegisteredDocumentIds,
  isIssuingDocument,
  canPrintDocument,
  canEditDocumentDraft,
  canEditInternalMaterial=false,
  canIssueRemito,
  canCloneBudgetToRemito,
  canDuplicateDocument,
  canRegisterInCash,
  canTransitionDocumentTo,
  remitoWorkflow,
}: DocumentsDataTableProps) {
  // Both responsive layouts must expose the same status-dependent actions.
  const renderDocumentActionMenu = useCallback((doc: DocRow) => (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="ghost" size="icon" className="min-h-11 w-auto gap-1 rounded-md px-2 md:min-h-9 md:h-9 md:w-9 md:px-0" aria-label="Más acciones" title="Más acciones">
          <MoreHorizontal className="h-4 w-4" /><span className="md:sr-only">Más acciones</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="domain-commercial sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Acciones del documento</DialogTitle>
          <DialogDescription>Elegí una acción para {doc.document_number ?? "este documento"}.</DialogDescription>
        </DialogHeader>
        <DialogActionGrid columns={2}>
          {doc.doc_type !== "REMITO_DEVOLUCION" && doc.customer_kind !== "INTERNO" ? <DialogClose asChild><Button variant="ghost" onClick={() => onShare(doc)}>
            <MessageCircle className="h-4 w-4" /><span>Compartir</span>
          </Button></DialogClose> : null}
          {doc.doc_type === "REMITO" && doc.status === "EMITIDO" && cashRegisteredDocumentIds.has(doc.id) ? (
            <div className="flex min-h-10 items-center gap-2 rounded-lg bg-emerald-50 px-3 text-sm font-semibold text-emerald-700">
              <Check className="h-4 w-4" /><span>Registrado en Caja</span>
            </div>
          ) : doc.doc_type === "REMITO" && doc.status === "EMITIDO" && doc.customer_kind !== "INTERNO" && Number(doc.total) > 0 && canRegisterInCash ? (
            <DialogClose asChild><Button variant="ghost" onClick={() => onRegisterInCash(doc)}>
              <Banknote className="h-4 w-4" /><span>Registrar en Caja</span>
            </Button></DialogClose>
          ) : null}
          {doc.status === "BORRADOR" && (doc.internal_remito_type==="MATERIALES_TRABAJO"?canEditInternalMaterial:canEditDocumentDraft && (doc.doc_type === "PRESUPUESTO" || remitoWorkflow?.can_edit)) ? (
            <DialogClose asChild><Button variant="ghost" disabled={Boolean(openingDraftId)} onClick={() => onEditDraft(doc.id)}>
              <Pencil className="h-4 w-4" /><span>Editar borrador</span>
            </Button></DialogClose>
          ) : null}
          {canDuplicateDocumentType(doc.doc_type) && doc.internal_remito_type !== "MATERIALES_TRABAJO" && (doc.doc_type === "PRESUPUESTO" || remitoWorkflow?.can_create) ? (
            <DialogClose asChild><Button variant="ghost" onClick={() => onDuplicateDocument(doc.id)} disabled={!canDuplicateDocument}>
              <Copy className="h-4 w-4" /><span>Duplicar</span>
            </Button></DialogClose>
          ) : null}
          {doc.doc_type === "PRESUPUESTO" && doc.status === "BORRADOR" ? (
            <>
              <DialogClose asChild><Button variant="ghost" className="text-[hsl(var(--domain-accent-strong))] hover:bg-[hsl(var(--domain-accent))]/10 hover:text-[hsl(var(--domain-accent-strong))]" onClick={() => onTransition(doc.id, "ENVIADO")} title="Marcar como enviado" disabled={!canTransitionDocumentTo("ENVIADO")}>
                <Send className="h-4 w-4" /><span>Marcar enviado</span>
              </Button></DialogClose>
              <DialogClose asChild><Button variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => onTransition(doc.id, "ANULADO")} title="Anular" disabled={!canTransitionDocumentTo("ANULADO")}>
                <Ban className="h-4 w-4" /><span>Anular</span>
              </Button></DialogClose>
            </>
          ) : null}
          {doc.doc_type === "PRESUPUESTO" && doc.status === "ENVIADO" ? (
            <>
              <DialogClose asChild><Button variant="ghost" onClick={() => onTransition(doc.id,"APROBADO")} disabled={!canTransitionDocumentTo("APROBADO")}><Check className="h-4 w-4"/><span>Registrar aprobación</span></Button></DialogClose>
              <DialogClose asChild><Button variant="ghost" onClick={() => onCloneAsRemito(doc.id)} disabled={!canCloneBudgetToRemito || !canTransitionDocumentTo("APROBADO")}>
                <Check className="h-4 w-4" /><span>Aprobar y crear remito</span>
              </Button></DialogClose>
              <DialogClose asChild><Button variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => onTransition(doc.id, "ANULADO")} title="Anular" disabled={!canTransitionDocumentTo("ANULADO")}>
                <Ban className="h-4 w-4" /><span>Anular</span>
              </Button></DialogClose>
            </>
          ) : null}
          {(doc.doc_type === "REMITO" || doc.doc_type === "REMITO_DEVOLUCION") && doc.status === "BORRADOR" ? (
            <>
              <DialogClose asChild><Button variant="ghost" className="text-[hsl(var(--domain-accent-strong))] hover:bg-[hsl(var(--domain-accent))]/10 hover:text-[hsl(var(--domain-accent-strong))]" onClick={() => onIssueRemito(doc.id)} title={doc.doc_type === "REMITO_DEVOLUCION" ? "Emitir devolucion" : "Emitir remito"} disabled={!canIssueRemito || !remitoWorkflow?.can_issue || isIssuingDocument}>
                {isIssuingDocument ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                <span>{doc.doc_type === "REMITO_DEVOLUCION" ? "Emitir devolución" : "Emitir remito"}</span>
              </Button></DialogClose>
              <DialogClose asChild><Button variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => onTransition(doc.id, "ANULADO")} title="Anular borrador" disabled={!canTransitionDocumentTo("ANULADO") || !remitoWorkflow?.can_annul}>
                <Ban className="h-4 w-4" /><span>Anular borrador</span>
              </Button></DialogClose>
            </>
          ) : null}
          {doc.doc_type === "PRESUPUESTO" && doc.status === "APROBADO" ? (
            <DialogClose asChild><Button variant="ghost" className="text-[hsl(var(--domain-accent-strong))] hover:bg-[hsl(var(--domain-accent))]/10 hover:text-[hsl(var(--domain-accent-strong))]" onClick={() => onCloneAsRemito(doc.id)} title="Convertir a remito" disabled={!canCloneBudgetToRemito}>
              <FileText className="h-4 w-4" /><span>Convertir a remito</span>
            </Button></DialogClose>
          ) : null}
          {doc.doc_type === "REMITO" && doc.status === "EMITIDO" ? (
            <>
              <DialogClose asChild><Button variant="ghost" className="text-[hsl(var(--domain-accent-strong))] hover:bg-[hsl(var(--domain-accent))]/10 hover:text-[hsl(var(--domain-accent-strong))]" onClick={() => onGenerateReturn(doc.id)} title="Nueva devolución" disabled={!remitoWorkflow?.can_create}>
                <RotateCcw className="h-4 w-4" /><span>Nueva devolución</span>
              </Button></DialogClose>
              <DialogClose asChild><Button variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => onTransition(doc.id, "ANULADO")} title="Anular remito" disabled={!canTransitionDocumentTo("ANULADO") || !remitoWorkflow?.can_annul}>
                <Ban className="h-4 w-4" /><span>Anular remito</span>
              </Button></DialogClose>
            </>
          ) : null}
          {doc.doc_type === "REMITO_DEVOLUCION" && doc.status === "EMITIDO" ? (
            <DialogClose asChild><Button variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => onTransition(doc.id, "ANULADO")} title="Anular devolucion" disabled={!canTransitionDocumentTo("ANULADO") || !remitoWorkflow?.can_annul}>
              <Ban className="h-4 w-4" /><span>Anular devolución</span>
            </Button></DialogClose>
          ) : null}
        </DialogActionGrid>
      </DialogContent>
    </Dialog>
  ), [
    canCloneBudgetToRemito, canEditDocumentDraft, canEditInternalMaterial, canIssueRemito, canDuplicateDocument,
    canRegisterInCash, cashRegisteredDocumentIds, isIssuingDocument, canTransitionDocumentTo,
    onGenerateReturn, onRegisterInCash, onEditDraft, openingDraftId, onIssueRemito, onShare,
    onTransition, onCloneAsRemito, onDuplicateDocument, remitoWorkflow,
  ]);
  const columns = useMemo<ColumnDef<DocRow, unknown>[]>(() => [
    {
      accessorKey:"document_number",
      header:()=>"Documento",
      cell:({row})=>{
        const doc=row.original;
        return <PrimaryCell title={<button type="button" className="text-left text-primary font-semibold tabular-nums whitespace-nowrap hover:underline focus-visible:underline" aria-label={`Abrir ${DOC_LABEL[doc.doc_type]} ${formatNumber(doc.document_number,doc.point_of_sale)}`} onClick={()=>onOpenDetail(doc.id)}>{formatNumber(doc.document_number,doc.point_of_sale)}</button>} metadata={<span>{displayDocumentType(doc)}</span>}/>;
      },
      meta:{className:"w-[176px]"},
    },
    {
      accessorKey: "customer_name",
      header: () => "Destinatario",
      cell: ({ row }) => {
        const doc=row.original;
        const recipient = resolveDocumentRecipient(doc);
        const details = [
          recipient.secondaryName,
          doc.technician_id ? "Técnico: " + (technicianNamesById.get(doc.technician_id) ?? "Técnico eliminado") : null,
          doc.internal_remito_type ? INTERNAL_REMITO_LABEL[doc.internal_remito_type] : null,
        ].filter(Boolean).join(" · ");
        return <PrimaryCell title={recipient.primaryName} metadata={details || undefined}/>;
      },
      meta:{className:"min-w-[220px]"},
    },
    {
      accessorKey: "status",
      header: () => "Estado",
      cell: ({ row }) => (
        <div className="flex flex-col items-start gap-1">
          <StatusBadge tone={DOCUMENT_STATUS_TONE[row.original.status]}>
            {STATUS_LABEL[row.original.status]}
          </StatusBadge>
          {row.original.doc_type === "REMITO" && row.original.status === "EMITIDO" && cashRegisteredDocumentIds.has(row.original.id) ? (
            <StatusBadge tone="success">Registrado en Caja</StatusBadge>
          ) : null}
          {row.original.doc_type === "REMITO" && row.original.external_invoice_status === "ACTIVE" ? (
            <span className="text-xs text-muted-foreground break-words" title={`Factura A: ${row.original.external_invoice_number}`} aria-label={`Factura A: ${row.original.external_invoice_number}`}>Factura A: {row.original.external_invoice_number}</span>
          ) : null}
        </div>
      ),
      meta: {

      },
    },
    {
      accessorKey: "total",
      header: () => <div className="text-right">Total</div>,
      cell: ({ row }) => (
        row.original.customer_kind==="INTERNO" && row.original.doc_type!=="PRESUPUESTO" && Number(row.original.total)===0 ? <span className="block text-right text-xs text-muted-foreground">Sin precios</span>:<MoneyCell value={Number(row.original.total)} />
      ),
      meta: {
        className: "w-[140px]",

      },
    },
    {
      accessorKey: "issue_date",
      header: () => "Fecha",
      cell: ({ row }) => formatBusinessDate(row.original.issue_date),
      meta: {
        className: "w-[120px]",

      },
    },
    {
      id: "actions",
      header: () => "Acciones",
      cell: ({ row }) => {
        const doc = row.original;
        return (
          <RowActions>
            <RowActionButton label="Ver detalle" tone="view" onClick={() => onOpenDetail(doc.id)}>
              <Eye className="h-4 w-4" />
            </RowActionButton>
            {canPrintDocument ? <RowActionButton label="Imprimir" onClick={() => onPrint(doc)} disabled={Boolean(printingDocumentId || downloadingDocumentId)}>{printingDocumentId === doc.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}</RowActionButton> : null}
            {canPrintDocument ? (
              <RowActionButton label="Descargar PDF" onClick={() => onDownloadPdf(doc)} disabled={Boolean(printingDocumentId || downloadingDocumentId)}>
                {downloadingDocumentId === doc.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              </RowActionButton>
            ) : null}
            {renderDocumentActionMenu(doc)}
          </RowActions>
        );
      },
      meta: {
        className: "w-[144px] min-w-[144px] text-right",
        cellClassName: "py-2.5 whitespace-nowrap",
      },
    },
  ], [
    cashRegisteredDocumentIds,
    canPrintDocument,
    onOpenDetail,
    onPrint,
    onDownloadPdf,
    downloadingDocumentId,
    printingDocumentId,
    technicianNamesById,
    renderDocumentActionMenu,
  ]);

  return (
    <>
      <div className="stock-table-cards md:hidden" data-testid="documents-mobile-list" data-table-id="documents-list" data-table-pattern="list" data-table-layout="custom-cards">
        {!isLoading && !errorMessage && documents.map((doc) => {
          const recipient = resolveDocumentRecipient(doc);
          const details=[recipient.secondaryName,doc.technician_id?`Técnico: ${technicianNamesById.get(doc.technician_id)??"Técnico eliminado"}`:null,doc.internal_remito_type?INTERNAL_REMITO_LABEL[doc.internal_remito_type]:null].filter(Boolean).join(" · ");
          return (
            <Card key={doc.id} className={`stock-table-card space-y-3 ${documentRowHighlight(doc, cashRegisteredDocumentIds.has(doc.id))}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0"><p className="font-mono text-sm font-semibold">{formatNumber(doc.document_number, doc.point_of_sale)}</p><p className="text-xs font-medium text-muted-foreground">{displayDocumentType(doc)}</p><p className="break-words text-sm font-medium">{recipient.primaryName}</p>{details?<p className="break-words text-xs text-muted-foreground">{details}</p>:null}{doc.external_invoice_status==="ACTIVE"&&doc.external_invoice_number?<p className="text-xs text-muted-foreground">Factura A: {doc.external_invoice_number}</p>:null}</div>
                <StatusBadge tone={DOCUMENT_STATUS_TONE[doc.status]}>{STATUS_LABEL[doc.status]}</StatusBadge>
              </div>
              {doc.doc_type === "REMITO" && doc.status === "EMITIDO" && cashRegisteredDocumentIds.has(doc.id) ? (
                <StatusBadge tone="success">Registrado en Caja</StatusBadge>
              ) : null}
              <div className="grid grid-cols-2 gap-3 text-sm"><div><p className="text-xs text-muted-foreground">Fecha</p><p>{formatBusinessDate(doc.issue_date)}</p></div><div className="text-right"><p className="text-xs text-muted-foreground">Total</p>{doc.customer_kind==="INTERNO"&&doc.doc_type!=="PRESUPUESTO"&&Number(doc.total)===0?<span className="text-xs text-muted-foreground">Sin precios</span>:<MoneyCell value={Number(doc.total)} />}</div></div>
              <div className="flex flex-wrap justify-end gap-1 border-t border-border/60 pt-3">
                <RowActionButton label="Ver detalle" tone="view" onClick={() => onOpenDetail(doc.id)}><Eye className="h-4 w-4" /></RowActionButton>
                {canPrintDocument ? <RowActionButton label="Imprimir" onClick={() => onPrint(doc)} disabled={Boolean(printingDocumentId || downloadingDocumentId)}>{printingDocumentId === doc.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}</RowActionButton> : null}
                {canPrintDocument ? <RowActionButton label="Descargar PDF" onClick={() => onDownloadPdf(doc)} disabled={Boolean(printingDocumentId || downloadingDocumentId)}>{downloadingDocumentId === doc.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}</RowActionButton> : null}
                {renderDocumentActionMenu(doc)}
                {doc.doc_type === "REMITO" && doc.status === "EMITIDO" && doc.customer_kind !== "INTERNO" && Number(doc.total) > 0 && canRegisterInCash && !cashRegisteredDocumentIds.has(doc.id) ? <RowActionButton label="Registrar en Caja" onClick={() => onRegisterInCash(doc)}><Banknote className="h-4 w-4" /></RowActionButton> : null}
              </div>
            </Card>
          );
        })}
        {isLoading ? <DataState variant="loading" title="Cargando documentos" /> : errorMessage ? <DataState variant="error" title="No se pudieron cargar los documentos" description={errorMessage} actionLabel="Reintentar" onAction={onRetry} /> : documents.length === 0 ? <Card className="border-dashed p-6 text-center text-sm text-muted-foreground">No hay documentos para mostrar</Card> : null}
      </div>
      <div className="hidden min-w-0 md:block">
        <DataTable tableId="documents-list" pattern="list" columns={columns} data={documents} isLoading={isLoading} errorMessage={errorMessage} onRetry={onRetry} emptyMessage="No hay documentos para mostrar" rowClassName={(doc) => `${documentRowHighlight(doc, cashRegisteredDocumentIds.has(doc.id))}`} reserveEmptyRows={pageSize} />
      </div>
    </>
  );
}
