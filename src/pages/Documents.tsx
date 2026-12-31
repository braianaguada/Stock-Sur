import { DocumentSaveRecoveryNotice } from "@/features/documents/components/DocumentSaveRecoveryNotice";
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { getEffectiveIdentityKey } from "@/contexts/auth-query-lifecycle";
import { useRemitoWorkflowCapability } from "@/features/documents/hooks/useRemitoWorkflow";
import { isDocumentId } from "@/features/documents/lib/remito-workflow";
import { InternalMaterialWithdrawalDialog } from "@/features/documents/components/InternalMaterialWithdrawalDialog";
import { fetchInternalMaterialContext,useInternalMaterialCapability } from "@/features/documents/internal-material";
import { RemitoReturnEditor } from "@/features/documents/components/RemitoReturnEditor";
import { RemitoReturnStatusPanel } from "@/features/documents/components/RemitoReturnStatusPanel";
import { AppLayout } from "@/components/AppLayout";
import { CompanyAccessNotice } from "@/components/common/CompanyAccessNotice";
import { DataTablePagination } from "@/components/data-table/DataTablePagination";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCompanyBrand } from "@/contexts/company-brand-context";
import { useToast } from "@/hooks/use-toast";
import { useSearch } from "@/hooks/useSearch";
import { isDateFilter, isOneOf, tablePreferenceScope, useScopedTablePreference } from "@/hooks/useScopedTablePreference";
import { getErrorMessage } from "@/lib/errors";
import {
  canCloneBudgetToRemito,
  canCreateCashSale,
  canCreateDocumentDraft,
  canEditDocumentDraft,
  canIssueRemito,
  canPrintDocument,
  canTransitionDocumentTo,
} from "@/lib/permissions";
import { queryKeys } from "@/lib/query-keys";
import { DocumentPrintWorkspace, type DocumentPrintJob } from "@/features/documents/components/DocumentPrintWorkspace";
import { fetchAllPages } from "@/lib/supabase-pagination";
import { usePdfDownloadFeedback } from "@/components/common/PdfDownloadFeedback";
import { savePrintHtmlAsPdf } from "@/lib/pdf-download";
import { Copy, Link2, MessageCircle, Plus, Unlink, PackageCheck, Truck } from "lucide-react";
import { PageContainer, PageHeader } from "@/components/ui/page";
import { DOC_LABEL, EMPTY_LINE } from "@/features/documents/constants";
import { validateManualLineCatalogLink, quotedLinesTotal, quotedLineTotal } from "@/features/documents/lib/manual-budget-lines";
import { fetchBudgetConversionLines, type BudgetConversionLine } from "@/features/documents/lib/budget-conversion-links";
import { BudgetConversionDialog } from "@/features/documents/components/BudgetConversionDialog";
import { invalidateDocumentQueries, invalidateStockQueries } from "@/lib/invalidate";
import { DocumentsDataTable } from "@/features/documents/components/DocumentsDataTable";
import { DocumentsListFilters } from "@/features/documents/components/DocumentsListFilters";
import {
  DocumentConfirmationDialog,
  type DocumentConfirmationTone,
} from "@/features/documents/components/DocumentConfirmationDialog";
import { RegisterDocumentInCashDialog } from "@/features/documents/components/RegisterDocumentInCashDialog";
import { offerIssuedRemitoCash } from "@/features/documents/api/offerIssuedRemitoCash";
import { registerCashSaleFromRemito } from "@/features/cash/api/registerCashSaleFromRemito";
import type { PaymentMethod } from "@/features/cash/types";
import { useDocumentsData } from "@/features/documents/hooks/useDocumentsData";
import { useDocumentDraftLoader } from "@/features/documents/hooks/useDocumentDraftLoader";
import { useDocumentsMutations } from "@/features/documents/hooks/useDocumentsMutations";
import { buildDocumentLineFromItem } from "@/features/documents/lib/buildDocumentLineFromItem";
import { inspectDraftPricing, applyDraftPriceChoice, hasVerifiedCatalogPrice } from "@/features/documents/lib/draft-price-review";
import { splitDocumentIncludedVat } from "@/features/documents/lib/included-vat";
import { customerPaymentTerms } from "@/features/documents/lib/payment-terms";
import { businessDateFromTimestamp } from "@/lib/formatters";
import { mergeComboDocumentLines } from "@/features/documents/lib/mergeComboDocumentLines";
import { DUPLICATE_DOCUMENT_CONFIRMATION } from "@/features/documents/lib/duplicate";
import { buildDocumentPrintHtml } from "@/features/documents/print";
import { documentHasVat, readDocumentVatDisplay, writeDocumentVatDisplay, type DocumentVatDisplay } from "@/features/documents/lib/presentation";
import { DocumentVatDisplayButton } from "@/features/documents/components/DocumentVatDisplayButton";
import { buildDocumentShareMessage, buildPublicDocumentUrl, type ShareableDocument } from "@/features/documents/share";
import { createDocumentShareLink, prepareIssuedBudgetShare } from "@/features/documents/lib/prepareIssuedBudgetShare";
import type {
  CustomerKind,
  DocRow,
  DocStatus,
  DocType,
  DocumentFormState,
  DocumentShareLink,
  InternalRemitoType,
  LineDraft,
} from "@/features/documents/types";
import { buildDocumentCustomerSnapshot, formatNumber } from "@/features/documents/utils";
import { buildComboLines } from "@/features/combos/lib/buildComboLines";
import { roundPrice } from "@/features/pricing/rounding";
import { buildWhatsAppUrl } from "@/features/services/share";

const PAGE_SIZE_OPTIONS = [10, 50, 100, 200] as const;

type PendingDocumentAction =
  | { kind: "change-price-list"; priceListId: string }
  | { kind: "annul"; documentId: string }
  | { kind: "issue"; documentId: string; isReturn: boolean }
  | { kind: "duplicate"; documentId: string; closePreview: boolean }
  ;

interface DocumentConfirmationCopy {
  title: string;
  description: string;
  confirmLabel: string;
  tone: DocumentConfirmationTone;
}

const DocumentsEditorDialog = lazy(async () => {
  const module = await import("@/features/documents/components/DocumentsEditorDialog");
  return { default: module.DocumentsEditorDialog };
});

const DocumentsPreviewDialog = lazy(async () => {
  const module = await import("@/features/documents/components/DocumentsPreviewDialog");
  return { default: module.DocumentsPreviewDialog };
});

function DocumentsDialogLoader() {
  return (
    <div className="flex items-center justify-center py-12 text-sm text-muted-foreground">
      Cargando documento...
    </div>
  );
}

function buildEmptyDocumentForm(defaultPointOfSale: number, defaultCustomerId = ""): DocumentFormState {
  return {
    recipient_type: defaultCustomerId ? "REGISTERED" : "OCCASIONAL",
    doc_type: "PRESUPUESTO",
    point_of_sale: defaultPointOfSale,
    customer_id: defaultCustomerId,
    technician_id: "",
    service_id: "",
    customer_name: defaultCustomerId ? "" : "Cliente ocasional",
    customer_tax_condition: "",
    customer_tax_id: "",
    customer_kind: "GENERAL" as CustomerKind,
    internal_remito_type: "" as InternalRemitoType | "",
    payment_terms: "",
    delivery_address: "",
    salesperson: "",
    valid_until: "",
    price_list_id: "",
    notes: "",
  };
}

export default function DocumentsPage() {
  const { user, actorUser, impersonationMeta, roles, currentCompany, companyRoleCodes, companyPermissionCodes = [], loading: authLoading, switchingCompany } = useAuth();
  const companyContext = useRef(currentCompany?.id);
  companyContext.current = currentCompany?.id;
  const canRegisterInCash = canCreateCashSale(roles, { companyRoleCodes, companyPermissionCodes });
  const cashOfferScope = useRef({ companyId: currentCompany?.id, allowed: false });
  const cashScopeAllowed = canRegisterInCash && !switchingCompany && !authLoading;
  if (cashOfferScope.current.companyId !== currentCompany?.id || cashOfferScope.current.allowed !== cashScopeAllowed) {
    cashOfferScope.current = { companyId: currentCompany?.id, allowed: cashScopeAllowed };
  }
  const cashOfferContext = cashOfferScope.current;
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const workflowIdentity = getEffectiveIdentityKey({ actorUserId: actorUser?.id ?? null, effectiveUserId: user?.id ?? null, impersonationId: impersonationMeta?.impersonationId ?? null });
  const scope = workflowIdentity + ":" + [...roles].sort().join(",") + ":" + [...companyPermissionCodes].sort().join(",");
  const workflowCompany = !authLoading && !switchingCompany ? currentCompany?.id ?? null : null;
  const workflow = useRemitoWorkflowCapability(workflowCompany, scope);
  const internalCapability=useInternalMaterialCapability(workflowCompany,scope);
  const internalCreate=internalCapability.isSuccess && !internalCapability.error && internalCapability.data?.can_create===true;
  const internalEdit=internalCapability.data?.can_edit===true;
  const internalIssue=internalCapability.data?.can_issue===true;
  const internalNew=searchParams.get("new")==="internal-withdrawal";
  const internalRequestParam=searchParams.get("request_id");
  const internalRequest=isDocumentId(internalRequestParam)?internalRequestParam:null;
  const internalDocParam=searchParams.get("internal_document_id");
  const internalDocId=isDocumentId(internalDocParam)?internalDocParam:null;
  useEffect(()=>{if(internalNew&&!internalRequest)setSearchParams(old=>{const next=new URLSearchParams(old);next.set("request_id",crypto.randomUUID());return next;},{replace:true});},[internalNew,internalRequest,setSearchParams]);
  const workflowCapability = workflow.error ? null : workflow.data;
  const canCreateRemito = workflowCapability?.can_create === true;
  const canEditRemito = workflowCapability?.can_edit === true;
  const canIssueSafeRemito = workflowCapability?.can_issue === true;
  const canAnnulSafeRemito = workflowCapability?.can_annul === true;
  const returnOriginParam = searchParams.get("return_origin");
  const returnIdParam = searchParams.get("return_id");
  const returnRequestParam = searchParams.get("return_request");
  const returnOriginId = isDocumentId(returnOriginParam) ? returnOriginParam : null;
  const returnId = isDocumentId(returnIdParam) ? returnIdParam : null;
  const returnRequest = isDocumentId(returnRequestParam) ? returnRequestParam : null;
  const workflowContext = useRef({ company: workflowCompany, scope });
  if (workflowContext.current.company !== workflowCompany || workflowContext.current.scope !== scope) workflowContext.current = { company: workflowCompany, scope };
  const activeWorkflowContext = workflowContext.current;
  const isCurrentWorkflow = () => Boolean(workflowCompany && workflowContext.current === activeWorkflowContext);
  const previousWorkflowCompany = useRef<string | null>(null);
  useEffect(() => {
    if (!workflowCompany || !user?.id) return;
    if (previousWorkflowCompany.current && previousWorkflowCompany.current !== workflowCompany + ":" + workflowIdentity) setSearchParams(old => {
      const next = new URLSearchParams(old); ["document_id","return_origin","return_id","return_request","request_id","internal_document_id"].forEach(key => next.delete(key)); if(next.get("new")==="internal-withdrawal")next.delete("new"); return next;
    }, { replace: true });
    previousWorkflowCompany.current = workflowCompany + ":" + workflowIdentity;
  }, [workflowCompany, workflowIdentity, user?.id, setSearchParams]);
  useEffect(() => {
    if (returnOriginId && !returnRequest) setSearchParams(old => { const next = new URLSearchParams(old); next.set("return_request", crypto.randomUUID()); return next; }, { replace: true });
  }, [returnOriginId, returnRequest, setSearchParams]);

  const quickLinkConsumed = useRef(false);
  const navigate = useNavigate();
  const { settings: companySettings } = useCompanyBrand();
  const defaultPointOfSale = companySettings.default_point_of_sale ?? 1;
  const priceRoundingConfig = useMemo(
    () => ({
      enabled: companySettings.price_rounding_enabled,
      increment: companySettings.price_rounding_increment,
    }),
    [companySettings.price_rounding_enabled, companySettings.price_rounding_increment],
  );

  const { search, setSearch, trimmedSearch } = useSearch("", `${workflowCompany ?? ""}:${scope}`);
  const preferences = tablePreferenceScope("documents", currentCompany?.id, user?.id);
  const [typeFilter, setTypeFilter] = useScopedTablePreference<DocType | "ALL">(preferences, "type", "ALL", isOneOf(["ALL", "PRESUPUESTO", "REMITO", "REMITO_DEVOLUCION"] as const));
  const [statusFilter, setStatusFilter] = useScopedTablePreference<DocStatus | "ALL">(preferences, "status", "ALL", isOneOf(["ALL", "BORRADOR", "ENVIADO", "APROBADO", "RECHAZADO", "EMITIDO", "ANULADO"] as const));
  const [customerFilter, setCustomerFilter] = useState("ALL");
  const [technicianFilter, setTechnicianFilter] = useState("ALL");
  const [dateFrom, setDateFrom] = useScopedTablePreference(preferences, "date-from", "", isDateFilter);
  const [dateTo, setDateTo] = useScopedTablePreference(preferences, "date-to", "", isDateFilter);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const [openingDraftId, setOpeningDraftId] = useState<string | null>(null);
  const draftOpenRequest = useRef(0);
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const detailCompany = useRef(currentCompany?.id);
  useEffect(() => {
    if (detailCompany.current !== currentCompany?.id) {
      detailCompany.current = currentCompany?.id;
      setDetailOpen(false);
      setSelectedDocId(null);
      draftOpenRequest.current += 1;
      setOpeningDraftId(null);
    }
  }, [currentCompany?.id]);
  const [cashDocument, setCashDocument] = useState<DocRow | null>(null);
  const [registerCashOpen, setRegisterCashOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<PendingDocumentAction | null>(null);
  const [shareDocument, setShareDocument] = useState<ShareableDocument | null>(null);
  const activeShare = useRef<{ companyId: string; documentId: string } | null>(null);
  const [shareCustomerId, setShareCustomerId] = useState("");
  const [sharePhone, setSharePhone] = useState("");
  const [shareLink, setShareLink] = useState<DocumentShareLink | null>(null);
  const [shareMessageText, setShareMessageText] = useState("");
  const [shareLinkLoading, setShareLinkLoading] = useState(false);
  const [, setVatDisplayRevision] = useState(0);
  const getVatDisplay = (documentId: string) => readDocumentVatDisplay(currentCompany?.id, documentId);
  const changeVatDisplay = (documentId: string, value: DocumentVatDisplay) => {
    writeDocumentVatDisplay(currentCompany?.id, documentId, value);
    setVatDisplayRevision((revision) => revision + 1);
  };
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [documentsPage, setDocumentsPage] = useState(1);
  const [documentsPageSize, setDocumentsPageSize] = useScopedTablePreference(preferences, "page-size", 10, isOneOf(PAGE_SIZE_OPTIONS));
  const { feedback: downloadFeedback, onSaved: onPdfSaved } = usePdfDownloadFeedback(currentCompany?.id ?? null);
  const [downloadingDocumentId, setDownloadingDocumentId] = useState<string | null>(null);
  const [printingDocumentId, setPrintingDocumentId] = useState<string | null>(null);
  const outputLock = useRef(false);
  const printRequest = useRef(0);
  const [printJob, setPrintJob] = useState<(DocumentPrintJob & { doc: DocRow; company: string; scope: string }) | null>(null);
  useEffect(() => {
    if (printJob && (printJob.company !== workflowCompany || printJob.scope !== scope)) {
      printRequest.current += 1;
      setPrintJob(null);
      outputLock.current = false;
      setPrintingDocumentId(null);
    }
  }, [printJob, workflowCompany, scope]);
  const [draftForm, setDraftForm] = useState<DocumentFormState>(() =>
    buildEmptyDocumentForm(defaultPointOfSale),
  );
  const [lines, setLines] = useState<LineDraft[]>([]);
  const [draftVatDisplay, setDraftVatDisplay] = useState<DocumentVatDisplay>("detailed");
  const [remitoPurposeOpen, setRemitoPurposeOpen] = useState(false);
  const [manualListSelected, setManualListSelected] = useState(false);
  const [draftCompanyId, setDraftCompanyId] = useState<string | null>(null);
  const [conversionCandidate, setConversionCandidate] = useState<{ companyId: string; document: DocRow; lines: BudgetConversionLine[] } | null>(null);
  const conversionPreparing = useRef(false);

  const {
    customers,
    recipientDataError,
    refetchRecipients,
    technicians,
    salespeople,
    allTechnicians,
    serviceOptions,
    items,
    priceLists,
    availableItems,
    itemAliases,
    itemAliasesError,
    refetchItemAliases,
    stockError,
    refetchStock,
    priceByItem,
    priceListItemByItemId,
    documents,
    documentsPagination,
    documentsError,
    refetchDocuments,
    isLoading,
    selectedLines,
    selectedEvents,
    detailLoading, detailError, refetchDetail,
    historyLoading, historyError, refetchHistory,
    eventUserNamesById,
    cashRegisteredDocumentIds,
    selectedDocumentClosureClosed,
    selectedDocument,
    sourceDocumentLabel,
    sourceDocument,
    combos,
    comboLinesByComboId, combosUnavailable, refetchCombos,
  } = useDocumentsData({
    page: documentsPage,
    pageSize: documentsPageSize,
    editorOpen: dialogOpen,
    search: trimmedSearch,
    typeFilter,
    statusFilter,
    customerFilter,
    technicianFilter,
    dateFrom,
    dateTo,
    selectedDocId,
    selectedPriceListId: draftForm.price_list_id,
    currentCompanyId: currentCompany?.id ?? null,
    rounding: priceRoundingConfig,
  });

  const documentsById = useMemo(
    () => new Map([...documents, ...(sourceDocument ? [sourceDocument] : []), ...(selectedDocument ? [selectedDocument] : [])].map((document) => [document.id, document])),
    [documents, selectedDocument, sourceDocument],
  );
  const editingSourceDocumentLabel = useMemo(() => {
    if (!editingDocId) return null;
    const document = documentsById.get(editingDocId);
    if (!document?.source_document_id) return null;
    if (document.source_document_number_snapshot && document.source_document_type) {
      return `${document.source_document_type} ${document.source_document_number_snapshot}`;
    }
    const source = documentsById.get(document.source_document_id);
    return source ? `${source.doc_type} ${formatNumber(source.document_number, source.point_of_sale)}` : null;
  }, [documentsById, editingDocId]);
  const itemsById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const combosById = useMemo(() => new Map(combos.map((combo) => [combo.id, combo])), [combos]);
  const totalDraft = useMemo(() => quotedLinesTotal(lines), [lines]);
  // All operational prices use the same company rounding as Ítems, Precios and the quick-price tool.
  const applyRounding = useCallback((price: number) => roundPrice(price, priceRoundingConfig), [priceRoundingConfig]);
  const itemsQueryKey = queryKeys.documents.items(currentCompany?.id ?? null);
  const listsQueryKey = queryKeys.documents.priceLists(currentCompany?.id ?? null);
  const pricesQueryKey = queryKeys.documents.priceListItems(currentCompany?.id ?? null, draftForm.price_list_id);
  const itemsQueryState = queryClient.getQueryState(itemsQueryKey);
  const listsQueryState = queryClient.getQueryState(listsQueryKey);
  const pricesQueryState = queryClient.getQueryState(pricesQueryKey);
  const draftPriceReview = useMemo(() => inspectDraftPricing({
    lines, items: itemsById, prices: priceListItemByItemId, rounding: priceRoundingConfig,
    ready: itemsQueryState?.status === "success" && itemsQueryState?.fetchStatus === "idle" && pricesQueryState?.status === "success" && pricesQueryState?.fetchStatus === "idle",
  }), [lines, itemsById, priceListItemByItemId, priceRoundingConfig, itemsQueryState?.status, itemsQueryState?.fetchStatus, pricesQueryState?.status, pricesQueryState?.fetchStatus]);
  const priceReviewUnresolved = draftPriceReview.changes.length > 0 || draftPriceReview.blocked.length > 0;
  useEffect(() => {
    if (!isLoading && !documentsError && documentsPagination.page !== documentsPage) {
      setDocumentsPage(documentsPagination.page);
    }
  }, [isLoading, documentsError, documentsPagination.page, documentsPage]);
  const linkedDocumentId = searchParams.get("document_id");
  const needsInternalContext=selectedDocument?.internal_remito_type==="MATERIALES_TRABAJO"||(selectedDocument?.doc_type==="REMITO_DEVOLUCION"&&sourceDocument?.internal_remito_type==="MATERIALES_TRABAJO");
  const internalContextQuery=useQuery({queryKey:["internal-material-context",workflowCompany,scope,selectedDocument?.id],enabled:Boolean(workflowCompany&&selectedDocument?.id&&needsInternalContext&&internalCapability.isSuccess),retry:false,queryFn:()=>fetchInternalMaterialContext(workflowCompany!,selectedDocument!.id)});
  const internalContext=internalContextQuery.data ? {...internalContextQuery.data,destination:internalContextQuery.data.destination??null}:null;
  const serviceOptionsById = useMemo(
    () => new Map(serviceOptions.map((service) => [service.id, service])),
    [serviceOptions],
  );
  const selectedServiceOption = selectedDocument?.service_id
    ? serviceOptionsById.get(selectedDocument.service_id) ?? null
    : null;
  useEffect(() => {
    if (returnOriginId || internalNew) { setDetailOpen(false); return; }
    if (!linkedDocumentId) return;
    setSelectedDocId(linkedDocumentId);
    setDetailOpen(true);
  }, [linkedDocumentId, returnOriginId,internalNew]);
  const openDocumentDetail = (documentId: string, replace = false) => {
    draftOpenRequest.current += 1; setOpeningDraftId(null);
    setSelectedDocId(documentId); setDetailOpen(true); setDialogOpen(false);
    setSearchParams(old => { const next = new URLSearchParams(old); ["return_origin","return_id","return_request","request_id","internal_document_id"].forEach(key => next.delete(key)); if(next.get("new")==="internal-withdrawal")next.delete("new"); next.set("document_id", documentId); return next; }, { replace });
  };
  const openInternalWithdrawal=(documentId?:string)=>{
    if(!(documentId?internalEdit:internalCreate)||!workflowCompany||!isCurrentWorkflow())return;
    setDialogOpen(false);setDetailOpen(false);setSelectedDocId(null);
    setSearchParams(old=>{const next=new URLSearchParams(old);["document_id","return_origin","return_id","return_request","internal_document_id"].forEach(k=>next.delete(k));next.set("new","internal-withdrawal");next.set("request_id",crypto.randomUUID());if(documentId)next.set("internal_document_id",documentId);return next;});
  };
  const closeInternalWithdrawal=()=>{
    if(internalDocId){openDocumentDetail(internalDocId,true);return;}
    setSearchParams(old=>{const next=new URLSearchParams(old);["new","request_id","internal_document_id"].forEach(k=>next.delete(k));return next;},{replace:true});
  };
  const closeDocumentDetail = () => {
    setDetailOpen(false); setSelectedDocId(null);
    setSearchParams(old => { const next = new URLSearchParams(old); next.delete("document_id"); return next; }, { replace: true });
  };
  const openReturnEditor = (originId: string, draftId?: string) => {
    if (!workflowCapability || !(draftId ? canEditRemito : canCreateRemito) || !workflowCompany) {
      toast({ title: "Flujo de devolución no disponible", description: "Se requiere la actualización segura y el permiso correspondiente.", variant: "destructive" }); return;
    }
    if (!isDocumentId(originId) || (draftId && !isDocumentId(draftId))) return;
    setDialogOpen(false); setDetailOpen(false);
    setSearchParams(old => { const next = new URLSearchParams(old); next.set("document_id", draftId ?? originId); next.set("return_origin", originId); if (draftId) next.set("return_id", draftId); else next.delete("return_id"); next.set("return_request", crypto.randomUUID()); return next; });
  };
  const refreshReturnWorkflow = () => void Promise.all([invalidateDocumentQueries(queryClient), invalidateStockQueries(queryClient), queryClient.invalidateQueries({ queryKey: ["cash-sales"] }), queryClient.invalidateQueries({ queryKey: ["cash-adjustments"] }), queryClient.invalidateQueries({ queryKey: ["cash-closure"] }),queryClient.invalidateQueries({queryKey:["service-jobs","work-materials",workflowCompany]})]);


  useEffect(() => {
    setDocumentsPage(1);
  }, [trimmedSearch, typeFilter, statusFilter, customerFilter, technicianFilter, dateFrom, dateTo, documentsPageSize, currentCompany?.id]);

  useEffect(() => {
    if (!dialogOpen || editingDocId || manualListSelected || draftForm.price_list_id || priceLists.length === 0) return;
    setDraftForm((previousForm) => ({ ...previousForm, price_list_id: priceLists[0].id }));
  }, [dialogOpen, editingDocId, manualListSelected, draftForm.price_list_id, priceLists]);


  const resetDraftForm = useCallback(() => {
    setEditingDocId(null);
    setDraftCompanyId(null);
    setManualListSelected(false);
    setDraftVatDisplay("detailed");
    setDraftForm(buildEmptyDocumentForm(defaultPointOfSale));
    setLines([]);
  }, [defaultPointOfSale]);

  useEffect(() => {
    if (!dialogOpen || draftCompanyId === currentCompany?.id) return;
    // A free-text draft has no foreign item IDs to catch a company switch.
    // Never re-use an open draft against a different company.
    setDialogOpen(false);
    setEditingDocId(null);
    setDraftCompanyId(null);
    setManualListSelected(false);
    setDraftForm(buildEmptyDocumentForm(defaultPointOfSale));
    setLines([]);
  }, [dialogOpen, draftCompanyId, currentCompany?.id, defaultPointOfSale]);

  const loadDraftForEditing = useDocumentDraftLoader({ documentsById, currentCompanyId: currentCompany?.id ?? null });

  const openCreateDialog = useCallback((docType: "PRESUPUESTO" | "REMITO", quick = false) => {
    if (!currentCompany || !canCreateDocumentDraft(roles) || (docType === "REMITO" && !canCreateRemito)) return;
    draftOpenRequest.current += 1; setOpeningDraftId(null);
    resetDraftForm();
    setManualListSelected(quick);
    setDraftCompanyId(currentCompany.id);
    setDraftForm({ ...buildEmptyDocumentForm(defaultPointOfSale), doc_type: docType, price_list_id: quick ? "" : priceLists[0]?.id ?? "" });
    setDialogOpen(true);
  }, [currentCompany, roles, resetDraftForm, defaultPointOfSale, priceLists, canCreateRemito]);

  useEffect(() => {
    if (searchParams.get("new") !== "quick-budget") { quickLinkConsumed.current = false; return; }
    if (authLoading || switchingCompany || quickLinkConsumed.current) return;
    quickLinkConsumed.current = true;
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete("new");
    setSearchParams(nextParams, { replace: true });
    if (linkedDocumentId || dialogOpen || detailOpen) return;
    if (currentCompany && canCreateDocumentDraft(roles)) openCreateDialog("PRESUPUESTO", true);
    else toast({ title: "No podés crear un presupuesto rápido", description: "Seleccioná una empresa activa con permiso para crear documentos.", variant: "destructive" });
  }, [authLoading, switchingCompany, searchParams, setSearchParams, linkedDocumentId, dialogOpen, detailOpen, currentCompany, roles, openCreateDialog, toast]);

  const openEditDialog = async (documentId: string) => {
    const known = documentsById.get(documentId) ?? (selectedDocument?.id === documentId ? selectedDocument : null);
    if(known?.doc_type==="REMITO"&&known.internal_remito_type==="MATERIALES_TRABAJO"&&known.status==="BORRADOR"&&internalEdit){openInternalWithdrawal(documentId);return;}
    if (!canEditDocumentDraft(roles)) return;
    if (known?.doc_type === "REMITO_DEVOLUCION") {
      const origin = known.origin_document_id ?? known.source_document_id;
      if (origin && known.status === "BORRADOR") openReturnEditor(origin, documentId);
      else toast({ title: "Devolución no editable", description: "No se pudo comprobar el remito de origen.", variant: "destructive" });
      return;
    }
    if (known?.doc_type === "REMITO" && (!canEditRemito || known.internal_remito_type === "MATERIALES_TRABAJO")) {
      toast({ title: "Borrador de remito protegido", description: "Los retiros de materiales de Trabajo se revisan y emiten desde su ficha o el trabajo asociado.", variant: "destructive" }); return;
    }
    const request = ++draftOpenRequest.current;
    setOpeningDraftId(documentId);
    try {
      const draft = await loadDraftForEditing(documentId);
      if (request !== draftOpenRequest.current || companyContext.current !== currentCompany?.id) return;
      if (draft.form.doc_type === "REMITO_DEVOLUCION") throw Error("Abrí la ficha de devolución para verificar el remito original antes de editar.");
      if(draft.form.doc_type==="REMITO"&&draft.form.internal_remito_type==="MATERIALES_TRABAJO"&&internalEdit){openInternalWithdrawal(documentId);return;}
      if (draft.form.doc_type === "REMITO" && (!canEditRemito || draft.form.internal_remito_type === "MATERIALES_TRABAJO")) throw Error("Borrador de remito protegido. Revisalo desde la ficha.");
      setSelectedDocId(documentId);
      setDraftCompanyId(currentCompany?.id ?? null);
      setEditingDocId(draft.editingDocId);
      setManualListSelected(draft.form.doc_type === "PRESUPUESTO" && !draft.form.price_list_id);
      setDraftForm(draft.form);
      setDraftVatDisplay(readDocumentVatDisplay(currentCompany?.id, draft.editingDocId));
      setLines(draft.lines);
      setDetailOpen(false);
      setDialogOpen(true);
    } catch (error) {
      if (request === draftOpenRequest.current) toast({ title: "No se pudo abrir el borrador", description: getErrorMessage(error), variant: "destructive" });
    } finally {
      if (request === draftOpenRequest.current) setOpeningDraftId(null);
    }
  };

  const cashRegisteredIdsRef = useRef(cashRegisteredDocumentIds);
  cashRegisteredIdsRef.current = cashRegisteredDocumentIds;

  const {
    upsertDraftMutation,
    saveAttempt,
    issueMutation,
    transitionMutation,
    cloneAsRemitoMutation,
    duplicateDocumentMutation,
  } = useDocumentsMutations({
    defaultPointOfSale,
    currentCompanyId: currentCompany?.id ?? null,
    userId: user?.id,
    actorId: actorUser?.id ?? user?.id,
    documents: Array.from(documentsById.values()),
    customers,
    technicians,
    serviceOptions,
    lines,
    draftForm,
    totalDraft,
    editingDocId,
    editorOpen: dialogOpen,
    remitoWorkflow: workflowCapability,
    catalogItems: items,
    priceByItem,
    priceListItemByItemId,
    priceRoundingConfig,
    resetDraftForm,
    setDialogOpen,
    toast,
    onRemitoCreated: (documentId) => {
      if (isCurrentWorkflow()) void openEditDialog(documentId);
    },
    onRemitoIssued: (documentId) => {
      if (!isCurrentWorkflow()) return;
      openDocumentDetail(documentId, true);
      if(documentsById.get(documentId)?.customer_kind==="INTERNO"||selectedDocument?.id===documentId&&selectedDocument?.customer_kind==="INTERNO")return;
      void offerIssuedRemitoCash({
        companyId: currentCompany?.id ?? null,
        documentId,
        isCurrentContext: () => cashOfferContext.allowed && cashOfferScope.current === cashOfferContext,
        isAlreadyRegistered: (id) => cashRegisteredIdsRef.current.has(id),
        onOpen: openRegisterInCash,
        onError: () => toast({ title: "Remito emitido", description: "No se pudo abrir Caja. Podés registrarlo desde las acciones del remito, si corresponde.", variant: "destructive" }),
      });
    },
  });

  const prepareBudgetConversion = async (documentId: string) => {
    const companyId = currentCompany?.id;
    const source = documentsById.get(documentId);
    if (!companyId || !source || !canCloneBudgetToRemito(roles) || !canCreateRemito || !isCurrentWorkflow() || conversionPreparing.current ||
      cloneAsRemitoMutation.isPending || conversionCandidate) return;
    conversionPreparing.current = true;
    try {
      const sourceLines = await fetchBudgetConversionLines(documentId);
      if (companyContext.current !== companyId) return;
      if (!source.price_list_id || sourceLines.some(line => !line.item_id)) {
        setConversionCandidate({ companyId, document: source, lines: sourceLines });
      } else {
        cloneAsRemitoMutation.mutate(documentId);
      }
    } catch (error) {
      if (companyContext.current === companyId) toast({ title: "No se pudo preparar la conversión", description: getErrorMessage(error), variant: "destructive" });
    } finally {
      conversionPreparing.current = false;
    }
  };

  useEffect(() => {
    if (conversionCandidate && conversionCandidate.companyId !== currentCompany?.id) setConversionCandidate(null);
  }, [conversionCandidate, currentCompany?.id]);



  const registerCashMutation = useMutation({
    mutationFn: ({ document, paymentMethod, externalInvoiceNumber }: { document: DocRow; paymentMethod: PaymentMethod; externalInvoiceNumber: string }) => {
      if (!currentCompany?.id || !isCurrentWorkflow() || document.customer_kind === "INTERNO" || !canRegisterInCash) throw new Error("No se puede registrar este remito en Caja.");
      return registerCashSaleFromRemito({
        companyId: currentCompany.id,
        documentId: document.id,
        paymentMethod,
        externalInvoiceNumber,
      });
    },
    onSuccess: async (_sale, variables) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["documents", currentCompany?.id ?? "no-company"] }),
        queryClient.invalidateQueries({ queryKey: queryKeys.documents.detail(currentCompany?.id ?? null, variables.document.id) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.documents.events(currentCompany?.id ?? null, variables.document.id) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.documents.cashUsage(currentCompany?.id ?? null) }),
        queryClient.invalidateQueries({ queryKey: ["cash-sales", currentCompany?.id ?? "no-company"] }),
        queryClient.invalidateQueries({ queryKey: queryKeys.customers.accountSummary(currentCompany?.id ?? null, variables.document.customer_id) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.customers.accountEntries(currentCompany?.id ?? null, variables.document.customer_id) }),
      ]);
      if (!isCurrentWorkflow()) return;
      setRegisterCashOpen(false);
      setCashDocument(null);
      openDocumentDetail(variables.document.id, true);
      toast({
        title: "Registrado en Caja",
        description: selectedDocumentClosureClosed
          ? "El movimiento quedó posterior al cierre existente, sin reabrirlo."
          : "El movimiento quedó asociado al remito.",
      });
    },
    onError: (error) => {
      toast({ title: "No se pudo registrar en Caja", description: getErrorMessage(error), variant: "destructive" });
    },
  });

  const openRegisterInCash = (document: DocRow) => {
    if (!canRegisterInCash || !isCurrentWorkflow() || document.customer_kind === "INTERNO" || document.doc_type !== "REMITO" || document.status !== "EMITIDO" || Number(document.total) <= 0) return;
    setDetailOpen(false);
    setSelectedDocId(document.id);
    setCashDocument(document);
    setRegisterCashOpen(true);
  };

  const applyPickItemToLines = (draftLines: LineDraft[], index: number, itemId: string) => {
    if (!draftLines[index]) return;

    if (!itemId) {
      const current = draftLines[index];
      draftLines[index] = {
        ...current,
        item_id: null,
        sku_snapshot: "",
        unit: current.unit || "un",
        pricing_mode: "MANUAL_PRICE",
        suggested_unit_price: current.unit_price,
        base_cost_snapshot: null,
        list_flete_pct_snapshot: null,
        list_utilidad_pct_snapshot: null,
        list_impuesto_pct_snapshot: null,
        manual_margin_pct: null,
        price_overridden_by: null,
        price_overridden_at: null,
      };
      return;
    }

    const item = itemsById.get(itemId);
    if (!item) return;

    draftLines[index] = draftForm.price_list_id
      ? buildDocumentLineFromItem({
          item,
          quantity: draftLines[index].quantity,
          currentLine: draftLines[index],
          priceListRow: priceListItemByItemId.get(itemId),
          priceByItem,
          applyRounding,
          forceListPrice: true,
        })
      : buildDocumentLineFromItem({
          item,
          quantity: draftLines[index].quantity,
          currentLine: draftLines[index],
          applyRounding,
        });
  };

  const onAddItem = (itemId: string) => {
    if (!draftForm.price_list_id || !itemsById.has(itemId) || (pricesQueryState?.status !== "success" || pricesQueryState?.fetchStatus !== "idle") || !hasVerifiedCatalogPrice(priceListItemByItemId.get(itemId))) {
      toast({title:"Precio no confirmado", description:"Elegí una lista con precio disponible para este producto.", variant:"destructive"}); return;
    }
    setLines((previous) => {
      const existingIndex = previous.findIndex((l) => l.item_id === itemId);
      if (existingIndex >= 0) {
        const next = [...previous];
        next[existingIndex] = {
          ...next[existingIndex],
          quantity: (next[existingIndex].quantity || 0) + 1,
        };
        return next;
      }

      const next = [...previous];
      const index = next.length;
      next.push(EMPTY_LINE);
      applyPickItemToLines(next, index, itemId);
      return next;
    });
  };

  const onLinkManualLine = (index: number, itemId: string): boolean => {
    const manualLine = lines[index];
    const item = itemsById.get(itemId);
    const priceListRow = priceListItemByItemId.get(itemId);
    if (draftForm.doc_type !== "PRESUPUESTO" || !draftForm.price_list_id ||
      !manualLine || manualLine.item_id || !item || !priceListRow || pricesQueryState?.fetchStatus !== "idle" || !hasVerifiedCatalogPrice(priceListRow)) return false;
    try {
      validateManualLineCatalogLink(manualLine, item.unit);
      const linked = buildDocumentLineFromItem({
        item,
        quantity: manualLine.quantity,
        currentLine: { ...manualLine, pricing_mode: "MANUAL_PRICE" },
        priceListRow,
        priceByItem,
        applyRounding,
      });
      setLines(previous => previous.map((line, lineIndex) => lineIndex === index ? {
        ...linked,
        description: manualLine.description.trim() || linked.description,
        unit_price: manualLine.unit_price,
        pricing_mode: "MANUAL_PRICE",
        price_overridden_at: new Date().toISOString(),
        price_overridden_by: user?.id ?? null,
      } : line));
      toast({ title: "Producto vinculado al catálogo", description: "Se conservaron el precio cotizado y la cantidad." });
      return true;
    } catch (error) {
      toast({ title: "No se pudo vincular el producto", description: getErrorMessage(error), variant: "destructive" });
      return false;
    }
  };

  const onAddCombo = (comboId: string, quantity: number) => {
    const combo = combosById.get(comboId);
    if (combosUnavailable || !combo || !combo.is_active || !Number.isFinite(quantity) || quantity <= 0) return;
    const comboLines = comboLinesByComboId.get(comboId) ?? [];
    if (comboLines.length === 0) return;
    if (!draftForm.price_list_id || pricesQueryState?.fetchStatus !== "idle" || comboLines.some(line => !hasVerifiedCatalogPrice(priceListItemByItemId.get(line.item_id)) || !itemsById.has(line.item_id))) {
      toast({title:"Combo incompleto en esta lista",description:"Verificá los precios de todos sus productos antes de agregarlo.",variant:"destructive"});return;
    }
    const builtLines = buildComboLines({
      comboName: combo.name,
      lines: comboLines,
      multiplier: quantity,
      availableItems: items,
      priceByItem,
      priceListItemByItemId,
      applyRounding,
      nowIso: new Date().toISOString(),
      userId: user?.id,
    });
    setLines((previous) => mergeComboDocumentLines(previous, builtLines));
  };

  const onPriceListChange = (priceListId: string) => {
    if (priceListId === draftForm.price_list_id) return;

    const hasLoadedLines = lines.some(line => Boolean(line.item_id));

    if (hasLoadedLines && !priceListId) {
      toast({title:"El documento contiene productos del catálogo",description:"Elegí otra lista o quitá explícitamente los productos vinculados antes de trabajar sin lista.",variant:"destructive"}); return;
    }
    if (hasLoadedLines) {
      setPendingAction({ kind: "change-price-list", priceListId });
      return;
    }

    setManualListSelected(!priceListId);
    setDraftForm((previousForm) => ({ ...previousForm, price_list_id: priceListId }));
    setLines(previous => previous.filter(line => !line.item_id));
  };

  const confirmationCopy: DocumentConfirmationCopy | null = pendingAction
    ? (() => {
        switch (pendingAction.kind) {
          case "change-price-list":
            return {
              title: "Cambiar lista de precios",
              description:
                `Se conservarán todas las líneas y cantidades. Compararemos los precios de ${lines.filter(line => Boolean(line.item_id)).length} productos con la nueva lista; vos elegís conservar o actualizar los importes.`,
              confirmLabel: "Cambiar lista",
              tone: "warning",
            };
          case "annul":
            return {
              title: "Anular documento",
              description: "El documento quedara anulado y esta accion no se puede deshacer.",
              confirmLabel: "Anular documento",
              tone: "danger",
            };
          case "issue":
            return pendingAction.isReturn
              ? {
                  title: "Emitir devolucion",
                  description: "Se registrara el ingreso de stock por las cantidades cargadas.",
                  confirmLabel: "Emitir devolucion",
                  tone: "warning",
                }
              : {
                  title: "Emitir remito",
                  description:
                    "Se registrara la salida de stock. Verifica cliente, productos y cantidades antes de continuar.",
                  confirmLabel: "Emitir remito",
                  tone: "warning",
                };
          case "duplicate":
            return {
              title: "Duplicar documento",
              description: DUPLICATE_DOCUMENT_CONFIRMATION,
              confirmLabel: "Crear borrador",
              tone: "info",
            };

        }
      })()
    : null;

  const confirmPendingAction = () => {
    if (!pendingAction) return;
    const action = pendingAction;
    setPendingAction(null);

    switch (action.kind) {
      case "change-price-list":
        setManualListSelected(!action.priceListId);
        setDraftForm((previousForm) => ({ ...previousForm, price_list_id: action.priceListId }));
        break;
      case "annul": {
        const doc = documentsById.get(action.documentId) ?? (selectedDocument?.id === action.documentId ? selectedDocument : null);
        if (!doc || (doc.doc_type !== "PRESUPUESTO" && (!canAnnulSafeRemito || !isCurrentWorkflow()))) return;
        transitionMutation.mutate({ documentId: action.documentId, targetStatus: "ANULADO" }, { onSuccess: () => { if (isCurrentWorkflow()) openDocumentDetail(action.documentId, true); } });
        break;
      }
      case "issue":
        if (canIssueSafeRemito && !action.isReturn && isCurrentWorkflow()) issueMutation.mutate(action.documentId);
        break;
      case "duplicate":
        duplicateDocumentMutation.mutate(action.documentId, {
          onSuccess: (newDocumentId) => {
            if (action.closePreview) setDetailOpen(false);
            void openEditDialog(newDocumentId);
          },
        });
        break;
    }
  };

  const removeLine = (index: number) => {
    setLines((previousLines) => previousLines.filter((_, lineIndex) => lineIndex !== index));
  };

  const buildDraftPreviewHtml = () => {
    const existing = editingDocId ? documentsById.get(editingDocId) : null;
    const selectedCustomer = customers.find(customer => customer.id === draftForm.customer_id) ?? null;
    const snapshot = buildDocumentCustomerSnapshot({customerId:draftForm.customer_id,manualCustomerName:draftForm.customer_name,pickedCustomer:selectedCustomer,manualTaxId:draftForm.customer_tax_id,manualTaxCondition:draftForm.customer_tax_condition});
    const document: DocRow = {
      id: existing?.id ?? "", doc_type: draftForm.doc_type, status: "BORRADOR", point_of_sale: draftForm.point_of_sale,
      document_number: null, issue_date: existing?.issue_date ?? businessDateFromTimestamp(new Date().toISOString()),
      customer_id: snapshot.customer_id, customer_name: snapshot.customer_name, customer_tax_id: snapshot.customer_tax_id,
      customer_tax_condition: snapshot.customer_tax_condition, customer_kind:draftForm.customer_kind,
      internal_remito_type:draftForm.internal_remito_type || null, technician_id:draftForm.technician_id || null,
      service_id:draftForm.service_id || null, payment_terms:customerPaymentTerms(selectedCustomer),
      delivery_address:draftForm.delivery_address || null, salesperson:draftForm.salesperson || null,
      valid_until:draftForm.valid_until || null, price_list_id:draftForm.price_list_id || null,
      source_document_id:existing?.source_document_id ?? null, source_document_type:existing?.source_document_type ?? null,
      source_document_number_snapshot:existing?.source_document_number_snapshot ?? null, external_invoice_number:null,
      external_invoice_date:null,external_invoice_status:null,notes:draftForm.notes || null,
      ...splitDocumentIncludedVat(totalDraft), created_at:existing?.created_at ?? new Date().toISOString(),
    };
    return buildDocumentPrintHtml({document,lines:lines.map((line,index)=>({line_order:index+1,sku_snapshot:line.sku_snapshot||null,description:line.description,unit:line.unit,quantity:line.quantity,unit_price:line.unit_price,line_total:quotedLineTotal(line)})),companySettings,technicianName:technicians.find(technician=>technician.id===draftForm.technician_id)?.name ?? null,vatDisplay:draftVatDisplay});
  };

  const resolvePrintRecipient = async (document: DocRow, companyId: string | undefined): Promise<DocRow> => {
    if (document.doc_type !== "REMITO_DEVOLUCION") return document;
    const originId = document.origin_document_id ?? document.source_document_id;
    if (!companyId || !originId) throw Error("No se pudo verificar el origen de la devolución para imprimir.");
    const { data: origin, error } = await supabase.from("documents").select("id,customer_kind,technician_id,internal_remito_type").eq("company_id", companyId).eq("id", originId).maybeSingle();
    if (error || !origin || companyContext.current !== companyId) throw Error("No se pudo verificar el destinatario original.");
    return origin.customer_kind === "INTERNO" ? { ...document, customer_kind: "INTERNO", customer_id: null, customer_name: null, customer_tax_id: null, customer_tax_condition: null, technician_id: origin.technician_id, internal_remito_type: origin.internal_remito_type } : document;
  };
  const loadDocumentOutput = async (document: DocRow, companyId: string) => {
    // Fetch the exact authorized document again instead of mixing a stale table
    // header with freshly loaded lines. Fetch all pages, including long documents.
    const { data: header, error: headerError } = await supabase.from("documents")
      .select("id, doc_type, status, point_of_sale, document_number, issue_date, customer_id, technician_id, service_id, origin_document_id, customer_name, customer_tax_id, customer_tax_condition, customer_kind, internal_remito_type, payment_terms, delivery_address, salesperson, valid_until, price_list_id, source_document_id, source_document_type, source_document_number_snapshot, external_invoice_number, external_invoice_date, external_invoice_status, notes, subtotal, tax_total, total, created_at")
      .eq("company_id", companyId).eq("id", document.id).maybeSingle();
    if (headerError) throw headerError;
    if (!header) throw new Error("El documento ya no está disponible.");
    const printableDocument = await resolvePrintRecipient(header as DocRow, companyId);
    const lineRows = await fetchAllPages(() => supabase
      .from("document_lines")
      .select("line_order, sku_snapshot, description, unit, quantity, unit_price, line_total")
      .eq("document_id", document.id)
      .order("line_order").order("id"));
    if (lineRows.length === 0 && printableDocument.status !== "BORRADOR") {
      throw new Error("No se pudieron verificar las líneas del documento.");
    }
    let technicianName: string | null = null;
    if (printableDocument.technician_id) {
      const { data: technicianData, error: technicianError } = await supabase
        .from("technicians").select("name")
        .eq("company_id", companyId).eq("id", printableDocument.technician_id).maybeSingle();
      if (technicianError) throw technicianError;
      technicianName = technicianData?.name ?? null;
    }
    const internalContext=printableDocument.internal_remito_type==="MATERIALES_TRABAJO"
      ?await fetchInternalMaterialContext(companyId,document.id):null;
    if(printableDocument.internal_remito_type==="MATERIALES_TRABAJO"&&!internalContext)throw Error("No se pudo verificar el destino del retiro.");
    return { document: printableDocument, lines: lineRows, technicianName,internalContext:internalContext ? {...internalContext,destination:internalContext.destination??null}:null };
  };

  const closePrintJob = () => {
    printRequest.current += 1;
    outputLock.current = false;
    setPrintingDocumentId(null);
    setPrintJob(null);
  };

  const printDocument = async (document: DocRow) => {
    if (!workflowCompany || !isCurrentWorkflow() || !canPrintDocument(roles) || outputLock.current) return;
    const key = ++printRequest.current;
    const job = { key, doc: document, company: workflowCompany, scope, title: `${DOC_LABEL[document.doc_type]} ${formatNumber(document.document_number, document.point_of_sale)}` };
    outputLock.current = true;
    setPrintingDocumentId(document.id);
    setPrintJob(job);
    try {
      const resources = await loadDocumentOutput(document, workflowCompany);
      if (!isCurrentWorkflow() || printRequest.current !== key) return;
      setPrintJob({ ...job, html: buildDocumentPrintHtml({
        ...resources, companySettings, vatDisplay: getVatDisplay(document.id),
      }) });
    } catch (error) {
      if (isCurrentWorkflow() && printRequest.current === key) {
        setPrintJob({ ...job, error: getErrorMessage(error) });
        toast({ title: "No se pudo preparar la impresión", description: getErrorMessage(error), variant: "destructive" });
      }
    } finally {
      if (printRequest.current === key) {
        outputLock.current = false;
        setPrintingDocumentId(null);
      }
    }
  };

  const downloadDocumentPdf = async (document: DocRow) => {
    if (!workflowCompany || !isCurrentWorkflow() || !canPrintDocument(roles) || outputLock.current) return;
    outputLock.current = true;
    setDownloadingDocumentId(document.id);
    try {
      const resources = await loadDocumentOutput(document, workflowCompany);
      if (!isCurrentWorkflow()) return;
      const fileName = `${resources.document.doc_type}-${formatNumber(resources.document.document_number, resources.document.point_of_sale)}.pdf`;
      const html = buildDocumentPrintHtml({
        ...resources, companySettings, vatDisplay: getVatDisplay(document.id),
      });
      const saved = await savePrintHtmlAsPdf({ html, fileName, proof: { mode: "authenticated", kind: "document", documentId: document.id }, isCurrent: isCurrentWorkflow });
      if (!isCurrentWorkflow()) return;
      onPdfSaved(saved);
      toast({ title: "Descarga iniciada" });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (isCurrentWorkflow()) toast({ title: "No se pudo descargar el PDF", description: getErrorMessage(error), variant: "destructive" });
    } finally {
      outputLock.current = false;
      setDownloadingDocumentId(null);
    }
  };

  const openDocumentShare = async (document: ShareableDocument, prepared?: { link: DocumentShareLink; message: string }) => {
    if((document as DocRow).customer_kind==="INTERNO"){toast({title:"Documento interno",description:"Descargá el PDF privado si necesitás entregarlo; no se publica un enlace."});return;}
    if (!currentCompany?.id || companyContext.current !== currentCompany.id) return;
    if (document.doc_type === "REMITO_DEVOLUCION") {
      toast({ title: "Documento no compartible", description: "Los links públicos están disponibles para presupuestos y remitos." });
      return;
    }
    const scope = { companyId: currentCompany.id, documentId: document.id };
    activeShare.current = scope;
    const isCurrentShare = () => activeShare.current === scope && companyContext.current === scope.companyId;
    setShareDocument(document);
    setShareCustomerId(document.customer_id ?? "");
    setSharePhone(customers.find((customer) => customer.id === document.customer_id)?.phone ?? "");
    if (prepared) {
      setShareLink(prepared.link);
      setShareMessageText(buildDocumentShareMessage(document, buildPublicDocumentUrl(prepared.link.token, getVatDisplay(document.id))));
      setShareLinkLoading(false);
      return;
    }
    setShareLink(null);
    setShareMessageText("");
    setShareLinkLoading(true);
    try {
      const { data, error } = await supabase
        .from("document_share_links")
        .select("*")
        .eq("company_id", currentCompany.id)
        .eq("document_id", document.id)
        .eq("enabled", true)
        .order("created_at", { ascending: false })
        .limit(1);
      if (error) throw error;
      if (!isCurrentShare()) return;
      const observed = ((data ?? []) as unknown as DocumentShareLink[])[0] ?? null;
      const activeLink = observed && (!observed.expires_at || Date.parse(observed.expires_at) > Date.now()) ? observed : null;
      setShareLink(activeLink);
      if (activeLink) setShareMessageText(buildDocumentShareMessage(document, buildPublicDocumentUrl(activeLink.token, getVatDisplay(document.id))));
    } catch (error) {
      toast({ title: "No se pudo consultar el link", description: getErrorMessage(error), variant: "destructive" });
    } finally {
      if (isCurrentShare()) setShareLinkLoading(false);
    }
  };

  const ensureDocumentShareLink = async () => {
    if (!shareDocument || !activeShare.current) return null;
    const scope = activeShare.current;
    const isCurrentShare = () => activeShare.current === scope && companyContext.current === scope.companyId;
    if (!isCurrentShare()) return null;
    if (shareLink?.enabled && (!shareLink.expires_at || Date.parse(shareLink.expires_at) > Date.now())) return shareLink;
    setShareLinkLoading(true);
    try {
      const link = await createDocumentShareLink(shareDocument.id);
      if (!isCurrentShare()) return null;
      setShareLink(link);
      setShareMessageText(buildDocumentShareMessage(shareDocument, buildPublicDocumentUrl(link.token, getVatDisplay(shareDocument.id))));
      return link;
    } catch (error) {
      toast({ title: "No se pudo generar el link", description: getErrorMessage(error), variant: "destructive" });
      return null;
    } finally {
      if (isCurrentShare()) setShareLinkLoading(false);
    }
  };

  const revokeDocumentShareLink = async () => {
    if (!shareLink) return;
    const { error } = await supabase.rpc("revoke_document_share_link", { p_token: shareLink.token });
    if (error) {
      toast({ title: "No se pudo revocar", description: getErrorMessage(error), variant: "destructive" });
      return;
    }
    setShareLink({ ...shareLink, enabled: false });
    setShareMessageText("");
    toast({ title: "Link revocado" });
  };

  const getDocumentShareMessage = async () => {
    if (!shareDocument) return null;
    const link = await ensureDocumentShareLink();
    if (!link?.enabled) return null;
    const message = buildDocumentShareMessage(shareDocument, buildPublicDocumentUrl(link.token, getVatDisplay(shareDocument.id)));
    setShareMessageText(message);
    return message;
  };

  return (
    <AppLayout>
      <PageContainer archetype="workspace" className="page-shell domain-commercial">
        {!currentCompany ? (
          <CompanyAccessNotice description="Necesitas una empresa activa para crear documentos, emitir remitos y revisar su historial." />
        ) : null}

        {downloadFeedback}
        {!dialogOpen && saveAttempt.pending && <DocumentSaveRecoveryNotice busy={saveAttempt.recovering} recover={saveAttempt.recover} onRecovered={(result) => {
          void invalidateDocumentQueries(queryClient);
          if (result.documentId) openDocumentDetail(result.documentId, true);
          toast({ title: result.documentId ? "Documento recuperado" : "Intento anterior cerrado", description: result.documentId ? "Verificá su estado antes de emitir nuevamente." : "No se registró un documento con ese intento; podés guardar de nuevo." });
        }} />}
        <PageHeader
          eyebrow="Presupuestos y remitos"
          title="Documentos"
          variant="workspace"
          tabs={[{value:"documents",label:"Comprobantes"},{value:"agenda",label:"Seguimiento"}]}
          activeTab="documents"
          onTabChange={(value)=>{if(value==="agenda")navigate("/documents/follow-up");}}
          actions={(
            <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap">
              <Button data-ux-control="documents.new-budget" variant="outline" onClick={() => openCreateDialog("PRESUPUESTO")} disabled={!currentCompany || !canCreateDocumentDraft(roles)}>
                <Plus className="h-4 w-4" /> Nuevo presupuesto
              </Button>
              <Button data-ux-control="documents.new-remito" onClick={() => setRemitoPurposeOpen(true)} disabled={!workflowCompany || (!(canCreateDocumentDraft(roles) && canCreateRemito) && !internalCreate)}>
                <Plus className="h-4 w-4" /> Nuevo remito
              </Button>
            </div>
          )}
        />

        {!workflowCapability && !workflow.isLoading ? <div role="status" className="flex flex-wrap items-center gap-2 rounded-md border border-warning/25 bg-warning/5 p-3 text-sm">El flujo seguro de remitos aún no está habilitado. Podés consultar documentos existentes; emisión y devolución requieren la actualización. <Button size="sm" variant="outline" onClick={() => void workflow.refetch()}>Verificar disponibilidad</Button></div> : null}
        <DocumentsListFilters
          search={search} onSearchChange={setSearch}
          criteria={{ type: typeFilter, status: statusFilter, customer: customerFilter, technician: technicianFilter, from: dateFrom, to: dateTo }}
          onChange={(next) => {
            setTypeFilter(next.type); setStatusFilter(next.status); setCustomerFilter(next.customer);
            setTechnicianFilter(next.technician); setDateFrom(next.from); setDateTo(next.to);
          }}
          customers={customers} technicians={technicians}
        />

        {openingDraftId && !detailOpen ? <p role="status" className="text-sm text-muted-foreground">Cargando borrador…</p> : null}
        <div className="min-w-0 overflow-hidden rounded-lg border-0 bg-transparent md:border md:border-border/70 md:bg-card">
          <DocumentsDataTable
          documents={documents}
          isLoading={isLoading}
          errorMessage={documentsError ? getErrorMessage(documentsError, "No se pudieron cargar los documentos") : undefined}
          onRetry={() => void refetchDocuments()}
          pageSize={documentsPageSize}
          technicianNamesById={new Map(allTechnicians.map((technician) => [technician.id, technician.name]))}
          onOpenDetail={(documentId) => openDocumentDetail(documentId)}
            onPrint={(document) => {
              if (!canPrintDocument(roles)) return;
              void printDocument(document);
            }}
            onDownloadPdf={(document) => void downloadDocumentPdf(document)}
            downloadingDocumentId={downloadingDocumentId}
            printingDocumentId={printingDocumentId}
          onShare={(document) => void openDocumentShare(document)}
          onEditDraft={openEditDialog}
          openingDraftId={openingDraftId}
          onTransition={(documentId, targetStatus) => {
            const status = targetStatus as "ENVIADO" | "APROBADO" | "RECHAZADO" | "ANULADO";
            if (!canTransitionDocumentTo(roles, status)) return;
            if (status === "ANULADO") {
              const doc = documentsById.get(documentId);
              if (doc?.doc_type !== "PRESUPUESTO" && !canAnnulSafeRemito) return;
              if (doc?.doc_type !== "PRESUPUESTO" && doc?.status === "EMITIDO") { openDocumentDetail(documentId); return; }
              setPendingAction({ kind: "annul", documentId });
              return;
            }
            transitionMutation.mutate({ documentId, targetStatus: status });
          }}
          onIssueRemito={(documentId) => {
            if (!canIssueRemito(roles) || !canIssueSafeRemito) return;
            const document = documentsById.get(documentId);
            if (document?.doc_type === "REMITO_DEVOLUCION") { void openEditDialog(documentId); return; }
            setPendingAction({
              kind: "issue",
              documentId,
              isReturn: false,
            });
          }}
          onCloneAsRemito={(documentId) => {
            if (!canCloneBudgetToRemito(roles)) return;
            void prepareBudgetConversion(documentId);
          }}
          onDuplicateDocument={(documentId) => {
            const doc = documentsById.get(documentId);
            if (!canCreateDocumentDraft(roles) || (doc?.doc_type !== "PRESUPUESTO" && (!canCreateRemito || doc?.internal_remito_type === "MATERIALES_TRABAJO"))) return;
            setPendingAction({ kind: "duplicate", documentId, closePreview: false });
          }}
          onGenerateReturn={(documentId) => openReturnEditor(documentId)}
          remitoWorkflow={workflowCapability ?? null}
          onRegisterInCash={openRegisterInCash}
          cashRegisteredDocumentIds={cashRegisteredDocumentIds}
          isIssuingDocument={issueMutation.isPending}
          canPrintDocument={canPrintDocument(roles)}
          canEditDocumentDraft={canEditDocumentDraft(roles)}
          canEditInternalMaterial={internalEdit}
          canIssueRemito={canIssueRemito(roles) && canIssueSafeRemito}
          canCloneBudgetToRemito={canCloneBudgetToRemito(roles) && canCreateRemito}
          canDuplicateDocument={canCreateDocumentDraft(roles)}
          canRegisterInCash={canRegisterInCash}
          canTransitionDocumentTo={(status) =>
            status === "EMITIDO"
              ? false
              : canTransitionDocumentTo(
                  roles,
                  status as "ENVIADO" | "APROBADO" | "RECHAZADO" | "ANULADO",
                )
          }
        />

        {!isLoading && !documentsError ? <DataTablePagination
          page={documentsPagination.page}
          totalPages={documentsPagination.totalPages}
          totalItems={documentsPagination.totalItems}
          rangeStart={documentsPagination.rangeStart}
          rangeEnd={documentsPagination.rangeEnd}
          pageSize={documentsPageSize}
          pageSizeOptions={PAGE_SIZE_OPTIONS}
          onPageChange={setDocumentsPage}
          onPageSizeChange={(value) => setDocumentsPageSize(value as (typeof PAGE_SIZE_OPTIONS)[number])}
          itemLabel="documentos"
        /> : null}
        </div>
      </PageContainer>

      <Dialog open={remitoPurposeOpen} onOpenChange={setRemitoPurposeOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle>¿Qué tipo de remito necesitás?</DialogTitle><p className="text-sm text-muted-foreground">Elegí la finalidad antes de cargar productos.</p></DialogHeader>
          <div className="grid gap-3">
            <Button type="button" variant="outline" disabled={!canCreateRemito} className="h-auto items-start justify-start gap-3 whitespace-normal px-4 py-4 text-left" onClick={() => {setRemitoPurposeOpen(false);openCreateDialog("REMITO");}}><Truck className="mt-0.5 size-5 shrink-0" /><span><strong className="block">Entrega comercial</strong><span className="block text-xs font-normal text-muted-foreground">Cliente, catálogo y precios; al emitir se registra salida de stock.</span></span></Button>
            <Button type="button" variant="outline" disabled={!internalCreate} className="h-auto items-start justify-start gap-3 whitespace-normal px-4 py-4 text-left" onClick={()=>{if(!isCurrentWorkflow())return;setRemitoPurposeOpen(false);openInternalWithdrawal();}}><PackageCheck className="mt-0.5 size-5 shrink-0" /><span><strong className="block">Retiro interno de materiales</strong><span className="block text-xs font-normal text-muted-foreground">Técnico y destino; sin precios, sin Caja ni cuenta corriente.</span>{!internalCreate ? <span className="block text-xs text-muted-foreground">No disponible hasta verificar permiso y actualización.</span> : null}</span></Button>
          </div>
          <DialogFooter><Button variant="ghost" onClick={() => setRemitoPurposeOpen(false)}>Cancelar</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      {dialogOpen ? (
        <Suspense fallback={<DocumentsDialogLoader />}>
          <DocumentsEditorDialog
            open={dialogOpen}
            onOpenChange={setDialogOpen}
            editingDocId={editingDocId}
            documentForm={draftForm}
            setDraftForm={setDraftForm}
            lines={lines}
            setLines={setLines}
            totalDraft={totalDraft}
            priceReview={draftPriceReview}
            onPriceChoice={(choice) => setLines(previous => applyDraftPriceChoice(previous, draftPriceReview, choice, user?.id, new Date().toISOString()))}
            priceDataLoading={Boolean(draftForm.price_list_id && (pricesQueryState?.fetchStatus === "fetching" || itemsQueryState?.fetchStatus === "fetching" || pricesQueryState?.status === "pending" || itemsQueryState?.status === "pending"))}
            priceDataError={pricesQueryState?.error ?? itemsQueryState?.error ?? listsQueryState?.error}
            onRetryPriceData={() => {void queryClient.invalidateQueries({queryKey:pricesQueryKey});void queryClient.invalidateQueries({queryKey:itemsQueryKey});void queryClient.invalidateQueries({queryKey:listsQueryKey});}}
            vatDisplay={draftVatDisplay}
            onVatDisplayChange={setDraftVatDisplay}
            buildPreviewHtml={() => buildDraftPreviewHtml()}
            customers={customers}
            recipientDataError={recipientDataError}
            onRetryRecipients={()=>void refetchRecipients()}
          salespeople={salespeople}
            technicians={technicians}
            serviceOptions={serviceOptions}
            priceLists={priceLists}
            availableItems={availableItems}
            itemAliases={itemAliases}
            itemAliasesError={itemAliasesError}
            onRetryAliases={() => void refetchItemAliases()}
            stockError={stockError}
            onRetryStock={() => void refetchStock()}
            combos={combos}
            combosUnavailable={combosUnavailable}
            onRetryCombos={() => void refetchCombos()}
            onAddItem={onAddItem}
            onLinkManualLine={onLinkManualLine}
            onAddCombo={onAddCombo}
            onPriceListChange={onPriceListChange}
            removeLine={removeLine}
            onSubmit={(intent, shareAfterIssue) => {
              const companyId = currentCompany?.id;
              if (!companyId || companyId !== draftCompanyId || !isCurrentWorkflow() || priceReviewUnresolved) return;
              if (draftForm.doc_type !== "PRESUPUESTO" && !(editingDocId ? canEditRemito : canCreateRemito)) return;
              if (intent === "ISSUE_REMITO" && !canIssueSafeRemito) return;
              if (intent === "SEND_BUDGET" && !canTransitionDocumentTo(roles,"ENVIADO")) return;
              upsertDraftMutation.mutate(intent, {
                onSuccess: async (result) => {
                  if (isCurrentWorkflow()) { changeVatDisplay(result.documentId, draftVatDisplay); openDocumentDetail(result.documentId, true); }
                  if (!shareAfterIssue || intent !== "SEND_BUDGET" || result.issueError || !isCurrentWorkflow() || !companyId || companyContext.current !== companyId) return;
                  try {
                    const prepared = await prepareIssuedBudgetShare(companyId, result.documentId);
                    if (companyContext.current !== companyId) return;
                    await openDocumentShare(prepared.document, prepared);
                  } catch (error) {
                    if (companyContext.current !== companyId) return;
                    toast({ title: "Presupuesto emitido; no se pudo preparar el mensaje", description: `${getErrorMessage(error)} Reintenta desde Compartir en el listado.`, variant: "destructive" });
                  }
                },
              });
            }}
            canIssueOnCreate={canIssueRemito(roles) && canIssueSafeRemito}
            canSendBudget={canTransitionDocumentTo(roles, "ENVIADO")}
            onResetDraftForm={resetDraftForm}
            isSubmitting={upsertDraftMutation.isPending || !(editingDocId ? canEditDocumentDraft(roles) : canCreateDocumentDraft(roles))}
            sourceDocumentLabel={editingSourceDocumentLabel}
          />
        </Suspense>
      ) : null}

      {detailOpen && !returnOriginId ? (
        <Suspense fallback={<DocumentsDialogLoader />}>
          <DocumentsPreviewDialog
            budgetActionPending={transitionMutation.isPending}
            {...{onApproveBudget:canTransitionDocumentTo(roles,"APROBADO") ? (doc:DocRow)=>{if(doc.doc_type==="PRESUPUESTO"&&doc.status==="ENVIADO"&&isCurrentWorkflow()) transitionMutation.mutate({documentId:doc.id,targetStatus:"APROBADO"});}:undefined,onConvertBudget:canCloneBudgetToRemito(roles)&&canCreateRemito ? (doc:DocRow)=>{if(doc.doc_type==="PRESUPUESTO"&&doc.status==="APROBADO")void prepareBudgetConversion(doc.id);}:undefined}}
            open={detailOpen}
            onOpenChange={(nextOpen) => {
              if (!nextOpen && openingDraftId) { draftOpenRequest.current += 1; setOpeningDraftId(null); }
              if (!nextOpen) closeDocumentDetail(); else setDetailOpen(true);
            }}
            selectedDocument={selectedDocument}
            selectedLines={selectedLines}
            selectedEvents={selectedEvents}
            detailLoading={detailLoading}
            detailError={detailError ? getErrorMessage(detailError, "No se pudo cargar el documento") : null}
            onRetryDetail={() => void refetchDetail()}
            historyLoading={historyLoading}
            historyError={historyError ? getErrorMessage(historyError, "No se pudo cargar el historial") : null}
            onRetryHistory={() => void refetchHistory()}
            eventUserNamesById={eventUserNamesById}
            sourceDocumentLabel={sourceDocumentLabel}
            technicianName={
              selectedDocument?.technician_id
                ? allTechnicians.find((technician) => technician.id === selectedDocument.technician_id)?.name ?? "Tecnico eliminado"
                : null
            }
            {...{internalContext,internalContextLoading:Boolean(needsInternalContext&&(internalCapability.isLoading||internalContextQuery.isLoading)),internalContextError:internalContextQuery.isError?getErrorMessage(internalContextQuery.error):null}}
            serviceLinkLabel={
              internalContext?.service_id ? [internalContext.job_title,internalContext.service_title].filter(Boolean).join(" / ") : selectedServiceOption
                ? `${selectedServiceOption.jobTitle} / ${selectedServiceOption.title}`
                : selectedDocument?.service_id ? "Servicio asociado" : null
            }
            onOpenService={
              internalContext?.service_id ? ()=>navigate("/service-jobs?serviceId="+internalContext.service_id) : selectedDocument?.service_id
                ? () => navigate(`/service-jobs?serviceId=${selectedDocument.service_id}`)
                : undefined
            }
            companySettings={companySettings}
            vatDisplay={selectedDocument ? getVatDisplay(selectedDocument.id) : "detailed"}
            onVatDisplayChange={(value) => { if (selectedDocument) changeVatDisplay(selectedDocument.id, value); }}
            canPrintDocument={canPrintDocument(roles)}
            canEditDraft={selectedDocument?.internal_remito_type==="MATERIALES_TRABAJO"?internalEdit:canEditDocumentDraft(roles) && (selectedDocument?.doc_type === "PRESUPUESTO" || canEditRemito)}
            workflowPanel={selectedDocument && selectedDocument.doc_type !== "PRESUPUESTO" && workflowCompany ? <RemitoReturnStatusPanel key={selectedDocument.id} companyId={workflowCompany} scope={scope} document={selectedDocument} capability={workflowCapability} capabilityError={Boolean(workflow.error)} cashView={companyPermissionCodes.includes("cash.view") || roles.includes("admin") || roles.includes("superadmin")} customerView={companyPermissionCodes.includes("customers.view") || roles.includes("admin") || roles.includes("superadmin")} onOpenDocument={openDocumentDetail} onNewReturn={openReturnEditor} onAnnul={id => setPendingAction({ kind: "annul", documentId: id })} onRefresh={refreshReturnWorkflow} isCurrentScope={isCurrentWorkflow} /> : null}
            originInternal={selectedDocument?.doc_type === "REMITO_DEVOLUCION" && sourceDocument?.customer_kind === "INTERNO"}
            onIssueRemito={canIssueSafeRemito && selectedDocument?.internal_remito_type !== "MATERIALES_TRABAJO" ? doc => setPendingAction({ kind: "issue", documentId: doc.id, isReturn: false }) : undefined}
            openingDraft={Boolean(openingDraftId)}
            onEditDraft={document => void openEditDialog(document.id)}
            onOpenPrint={(document) => {
              if (!canPrintDocument(roles)) return;
              void printDocument(document);
            }}
            onDownloadPdf={(document) => void downloadDocumentPdf(document)}
            downloadingDocumentId={downloadingDocumentId}
            printingDocumentId={printingDocumentId}
          onDuplicateDocument={(document) => {
              if (!canCreateDocumentDraft(roles) || (document.doc_type !== "PRESUPUESTO" && (!canCreateRemito || document.internal_remito_type === "MATERIALES_TRABAJO"))) return;
              setPendingAction({ kind: "duplicate", documentId: document.id, closePreview: true });
            }}
            isDuplicatingDocument={duplicateDocumentMutation.isPending}
            canDuplicateDocument={canCreateDocumentDraft(roles) && selectedDocument?.internal_remito_type !== "MATERIALES_TRABAJO" && (selectedDocument?.doc_type === "PRESUPUESTO" || canCreateRemito)}
            canRegisterInCash={canRegisterInCash && selectedDocument?.customer_kind !== "INTERNO"}
            isRegisteredInCash={Boolean(selectedDocument && cashRegisteredDocumentIds.has(selectedDocument.id))}
            onRegisterInCash={(document) => {
              setDetailOpen(false);
              openRegisterInCash(document);
            }}
          />
        </Suspense>
      ) : null}

      {workflowCompany&&internalNew&&internalRequest&&(!internalDocParam||internalDocId)&&internalCapability.isSuccess&&
      <InternalMaterialWithdrawalDialog key={workflowCompany+":"+scope+":"+internalRequest} companyId={workflowCompany} scope={scope} requestId={internalRequest}
        documentId={internalDocId} pointOfSale={defaultPointOfSale} canEdit={internalDocId?internalEdit:internalCreate} canIssue={internalIssue}
        isCurrentScope={isCurrentWorkflow} onClose={closeInternalWithdrawal} onSaved={result=>{
          if(!isCurrentWorkflow())return;
          void Promise.all([invalidateDocumentQueries(queryClient),invalidateStockQueries(queryClient),queryClient.invalidateQueries({queryKey:["service-jobs","work-materials",workflowCompany]}),queryClient.invalidateQueries({queryKey:["internal-material-context",workflowCompany]}),queryClient.invalidateQueries({queryKey:["internal-material-draft",workflowCompany]})]);
          openDocumentDetail(result.documentId,true);
        }}/>}
      {workflowCompany&&internalNew&&internalCapability.isError&&<Dialog open onOpenChange={open=>{if(!open)closeInternalWithdrawal()}}><DialogContent><DialogHeader><DialogTitle>Retiro interno no disponible</DialogTitle></DialogHeader><p>No se pudo verificar la habilitación del retiro.</p><DialogFooter><Button variant="outline" onClick={closeInternalWithdrawal}>Cerrar</Button><Button onClick={()=>void internalCapability.refetch()}>Reintentar</Button></DialogFooter></DialogContent></Dialog>}
      {workflowCompany && returnOriginId && returnRequest && (!returnIdParam || returnId) ? <RemitoReturnEditor key={`${workflowCompany}:${scope}:${returnOriginId}:${returnId ?? "new"}:${returnRequest}`} companyId={workflowCompany} scope={scope} originId={returnOriginId} returnId={returnId} requestId={returnRequest} capability={workflowCapability} capabilityError={Boolean(workflow.error)} isCurrentScope={isCurrentWorkflow} onClose={() => openDocumentDetail(returnId ?? returnOriginId, true)} onSaved={result => {
        if (!isCurrentWorkflow()) return;
        refreshReturnWorkflow();
        toast({ title: result.status === "EMITIDO" ? "Devolución emitida" : "Devolución guardada como borrador", description: result.status === "EMITIDO" ? "Ingreso de stock confirmado. Revisá los efectos financieros en la ficha." : "Todavía no se movió stock." });
        openDocumentDetail(result.documentId, true);
      }} /> : null}

      {conversionCandidate && conversionCandidate.companyId === currentCompany?.id ? (
        <BudgetConversionDialog
          key={conversionCandidate.document.id}
          companyId={conversionCandidate.companyId}
          document={conversionCandidate.document}
          lines={conversionCandidate.lines}
          onOpenChange={open => { if (!open) setConversionCandidate(null); }}
          onConverted={documentId => {
            if (companyContext.current !== conversionCandidate.companyId) return;
            setConversionCandidate(null);
            void invalidateDocumentQueries(queryClient);
            toast({ title: "Presupuesto aprobado. Remito borrador listo", description: "El presupuesto original conserva sus productos e importes. Todavía no hay movimientos de stock." });
            void openEditDialog(documentId);
          }}
        />
      ) : null}

      <RegisterDocumentInCashDialog
        document={cashDocument}
        open={registerCashOpen}
        isSubmitting={registerCashMutation.isPending}
        isClosedBusinessDate={Boolean(cashDocument?.id === selectedDocId && selectedDocumentClosureClosed)}
        onOpenChange={(open) => {
          setRegisterCashOpen(open);
          if (!open) { if (cashDocument && isCurrentWorkflow()) openDocumentDetail(cashDocument.id, true); setCashDocument(null); }
        }}
        onConfirm={(paymentMethod, externalInvoiceNumber) => {
          if (!cashDocument) return;
          registerCashMutation.mutate({ document: cashDocument, paymentMethod, externalInvoiceNumber });
        }}
      />

      <DocumentConfirmationDialog
        open={Boolean(pendingAction && confirmationCopy)}
        title={confirmationCopy?.title ?? "Confirmar accion"}
        description={confirmationCopy?.description ?? "Revisa la accion antes de continuar."}
        confirmLabel={confirmationCopy?.confirmLabel ?? "Confirmar"}
        tone={confirmationCopy?.tone}
        onOpenChange={(open) => {
          if (!open) setPendingAction(null);
        }}
        onConfirm={confirmPendingAction}
      />

      <Dialog
        open={Boolean(shareDocument)}
        onOpenChange={(open) => {
          if (!open) {
            activeShare.current = null;
            setShareDocument(null);
            setShareCustomerId("");
            setShareLink(null);
            setShareMessageText("");
          }
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Compartir documento</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            {shareDocument && documentHasVat(shareDocument) ? (
              <DocumentVatDisplayButton value={getVatDisplay(shareDocument.id)} disabled={shareLinkLoading}
                onChange={(value) => {
                  const previous = getVatDisplay(shareDocument.id);
                  changeVatDisplay(shareDocument.id, value);
                  if (shareLink?.enabled) {
                    const oldUrl = buildPublicDocumentUrl(shareLink.token, previous);
                    const newUrl = buildPublicDocumentUrl(shareLink.token, value);
                    setShareMessageText((message) => message.split(oldUrl).join(newUrl));
                  }
                }} />
            ) : null}
            <section className="rounded-lg border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-medium">Link público seguro</p>
                  <p className="text-xs text-muted-foreground">{shareLink?.enabled ? "Activo" : shareLink ? "Revocado" : "No generado"}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" onClick={() => void ensureDocumentShareLink()} disabled={shareLinkLoading}>
                    <Link2 className="mr-2 h-4 w-4" /> {shareLinkLoading ? "Generando..." : "Generar link"}
                  </Button>
                  <Button type="button" variant="outline" disabled={!shareLink?.enabled} onClick={() => {
                    if (!shareLink) return;
                    void navigator.clipboard.writeText(buildPublicDocumentUrl(shareLink.token, shareDocument ? getVatDisplay(shareDocument.id) : "detailed"));
                    toast({ title: "Link copiado" });
                  }}>
                    <Copy className="mr-2 h-4 w-4" /> Copiar
                  </Button>
                  <Button type="button" variant="outline" disabled={!shareLink?.enabled} onClick={() => void revokeDocumentShareLink()}>
                    <Unlink className="mr-2 h-4 w-4" /> Revocar
                  </Button>
                </div>
              </div>
              {shareLink?.enabled ? <Input className="mt-3" readOnly value={buildPublicDocumentUrl(shareLink.token, shareDocument ? getVatDisplay(shareDocument.id) : "detailed")} /> : null}
            </section>
            <div className="space-y-2">
              <Label>Contacto guardado</Label>
              <Select
                value={shareCustomerId}
                onValueChange={(customerId) => {
                  setShareCustomerId(customerId);
                  const customer = customers.find((entry) => entry.id === customerId);
                  setSharePhone(customer?.phone ?? "");
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Elegir cliente o contacto" />
                </SelectTrigger>
                <SelectContent>
                  {customers.map((customer) => (
                    <SelectItem key={customer.id} value={customer.id}>
                      {customer.name}{customer.phone ? ` · ${customer.phone}` : " · sin teléfono"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="document-share-phone">Número de WhatsApp</Label>
              <Input
                id="document-share-phone"
                inputMode="tel"
                placeholder="Ej. 5491123456789"
                value={sharePhone}
                onChange={(event) => setSharePhone(event.target.value)}
              />
              <p className="text-xs text-muted-foreground">Podés elegir un contacto o escribir el número manualmente.</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="document-share-message">Mensaje</Label>
              <Textarea
                id="document-share-message"
                rows={6}
                value={shareMessageText}
                onChange={(event) => setShareMessageText(event.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={shareLinkLoading || !shareLink?.enabled || !shareMessageText.trim()}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(shareMessageText);
                  toast({ title: "Mensaje copiado" });
                } catch (error) {
                  toast({ title: "No se pudo copiar el mensaje", description: `Selecciona y copia el texto del mensaje. ${getErrorMessage(error)}`, variant: "destructive" });
                }
              }}
            >
              <Copy className="mr-2 h-4 w-4" /> Copiar mensaje
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                activeShare.current = null;
                setShareDocument(null);
                setShareCustomerId("");
                setShareLink(null);
              }}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={shareLinkLoading}
              onClick={async () => {
                const message = shareMessageText || await getDocumentShareMessage();
                if (!message) return;
                window.open(buildWhatsAppUrl({ phone: sharePhone, message }), "_blank", "noopener,noreferrer");
              }}
            >
              <MessageCircle className="mr-2 h-4 w-4" /> Abrir WhatsApp
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {printJob && printJob.company === workflowCompany && printJob.scope === scope ? (
        <DocumentPrintWorkspace key={printJob.key} job={printJob}
          isCurrent={() => isCurrentWorkflow() && printRequest.current === printJob.key}
          onClose={closePrintJob}
          onRetry={() => { const doc = printJob.doc; closePrintJob(); void printDocument(doc); }} />
      ) : null}
    </AppLayout>
  );
}
