import { DocumentConfirmationDialog } from "./DocumentConfirmationDialog";
import { UnsavedChangesDialog } from "@/components/common/UnsavedChangesDialog";
import { useDialogDiscardGuard } from "@/hooks/use-dialog-discard-guard";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Percent, Search, Trash2, ChevronDown, ChevronUp, Plus, Link2, CheckCircle2, AlertCircle, Eye, Pencil } from "lucide-react";
import { Loader2 } from "lucide-react";
import { EntityDialog } from "@/components/common/EntityDialog";
import { ClearableSearchInput } from "@/components/common/ClearableSearchInput";
import { CategoryBadge, InfoBadge } from "@/components/common/VisualSystem";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { splitDocumentIncludedVat } from "../lib/included-vat";
import { PRICING_MODE_LABEL } from "@/features/documents/constants";
import { buildItemDisplayName } from "@/lib/item-display";
import type {
  DocumentFormState,
  DocumentDraftSubmissionIntent,
  DocumentServiceOption,
  InternalRemitoType,
  LineDraft,
  LinePricingMode,
  PriceListRow,
} from "@/features/documents/types";
import { calculatePriceFromCostBase, changeDocumentRecipientType, OCCASIONAL_CUSTOMER_DISPLAY_NAME } from "@/features/documents/utils";
import { type ItemSearchAliasRecord, rankNaturalItemSearch } from "@/features/items/search";

import { customerPaymentTerms } from "../lib/payment-terms";
import { createManualBudgetLine, MANUAL_BUDGET_DESCRIPTION_LIMIT, MANUAL_BUDGET_LINE_LIMIT, MANUAL_PRICE_LIST_VALUE, validateDraftDocumentLines, quotedLineTotal } from "../lib/manual-budget-lines";
import { SALE_UNIT_OPTIONS } from "@/lib/stock-quantity";
import { getErrorMessage } from "@/lib/errors";
import type { DraftPriceReview } from "../lib/draft-price-review";
import type { DocumentVatDisplay } from "../lib/presentation";

type CustomerOption = {
  account_due_days?: number | null;
  cuit?: string | null;
  id: string;
  name: string;
};

type TechnicianOption = {
  id: string;
  name: string;
};

type AvailableItemOption = {
  id: string;
  sku: string;
  name: string;
  unit?: string | null;
  supplier?: string | null;
  attributes?: string | null;
  brand?: string | null;
  model?: string | null;
  category?: string | null;
  available_stock?: number;
};

type ComboOption = {
  id: string;
  name: string;
  description: string | null;
  is_active: boolean;
};

interface DocumentsEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingDocId: string | null;
  documentForm: DocumentFormState;
  setDraftForm: React.Dispatch<React.SetStateAction<DocumentFormState>>;
  lines: LineDraft[];
  setLines: React.Dispatch<React.SetStateAction<LineDraft[]>>;
  totalDraft: number;
  priceReview?: DraftPriceReview;
  onPriceChoice?: (choice:"keep"|"update")=>void;
  priceDataLoading?: boolean;
  priceDataError?: unknown;
  onRetryPriceData?: ()=>void;
  vatDisplay?: DocumentVatDisplay;
  onVatDisplayChange?: (value:DocumentVatDisplay)=>void;
  buildPreviewHtml?: ()=>string;
  customers: CustomerOption[];
  recipientDataError?: unknown;
  onRetryRecipients?: ()=>void;
  technicians: TechnicianOption[];
  salespeople?: TechnicianOption[];
  serviceOptions: DocumentServiceOption[];
  priceLists: PriceListRow[];
  availableItems: AvailableItemOption[];
  itemAliases?: ItemSearchAliasRecord[];
  itemAliasesError?: unknown;
  onRetryAliases?: () => void;
  stockError?: unknown;
  onRetryStock?: () => void;
  combos: ComboOption[];
  onPriceListChange: (priceListId: string) => void;
  onAddItem: (itemId: string) => void;
  onLinkManualLine?: (index: number, itemId: string) => boolean;
  onAddCombo: (comboId: string, quantity: number) => void;
  removeLine: (idx: number) => void;
  onSubmit: (intent: DocumentDraftSubmissionIntent, shareAfterIssue?: true) => void;
  canIssueOnCreate?: boolean;
  canSendBudget?: boolean;
  onResetDraftForm: () => void;
  isSubmitting: boolean;
  sourceDocumentLabel?: string | null;
}

function formatMoney(value: number) {
  return `$${value.toLocaleString("es-AR", { minimumFractionDigits: 2 })}`;
}

type EditableNumberInputProps = Omit<React.ComponentProps<typeof Input>, "onChange" | "value"> & {
  value: number | "";
  onValueChange: (value: number) => void;
};

function EditableNumberInput({
  value,
  onValueChange,
  onFocus,
  onBlur,
  ...props
}: EditableNumberInputProps) {
  const [draft, setDraft] = useState(String(value));
  const [isFocused, setIsFocused] = useState(false);

  useEffect(() => {
    if (!isFocused) setDraft(String(value));
  }, [isFocused, value]);

  return (
    <Input
      {...props}
      value={draft}
      onFocus={(event) => {
        setIsFocused(true);
        if (value === 0) setDraft("");
        onFocus?.(event);
      }}
      onChange={(event) => {
        const nextDraft = event.target.value;
        setDraft(nextDraft);
        if (nextDraft.trim() === "") return;
        const nextValue = Number(nextDraft);
        if (Number.isFinite(nextValue)) onValueChange(nextValue);
      }}
      onBlur={(event) => {
        setIsFocused(false);
        setDraft(String(value));
        onBlur?.(event);
      }}
    />
  );
}

export function DocumentsEditorDialog({
  open,
  onOpenChange,
  editingDocId,
  documentForm,
  setDraftForm,
  lines,
  setLines,
  totalDraft,
  priceReview,
  onPriceChoice,
  priceDataLoading = false,
  priceDataError,
  onRetryPriceData,
  vatDisplay = "detailed",
  onVatDisplayChange,
  buildPreviewHtml,
  customers,
  recipientDataError,
  onRetryRecipients,
  technicians,
  salespeople = [],
  serviceOptions = [],
  priceLists,
  availableItems,
  itemAliases = [],
  itemAliasesError,
  onRetryAliases,
  stockError,
  onRetryStock,
  combos,
  onPriceListChange,
  onAddItem,
  onLinkManualLine,
  onAddCombo,
  removeLine,
  onSubmit,
  canIssueOnCreate = false,
  canSendBudget = false,
  onResetDraftForm,
  isSubmitting,
  sourceDocumentLabel,
}: DocumentsEditorDialogProps) {
  const [itemSearch, setItemSearch] = useState("");
  const searchRef = useRef<HTMLDivElement>(null);
  const [showCatalog,setShowCatalog] = useState(false);
  const [customerSearch,setCustomerSearch] = useState("");
  const customerTerm=customerSearch.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"");
  const visibleCustomers=useMemo(()=>{
    const matching=customers.filter(customer=>!customerTerm || customer.name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").includes(customerTerm) || (/^[0-9 .\-]+$/.test(customerTerm) && customerTerm.replace(/[^0-9]/g,"").length>0 && (customer.cuit??"").replace(/[^0-9]/g,"").includes(customerTerm.replace(/[^0-9]/g,""))));
    const result=matching.slice(0,80);const selected=customers.find(customer=>customer.id===documentForm.customer_id);if(selected&&!result.some(customer=>customer.id===selected.id))result.unshift(selected);return result;
  },[customers,customerTerm,documentForm.customer_id]);
  const [viewTab,setViewTab] = useState<"edit"|"preview">("edit");
  const [expandedLine,setExpandedLine] = useState<number|null>(null);
  const [comboQuantities, setComboQuantities] = useState<Record<string, string>>({});
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [globalDiscount, setGlobalDiscount] = useState("");
  const [discountOpen, setDiscountOpen] = useState(false);
  const [linkingManualIndex, setLinkingManualIndex] = useState<number | null>(null);
  const [lineValidationError, setLineValidationError] = useState<string | null>(null);
  const [issueReview, setIssueReview] = useState(false);
  const isBudget = documentForm.doc_type === "PRESUPUESTO";
  const manualCount = lines.filter(line => !line.item_id).length;
  const canAddManualLine = isBudget && manualCount < MANUAL_BUDGET_LINE_LIMIT;
  const priceUnresolved = Boolean(priceReview?.blocked.length || priceReview?.changes.length);
  const cannotSubmit = isSubmitting || priceUnresolved || (!isBudget && !documentForm.price_list_id);
  const vat = splitDocumentIncludedVat(totalDraft);
  const recipientReady = documentForm.customer_kind === "INTERNO" ? Boolean(documentForm.technician_id && documentForm.internal_remito_type)
    : (documentForm.recipient_type ?? (documentForm.customer_id ? "REGISTERED" : "OCCASIONAL")) === "REGISTERED" ? customers.some(customer=>customer.id===documentForm.customer_id) : true;
  let linesReady = false;
  try { validateDraftDocumentLines(lines,documentForm); linesReady = totalDraft > 0; } catch { /* checklist only */ }
  const deferredItemSearch = useDeferredValue(itemSearch);
  const isReturn = documentForm.doc_type === "REMITO_DEVOLUCION";
  const isInternal = documentForm.doc_type === "REMITO" && documentForm.customer_kind === "INTERNO";
  const showTechnicianRequired = submitAttempted && isInternal && !documentForm.technician_id;
  const showInternalTypeRequired = submitAttempted && isInternal && !documentForm.internal_remito_type;
  const selectedServiceOption = useMemo(
    () => serviceOptions.find((service) => service.id === documentForm.service_id) ?? null,
    [documentForm.service_id, serviceOptions],
  );
  const isCustomerLockedByService = Boolean(documentForm.service_id && selectedServiceOption?.customerId);
  const filteredServiceOptions = useMemo(() => {
    return serviceOptions.filter((service) => service.customerId === documentForm.customer_id);
  }, [documentForm.customer_id, serviceOptions]);

  const lineCountByItemId = useMemo(() => {
    const counts = new Map<string, number>();
    for (const line of lines) {
      if (!line.item_id) continue;
      counts.set(line.item_id, (counts.get(line.item_id) ?? 0) + 1);
    }
    return counts;
  }, [lines]);

  const itemSearchResults = useMemo(() => {
    const query = deferredItemSearch.trim().toLowerCase();
    if (!documentForm.price_list_id) return [];
    if (query.length === 0) return showCatalog ? availableItems : [];

    return rankNaturalItemSearch({ items: availableItems, aliases: itemAliases, query });
  }, [availableItems, documentForm.price_list_id, deferredItemSearch, itemAliases, showCatalog]);
  const filteredItems = useMemo(() => itemSearchResults.slice(0, 50), [itemSearchResults]);
  const filteredCombos = useMemo(() => {
    const query = deferredItemSearch.trim().toLowerCase();
    if (!documentForm.price_list_id || query.length === 0 || linkingManualIndex !== null) return [];
    return combos
      .filter((combo) => combo.is_active)
      .filter((combo) => [combo.name, combo.description ?? ""].join(" ").toLowerCase().includes(query))
      .slice(0, 6);
  }, [combos, deferredItemSearch, documentForm.price_list_id, linkingManualIndex]);

  const updateLine = (index: number, patch: Partial<LineDraft>) => {
    setLineValidationError(null);
    setLines((previousLines) =>
      previousLines.map((line, lineIndex) =>
        lineIndex === index ? { ...line, ...patch } : line,
      ),
    );
  };

  const handleAddItem = (itemId: string) => {
    if (linkingManualIndex !== null) {
      if (!onLinkManualLine?.(linkingManualIndex, itemId)) return;
      setLinkingManualIndex(null);
    } else {
      onAddItem(itemId);
    }
    setItemSearch("");
    setShowCatalog(false);
    setLineValidationError(null);
  };

  const addManualLine = (description = "") => {
    if (!canAddManualLine) return;
    setLines(previous => [...previous, createManualBudgetLine(description)]);
    setShowCatalog(false);
    setItemSearch("");
    setLinkingManualIndex(null);
    setLineValidationError(null);
  };

  const handleAddCombo = (comboId: string) => {
    const quantity = Number(comboQuantities[comboId] ?? 1);
    onAddCombo(comboId, quantity);
    setItemSearch("");
  };

  const applyGlobalDiscount = () => {
    const discount = Number(globalDiscount);
    if (!Number.isFinite(discount) || discount <= 0 || discount >= 100) return;
    const multiplier = 1 - discount / 100;
    setLines((previousLines) =>
      previousLines.map((line) => ({
        ...line,
        pricing_mode: "MANUAL_PRICE",
        unit_price: Math.round(line.unit_price * multiplier * 100) / 100,
        manual_margin_pct: null,
        price_overridden_at: new Date().toISOString(),
      })),
    );
  };

  useEffect(() => {
    if (!open) {
      setSubmitAttempted(false);
      setLinkingManualIndex(null);
      setLineValidationError(null);
      setIssueReview(false);
      setViewTab("edit"); setExpandedLine(null); setShowCatalog(false); setCustomerSearch("");
    }
  }, [open]);

  const submitWithIntent = (intent: DocumentDraftSubmissionIntent, shareAfterIssue?: true) => {
    setSubmitAttempted(true);

    if (isInternal && (!documentForm.technician_id || !documentForm.internal_remito_type)) {
      document.getElementById(!documentForm.technician_id ? "document-technician" : "document-internal-reason")?.focus();
      return;
    }

    if (!recipientReady) { setLineValidationError("Seleccioná el destinatario registrado antes de continuar."); document.getElementById("document-registered-customer")?.focus(); return; }
    if (priceUnresolved) { setLineValidationError("Revisá los precios antes de continuar."); return; }
    try { validateDraftDocumentLines(lines, documentForm); if(totalDraft<=0)throw new Error("El total del documento debe ser mayor a cero."); }
    catch (error) { setLineValidationError(getErrorMessage(error)); return; }
    if (shareAfterIssue) onSubmit(intent, true);
    else onSubmit(intent);
  };

  const reviewRemitoIssue = () => {
    setSubmitAttempted(true);
    if (isInternal && (!documentForm.technician_id || !documentForm.internal_remito_type)) {
      document.getElementById(!documentForm.technician_id ? "document-technician" : "document-internal-reason")?.focus(); return;
    }
    if (!recipientReady) { setLineValidationError("Seleccioná el destinatario registrado antes de continuar."); document.getElementById("document-registered-customer")?.focus(); return; }
    if (priceUnresolved) { setLineValidationError("Revisá los precios antes de continuar."); return; }
    try { validateDraftDocumentLines(lines, documentForm); if(totalDraft<=0)throw new Error("El total del documento debe ser mayor a cero."); }
    catch (error) { setLineValidationError(getErrorMessage(error)); return; }
    setIssueReview(true);
  };
  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    submitWithIntent("SAVE_DRAFT");
  };

  const guard = useDialogDiscardGuard({
    open,
    snapshot: JSON.stringify([!editingDocId && lines.length===0 ? {...documentForm,price_list_id:""} : documentForm, lines, vatDisplay]),
    busy: isSubmitting,
    onClose: () => {
      onOpenChange(false);
      setItemSearch("");
      setComboQuantities({});
      setDetailsOpen(false);
      setDiscountOpen(false);
      setGlobalDiscount("");
      setViewTab("edit"); setExpandedLine(null); setShowCatalog(false);
      onResetDraftForm();
    },
  });

  return (
    <>
    <EntityDialog
      open={open}
      onOpenChange={(nextOpen) => { if (nextOpen) onOpenChange(true); else guard.requestClose(); }}
      title={editingDocId ? (isReturn ? "Editar devolución" : "Editar borrador") : documentForm.doc_type === "PRESUPUESTO" ? "Nuevo presupuesto" : "Nuevo remito"}
      mobileFullScreen
      busy={isSubmitting}
      focusHeading
      description={isBudget ? "Cotización de productos sin movimiento de stock." : isInternal ? "Entrega de materiales a personal interno." : isReturn ? "Devolución vinculada al remito de origen." : "Entrega comercial de productos del catálogo."}
      footer={<div className="flex w-full flex-wrap items-center justify-between gap-2 bg-background">
          <div className="min-w-0" aria-label="Importes del documento">
            <p className="text-sm font-semibold tabular-nums">{lines.length} {lines.length===1?"línea":"líneas"} · {formatMoney(totalDraft)}</p>
            <p className="text-xs text-muted-foreground hidden sm:block">{isBudget ? "No afecta stock ni Caja." : "La salida se registra únicamente al emitir."}</p>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" className="hidden min-h-11 sm:min-h-9 sm:inline-flex" disabled={isSubmitting} onClick={guard.requestClose}>Cancelar</Button>
            <Button data-ux-control="documents.save" type="submit" form="document-editor-form" disabled={cannotSubmit} variant={(isBudget && canSendBudget) || (documentForm.doc_type === "REMITO" && canIssueOnCreate) ? "outline" : "default"} size="sm" className="min-h-11 sm:min-h-9">
              {isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {isSubmitting ? "Procesando..." : "Guardar borrador"}
            </Button>
            {documentForm.doc_type === "PRESUPUESTO" && canSendBudget ? (
              <>
                <Button data-ux-control="documents.submit" type="button" size="sm" className="min-h-11 sm:min-h-9" disabled={cannotSubmit} onClick={() => submitWithIntent("SEND_BUDGET")}>Emitir presupuesto</Button>
                <Button data-ux-control="documents.submit" type="button" variant="outline" size="sm" className="min-h-11 sm:min-h-9" disabled={cannotSubmit} onClick={() => submitWithIntent("SEND_BUDGET", true)}>Emitir y compartir</Button>
              </>
            ) : null}
            {documentForm.doc_type === "REMITO" && canIssueOnCreate ? (
              <Button
                data-ux-control="documents.submit"
                type="button"
                disabled={cannotSubmit}
                size="sm" className="min-h-11 sm:min-h-9"
                onClick={reviewRemitoIssue}
              >
                Revisar y emitir
              </Button>
            ) : null}
          </div>
        </div>}
      contentClassName="sm:!w-[min(96vw,1440px)] sm:!max-w-[1440px] sm:!max-h-[94dvh] overflow-hidden"
      bodyClassName="bg-muted/25"
      headerClassName="pb-3"
    >
      <form id="document-editor-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="flex items-center justify-between gap-3 border-b bg-background px-2" role="tablist" aria-label="Vista del editor" onKeyDown={event=>{if(!buildPreviewHtml||!["ArrowLeft","ArrowRight","Home","End"].includes(event.key))return;event.preventDefault();const next=event.key==="Home"?"edit":event.key==="End"?"preview":viewTab==="edit"?"preview":"edit";setViewTab(next);document.getElementById(`composer-${next}-tab`)?.focus();}}>
          <div className="flex gap-3">
            <Button type="button" role="tab" id="composer-edit-tab" aria-controls="composer-edit-panel" tabIndex={viewTab==="edit"?0:-1} aria-selected={viewTab==="edit"} variant="ghost" className={`rounded-none border-b-2 ${viewTab==="edit"?"border-primary font-semibold":"border-transparent text-muted-foreground"}`} onClick={()=>setViewTab("edit")}>Crear documento</Button>
            <Button type="button" role="tab" id="composer-preview-tab" aria-controls="composer-preview-panel" tabIndex={viewTab==="preview"?0:-1} aria-selected={viewTab==="preview"} disabled={!buildPreviewHtml} variant="ghost" className={`rounded-none border-b-2 ${viewTab==="preview"?"border-primary font-semibold":"border-transparent text-muted-foreground"}`} onClick={()=>setViewTab("preview")}>Vista previa</Button>
          </div><CategoryBadge>Borrador</CategoryBadge>
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0 space-y-4">
        {viewTab==="preview" && buildPreviewHtml ? <section className="rounded-xl border bg-card p-4" role="tabpanel" id="composer-preview-panel" aria-labelledby="composer-preview-tab"><div className="flex items-center justify-between gap-2 pb-3"><div><h2 className="font-semibold">Vista previa del comprobante</h2><p className="text-xs text-muted-foreground">Sin numeración ni validez comercial hasta guardar y emitir.</p></div><Button type="button" variant="outline" onClick={()=>setViewTab("edit")}>Volver a editar</Button></div><iframe title="Vista previa del borrador" sandbox="" className="h-[min(65vh,720px)] w-full rounded-md border bg-white" srcDoc={buildPreviewHtml().replace("</head>","<style>.print-action{display:none!important}</style></head>")} /></section>:null}
        <div role="tabpanel" id="composer-edit-panel" aria-labelledby="composer-edit-tab" hidden={viewTab!=="edit"} className="space-y-4">

        {!isBudget && !isReturn ? <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/20 px-3 py-2 text-xs"><b className="text-primary">1 · Datos y productos</b><span className="text-muted-foreground">→ 2 · Revisar emisión → 3 · Emitido</span><span className="ml-auto text-muted-foreground">{isInternal ? "Retiro interno · sin oferta de cobro" : "Comercial · Caja se registra por separado"}</span></div> : null}
        {recipientDataError ? <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm">No se pudieron consultar clientes, técnicos o servicios. <Button type="button" variant="outline" size="sm" onClick={onRetryRecipients}>Reintentar destinatarios</Button></div>:null}
        {stockError ? <div role="alert" className="flex items-center justify-between gap-3 rounded-md border p-3 text-sm">No se pudo consultar el stock actual. <Button type="button" variant="outline" size="sm" onClick={onRetryStock}>Reintentar stock</Button></div> : null}
        {itemAliasesError ? <div role="alert" className="flex items-center justify-between gap-3 rounded-md border p-3 text-sm">No se pudieron cargar los alias de productos. <Button type="button" variant="outline" size="sm" onClick={onRetryAliases}>Reintentar</Button></div> : null}
        {isReturn ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            Devolución de remito origen: <span className="font-semibold">{sourceDocumentLabel ?? "sin referencia visible"}</span>
          </div>
        ) : null}

        <div className="rounded-xl border border-border bg-card">
          <div className="flex items-center justify-between gap-2 px-4 pt-4"><h2 className="font-semibold text-lg">{isBudget?"1. Cliente y condiciones":"1. Tipo de operación y destinatario"}</h2><CategoryBadge>{isInternal?"Interno histórico":"Comercial"}</CategoryBadge></div>
          <Collapsible open={detailsOpen} onOpenChange={setDetailsOpen}>
            <div className="p-3 grid grid-cols-2 gap-3 lg:grid-cols-4 items-start [&>div]:min-w-0">
              <div className={isBudget?"order-4 col-span-1 space-y-1":"order-4 col-span-2 space-y-1 lg:col-span-1"}>
                <Label>{isBudget ? "Lista de precios (opcional)" : "Lista de precios *"}</Label>
                <Select value={isBudget && !documentForm.price_list_id ? MANUAL_PRICE_LIST_VALUE : documentForm.price_list_id} onValueChange={(value) => {
                  setLinkingManualIndex(null);
                  setItemSearch("");
                  onPriceListChange(value === MANUAL_PRICE_LIST_VALUE ? "" : value);
                }}>
                  <SelectTrigger className="h-9" aria-label="Lista de precios">
                    <SelectValue placeholder="Seleccionar lista" />
                  </SelectTrigger>
                  <SelectContent>
                    {isBudget ? <SelectItem value={MANUAL_PRICE_LIST_VALUE}>Sin lista (líneas libres)</SelectItem> : null}
                    {priceLists.map((priceList) => (
                      <SelectItem key={priceList.id} value={priceList.id}>
                        {priceList.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {documentForm.doc_type === "REMITO" && !isReturn ? <div className="order-first space-y-1"><Label>Uso del remito *</Label><div className="min-h-10 rounded-md border bg-muted/15 px-3 py-2 text-sm font-medium">{isInternal?"Personal interno (histórico)":"Entrega comercial"}</div></div>:null}
              {isBudget ? <div className="order-5 space-y-1"><Label htmlFor="document-valid-until">Válido hasta</Label><Input id="document-valid-until" aria-label="Válido hasta" type="date" value={documentForm.valid_until} onChange={event=>setDraftForm(previous=>({...previous,valid_until:event.target.value}))}/></div>:null}

                {!isInternal ? <div className="order-1 space-y-1">
                  <Label>Destinatario</Label>
                  <Select
                  value={documentForm.recipient_type ?? (documentForm.customer_id ? "REGISTERED" : "OCCASIONAL")}
                    disabled={isCustomerLockedByService}
                    onValueChange={(value) =>
                      setDraftForm((previousForm) =>
                        changeDocumentRecipientType(previousForm, value as "OCCASIONAL" | "REGISTERED"),
                      )
                    }
                  >
                    <SelectTrigger aria-label="Destinatario" className="h-9"><SelectValue placeholder="Seleccionar destinatario" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="OCCASIONAL">{OCCASIONAL_CUSTOMER_DISPLAY_NAME}</SelectItem>
                      <SelectItem value="REGISTERED">Cliente registrado</SelectItem>
                    </SelectContent>
                  </Select>
                </div> : null}

                {documentForm.recipient_type === "REGISTERED" && !isInternal ? <div className="order-2 col-span-2 space-y-1 lg:col-span-1">
                  <Label>Cliente registrado</Label>
                  {customers.length>25 ? <ClearableSearchInput aria-label="Buscar cliente registrado" placeholder="Nombre o CUIT" value={customerSearch} onValueChange={setCustomerSearch} disabled={isCustomerLockedByService}/>:null}
                  <Select
                    value={documentForm.customer_id || "__none__"}
                    disabled={isCustomerLockedByService}
                    onValueChange={(value) => {
                      setCustomerSearch("");
                      setDraftForm((previousForm) => {
                        const nextCustomerId = value === "__none__" ? "" : value;
                        const pickedCustomer = customers.find((customer) => customer.id === nextCustomerId) ?? null;
                        return {
                          ...previousForm,
                          customer_id: nextCustomerId,
                          customer_name: pickedCustomer?.name ?? "",
                          service_id: "",
                        };
                      });
                    }}
                  >
                    <SelectTrigger id="document-registered-customer" aria-label="Cliente registrado" className="h-9"><SelectValue placeholder="Seleccionar cliente registrado" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Seleccionar cliente</SelectItem>
                      {visibleCustomers.map((customer) => (
                        <SelectItem key={customer.id} value={customer.id}>{customer.name}{customer.cuit ? ` · ${customer.cuit}`:""}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {customers.length>25 && !visibleCustomers.length ? <p className="text-xs text-muted-foreground">Sin coincidencias. Probá otro nombre o CUIT.</p>:null}
                  {isCustomerLockedByService ? (
                    <p className="text-xs text-muted-foreground">
                      Cliente bloqueado por el servicio asociado. Desvincula el servicio para cambiar cliente.
                    </p>
                  ) : null}
                </div> : null}

                {!isInternal ? <div className="order-3 space-y-1">
                  <Label>Condición de venta</Label>
                  <Input aria-label="Condición de venta" className="h-9" readOnly value={customerPaymentTerms(documentForm.recipient_type === "REGISTERED" ? customers.find(customer => customer.id === documentForm.customer_id) : null)} />
                </div> : null}

                {isInternal ? <div className="space-y-1">
                  <Label>{isInternal ? "Técnico responsable *" : "Técnico asociado"}</Label>
                  <Select
                    value={documentForm.technician_id || "__none__"}
                    onValueChange={(value) =>
                      setDraftForm((previousForm) => ({
                        ...previousForm,
                        technician_id: value === "__none__" ? "" : value,
                      }))
                    }
                  >
                    <SelectTrigger id="document-technician" aria-label={isInternal ? "Técnico responsable" : "Técnico asociado"} aria-invalid={showTechnicianRequired || undefined} className="h-9"><SelectValue placeholder="Sin seleccionar" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Sin seleccionar</SelectItem>
                      {technicians.map((technician) => (
                        <SelectItem key={technician.id} value={technician.id}>
                          {technician.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {showTechnicianRequired ? (
                    <p className="text-xs font-medium text-destructive">Selecciona un técnico responsable para el remito interno.</p>
                  ) : null}
                </div> : null}

                {documentForm.doc_type === "REMITO" && documentForm.customer_kind === "INTERNO" ? (
                  <div className="space-y-1">
                    <Label>Tipo / motivo interno *</Label>
                    <Select
                      value={documentForm.internal_remito_type || "__none__"}
                      onValueChange={(value) =>
                        setDraftForm((previousForm) => ({
                          ...previousForm,
                          internal_remito_type:
                            value === "__none__" ? "" : (value as InternalRemitoType),
                        }))
                      }
                    >
                      <SelectTrigger id="document-internal-reason" aria-label="Tipo / motivo interno" aria-invalid={showInternalTypeRequired || undefined} className="h-9"><SelectValue placeholder="Seleccionar" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="CUENTA_CORRIENTE">Cuenta corriente</SelectItem>
                        <SelectItem value="DESCUENTO_SUELDO">Descuento de sueldo</SelectItem>
                      </SelectContent>
                    </Select>
                    {showInternalTypeRequired ? (
                      <p className="text-xs font-medium text-destructive">Selecciona el tipo o motivo interno del remito.</p>
                    ) : null}
                  </div>
                ) : null}
            </div>
                {documentForm.doc_type === "REMITO" && !isReturn && !isInternal && Boolean(documentForm.customer_id) ? (
                  <div className="space-y-1 px-3 pb-3">
                    <Label>Servicio asociado</Label>
                    <Select
                      value={documentForm.service_id || "__none__"}
                      onValueChange={(value) =>
                        setDraftForm((previousForm) => ({
                          ...previousForm,
                          service_id: value === "__none__" ? "" : value,
                        }))
                      }
                    >
                      <SelectTrigger aria-label="Servicio asociado" className="h-9"><SelectValue placeholder="Sin servicio" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">Sin servicio</SelectItem>
                        {filteredServiceOptions.map((service) => (
                          <SelectItem key={service.id} value={service.id}>
                            {service.jobTitle} / {service.title}{service.customerName ? ` - ${service.customerName}` : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {documentForm.service_id ? (
                      <div className="flex flex-col gap-2 rounded-lg border border-border/70 bg-muted/20 p-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
                        <span>
                          Servicio vinculado: {selectedServiceOption ? `${selectedServiceOption.jobTitle} / ${selectedServiceOption.title}` : "servicio asociado"}.
                          {" "}El cliente no puede cambiar mientras siga vinculado.
                        </span>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8 shrink-0"
                          onClick={() =>
                            setDraftForm((previousForm) => ({
                              ...previousForm,
                              service_id: "",
                            }))
                          }
                        >
                          Desvincular servicio para cambiar cliente
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ) : null}


              <div className="border-t border-border">
                <CollapsibleTrigger asChild>
                  <Button type="button" variant="ghost" className="min-h-11 sm:min-h-9 w-full justify-start">
                    {detailsOpen ? <ChevronUp className="mr-2 h-4 w-4" /> : <ChevronDown className="mr-2 h-4 w-4" />}
                    {detailsOpen ? "Ocultar datos de entrega y vendedor" : "Datos de entrega y vendedor"}
                  </Button>
                </CollapsibleTrigger>
              </div>

            <CollapsibleContent className="px-4 pb-4 border-t border-border/60 bg-muted/10 pt-4 rounded-b-xl">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
                {(documentForm.customer_id && !isInternal) ? <div className="space-y-1">
                  <Label>{isInternal ? "Técnico responsable *" : "Técnico asociado"}</Label>
                  <Select
                    value={documentForm.technician_id || "__none__"}
                    onValueChange={(value) =>
                      setDraftForm((previousForm) => ({
                        ...previousForm,
                        technician_id: value === "__none__" ? "" : value,
                      }))
                    }
                  >
                    <SelectTrigger id="document-technician" aria-label={isInternal ? "Técnico responsable" : "Técnico asociado"} aria-invalid={showTechnicianRequired || undefined} className="h-9"><SelectValue placeholder="Sin seleccionar" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Sin seleccionar</SelectItem>
                      {technicians.map((technician) => (
                        <SelectItem key={technician.id} value={technician.id}>
                          {technician.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {showTechnicianRequired ? (
                    <p className="text-xs font-medium text-destructive">Selecciona un técnico responsable para el remito interno.</p>
                  ) : null}
                </div> : null}


                <div className="space-y-1">
                  <Label>Vendedor</Label>
                  <Select value={salespeople.find(person => person.name === documentForm.salesperson)?.id ?? (documentForm.salesperson ? "historical" : "none")} onValueChange={id => setDraftForm(previous => ({ ...previous, salesperson: salespeople.find(person => person.id === id)?.name ?? "" }))}>
                    <SelectTrigger aria-label="Vendedor" className="h-9"><SelectValue placeholder="Seleccionar vendedor" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Sin vendedor</SelectItem>
                      {documentForm.salesperson && !salespeople.some(person => person.name === documentForm.salesperson) ? <SelectItem value="historical" disabled>{documentForm.salesperson}</SelectItem> : null}
                      {salespeople.map(person => <SelectItem key={person.id} value={person.id}>{person.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>

                {!isInternal ? <div className="space-y-1"><Label htmlFor="document-delivery-address">Dirección de entrega (opcional)</Label><Input id="document-delivery-address" value={documentForm.delivery_address} onChange={event=>setDraftForm(previous=>({...previous,delivery_address:event.target.value}))}/></div>:null}
                {isBudget && !documentForm.customer_id ? <div className="space-y-1"><Label htmlFor="document-casual-name">Nombre para la cotización (opcional)</Label><Input id="document-casual-name" value={documentForm.customer_name==="Cliente ocasional"?"":documentForm.customer_name} onChange={event=>setDraftForm(previous=>({...previous,customer_name:event.target.value}))}/></div>:null}

              </div>
            </CollapsibleContent>
          </Collapsible>
        </div>

        <div className="space-y-3 rounded-xl border border-border bg-card p-3 sm:p-4">
          {priceDataError ? <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm">No se pudieron verificar los datos de catálogo o precios. <Button type="button" variant="outline" size="sm" onClick={onRetryPriceData}>Reintentar catálogo</Button></div>:null}
          {priceDataLoading ? <p role="status" className="text-sm text-muted-foreground">Consultando precios de la lista…</p>:null}
          {priceReview?.blocked.length ? <div role="status" className="rounded-lg border border-warning/30 bg-warning/5 p-3 text-sm"><strong>Revisá el catálogo</strong><ul className="mt-1 space-y-1">{priceReview.blocked.slice(0,6).map((reason,index)=><li key={index}>{reason}</li>)}</ul>{priceReview.blocked.length>6?<p>Y {priceReview.blocked.length-6} más.</p>:null}</div>:null}
          {!priceReview?.blocked.length && priceReview?.changes.length ? <section className="rounded-lg border border-warning/35 bg-warning/5 p-3 space-y-2"><h3 className="font-semibold text-sm">Hay precios vigentes distintos a los de este borrador</h3><p className="text-xs text-muted-foreground">No se cambió ningún importe. Elegí conservar los precios cotizados o actualizar sólo los que provienen de la lista o margen.</p><div className="flex flex-wrap gap-4 text-sm tabular-nums"><span>Actual: <b>{formatMoney(priceReview.beforeTotal)}</b></span><span>Con lista vigente: <b>{formatMoney(priceReview.currentTotal)}</b></span></div><div className="space-y-1 text-xs">{priceReview.changes.slice(0,5).map(change=><p key={change.index}>{change.before.description}: {formatMoney(change.before.unit_price)} → {formatMoney(change.current.unit_price)}</p>)}{priceReview.changes.length>5?<p>Y {priceReview.changes.length-5} cambios más.</p>:null}</div><div className="flex flex-wrap gap-2"><Button type="button" variant="outline" onClick={()=>onPriceChoice?.("keep")}>Conservar precios cotizados</Button><Button type="button" onClick={()=>onPriceChoice?.("update")}>Actualizar precios vigentes</Button></div></section>:null}
          <div className="flex flex-col gap-1">
            <h2 className="text-lg font-semibold">2. Productos y precios <span className="text-sm text-muted-foreground font-normal">({lines.length})</span></h2>
            {isReturn ? <p className="text-sm text-muted-foreground">Ajusta las cantidades a devolver.</p> : null}
            {isBudget ? (
              <p className="text-sm text-muted-foreground">
                Cotizá productos del catálogo o líneas manuales.
              </p>
            ) : null}
            {manualCount > 0 && isBudget ? (
              <p className="text-sm text-muted-foreground" role="status">
                {manualCount} {manualCount === 1 ? "línea sin vincular" : "líneas sin vincular"}. Para convertir a remito deberán vincularse al catálogo.
              </p>
            ) : null}
            {lineValidationError ? <p role="alert" className="text-sm font-medium text-destructive">{lineValidationError}</p> : null}
          </div>

          <div className={isReturn ? "hidden" : "space-y-3"}>
            {linkingManualIndex !== null ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/30 bg-muted/20 px-3 py-2 text-sm">
                <span>Vinculando línea {linkingManualIndex + 1}: buscá un producto del catálogo. Se conservará el precio manual.</span>
                <Button type="button" variant="ghost" size="sm" onClick={() => { setLinkingManualIndex(null); setItemSearch(""); }}>Cancelar vínculo</Button>
              </div>
            ) : null}
            <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center">
              <div ref={searchRef} className="w-full min-w-0 sm:flex-1">
              <ClearableSearchInput
                value={itemSearch}
                onValueChange={setItemSearch}
                placeholder={isBudget && !documentForm.price_list_id ? "Escribí el producto a cotizar" : "Buscar por SKU, nombre, alias, marca, modelo o atributos"}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    if (filteredItems.length > 0) handleAddItem(filteredItems[0].id);
                    else if (isBudget && !documentForm.price_list_id && linkingManualIndex === null && itemSearch.trim()) addManualLine(itemSearch);
                  }
                }}
              />
              </div>
              {isBudget && linkingManualIndex === null ? (
                <Button type="button" variant="outline" className="min-h-11 justify-center sm:min-h-9" aria-label="Agregar línea manual" onClick={() => addManualLine(itemSearch)} disabled={!canAddManualLine || isSubmitting}>
                  <Plus className="mr-2 h-4 w-4" /> Línea libre
                </Button>
              ) : null}
              {documentForm.price_list_id ? <Button type="button" disabled={isSubmitting || priceDataLoading} className="min-h-11 sm:min-h-9" onClick={()=>{setShowCatalog(true);searchRef.current?.querySelector("input")?.focus();}}><Plus className="mr-2 h-4 w-4"/> Del catálogo</Button>:null}
            </div>
            {isBudget && !documentForm.price_list_id ? <p className="text-xs text-muted-foreground">Sin lista: completá la descripción, unidad, cantidad y precio. Seleccioná una lista para buscar productos del catálogo.</p> : null}
            {filteredCombos.length > 0 ? (
              <div className="max-h-40 overflow-y-auto space-y-1 rounded-xl border border-border/70 bg-background/70 p-2">
                <p className="px-1 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">Combos</p>
                {filteredCombos.map((combo) => (
                  <div key={combo.id} className="flex flex-col gap-2 rounded-lg border border-border/60 bg-card px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <div className="text-sm font-medium leading-5 break-words">{combo.name}</div>
                      <div className="text-xs text-muted-foreground break-words">{combo.description ?? "Sin descripcion"}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="w-20">
                        <Input
                          type="number"
                          min={1}
                          step="any"
                          value={comboQuantities[combo.id] ?? "1"}
                          onChange={(event) =>
                            setComboQuantities((previous) => ({ ...previous, [combo.id]: event.target.value }))
                          }
                        />
                      </div>
                      <Button type="button" size="sm" onClick={() => handleAddCombo(combo.id)}>Agregar combo</Button>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}

            {itemSearch.trim().length > 0 || showCatalog ? (
              filteredItems.length > 0 ? (
                <div className="rounded-xl border border-border/70 bg-background/70 p-2">
                  <div className="flex items-center justify-between gap-3 px-1 pb-2 text-xs text-muted-foreground">
                    <span>{itemSearchResults.length} producto{itemSearchResults.length === 1 ? "" : "s"} encontrado{itemSearchResults.length === 1 ? "" : "s"}</span>
                    {itemSearchResults.length > filteredItems.length ? <span>Mostrando los primeros {filteredItems.length}</span> : null}
                  </div>
                  <div className="max-h-[min(46vh,28rem)] space-y-2 overflow-y-auto pr-1 [scrollbar-gutter:stable]">
                  {filteredItems.map((item) => {
                    const alreadyAdded = lineCountByItemId.has(item.id);
                    const displayName = buildItemDisplayName(item);
                    return (
                      <div
                        key={item.id}
                        className="flex flex-col gap-2 rounded-lg border border-border/60 bg-card px-3 py-2 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-medium leading-5 break-words">
                            {displayName}
                          </div>
                          <div className="text-xs text-muted-foreground break-words">
                            {item.sku ? `SKU ${item.sku} · ` : ""}
                            Unidad: {item.unit || "un"}
                            {" | "}
                            Stock disponible: {item.available_stock == null || !Number.isFinite(item.available_stock) ? "Sin consultar" : item.available_stock.toLocaleString("es-AR", { maximumFractionDigits: 3 })}
                            {alreadyAdded ? " | Ya agregado" : ""}
                          </div>
                        </div>
                        <Button type="button" size="sm" onClick={() => handleAddItem(item.id)}>
                          {linkingManualIndex !== null ? "Vincular" : alreadyAdded ? "Sumar" : "Agregar"}
                        </Button>
                      </div>
                    );
                  })}
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-border/70 px-4 py-5 text-sm text-muted-foreground">
                  {isBudget && linkingManualIndex === null ? "No hay productos de catálogo para mostrar. Podés agregarlo como línea manual." : "No hay resultados para mostrar."}
                </div>
              )
            ) : null}
          </div>

          <div data-table-id="documents-editor-lines" data-table-pattern="editor" data-table-layout="editable-grid" className="space-y-2">
            {lines.length > 0 ? <Button type="button" variant="outline" size="sm" aria-expanded={discountOpen} onClick={() => setDiscountOpen(!discountOpen)} className="min-h-11 sm:min-h-9"><Percent className="mr-2 h-4 w-4" /> Descuento general {discountOpen ? <ChevronUp className="ml-1 h-4 w-4" /> : <ChevronDown className="ml-1 h-4 w-4" />}</Button> : null}
            {lines.length > 0 && discountOpen ? (
              <div className="flex flex-col gap-2 rounded-lg border border-border/70 bg-background/80 px-3 py-2 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0">
                  <p className="text-sm font-semibold leading-5">Descuento general</p>
                  <p className="text-xs text-muted-foreground">
                    Aplica el porcentaje sobre el precio actual de todas las líneas y cambia su modo a precio manual.
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <div>
                    <Label htmlFor="document-global-discount" className="sr-only">Porcentaje</Label>
                    <div className="relative">
                      <Input
                        id="document-global-discount"
                        className="h-9 w-24 pr-8 text-right"
                        type="number"
                        min={0}
                        max={99.99}
                        step="0.01"
                        value={globalDiscount}
                        onChange={(event) => setGlobalDiscount(event.target.value)}
                        placeholder="10"
                      />
                      <Percent className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-9 px-3"
                    onClick={() => { applyGlobalDiscount(); setDiscountOpen(false); setGlobalDiscount(""); }}
                    disabled={!Number.isFinite(Number(globalDiscount)) || Number(globalDiscount) <= 0 || Number(globalDiscount) >= 100}
                  >
                    Aplicar
                  </Button>
                </div>
              </div>
            ) : null}
            {lines.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border/70 px-4 py-10 text-center text-sm text-muted-foreground bg-muted/10">
                <Search className="h-8 w-8 mb-3 text-muted-foreground/30" />
                Todavía no hay productos agregados.
                <br />
                {isBudget ? "Usá el buscador o agregá una línea manual." : "Usá el buscador para agregarlos."}
              </div>
            ) : (
              <div className="stock-editor-grid-head sticky top-0 z-20 hidden rounded-md border border-border px-3 py-2 text-xs font-semibold text-muted-foreground xl:grid xl:grid-cols-[minmax(0,2fr)_72px_72px_minmax(100px,0.9fr)_minmax(110px,0.9fr)_88px] xl:gap-3">
                <div>Producto</div>
                <div className="text-right">Stock</div>
                <div className="text-right">Cant.</div>
                <div className="text-right">Precio final</div>
                <div className="text-right">Importe final</div>
                <div className="sr-only">Acciones</div>
              </div>
            )}

            {lines.map((line, index) => {
              const isManualLine = isBudget && !line.item_id;
              const lockPrice = !isManualLine && line.pricing_mode !== "MANUAL_PRICE";
              const lineTotal = quotedLineTotal(line);
              const stock = line.item_id ? availableItems.find(item=>item.id===line.item_id)?.available_stock : undefined;
              const isEditingPrice = expandedLine===index;

              return (
                <div key={`${line.item_id ?? "manual"}-${index}`} className="stock-table-card group transition-colors hover:border-border">
                  <div className="grid grid-cols-2 gap-3 xl:grid-cols-[minmax(0,2fr)_72px_72px_minmax(100px,0.9fr)_minmax(110px,0.9fr)_88px] xl:items-center">
                    <div className="col-span-2 min-w-0 xl:col-span-1">
                      {isManualLine ? (
                        <div className="space-y-2">
                          <Label htmlFor={`manual-line-description-${index}`} className="text-xs text-muted-foreground">Descripción</Label>
                          <Input id={`manual-line-description-${index}`} aria-label={`Descripción línea manual ${index + 1}`} maxLength={MANUAL_BUDGET_DESCRIPTION_LIMIT}
                            placeholder="Producto, marca, modelo o detalle" value={line.description}
                            onChange={event => updateLine(index, { description: event.target.value })} />
                          <div className="flex flex-wrap items-center gap-2">
                            <CategoryBadge>Sin catálogo</CategoryBadge>
                            <Select value={line.unit || "un"} onValueChange={unit => updateLine(index, { unit })}>
                              <SelectTrigger aria-label={`Unidad línea manual ${index + 1}`} className="h-9 w-24"><SelectValue /></SelectTrigger>
                              <SelectContent>{SALE_UNIT_OPTIONS.map(unit => <SelectItem key={unit} value={unit}>{unit}</SelectItem>)}</SelectContent>
                            </Select>
                            {onLinkManualLine ? <Button type="button" variant="ghost" size="sm" disabled={!documentForm.price_list_id || isSubmitting}
                              title={!documentForm.price_list_id ? "Seleccioná una lista de precios" : undefined}
                              onClick={() => { setLinkingManualIndex(index); setItemSearch(line.description); }}>
                              <Link2 className="mr-1 h-4 w-4" /> Vincular al catálogo
                            </Button> : null}
                          </div>
                        </div>
                      ) : <>
                      <div className="text-sm font-semibold text-foreground leading-5 break-words">
                        {line.description}
                      </div>
                      <div className="mt-0.5 text-xs text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1">
                        {line.sku_snapshot && <span>SKU {line.sku_snapshot}</span>}
                        <span>Unidad: {line.unit || "un"}</span>
                        {isEditingPrice ? <span>Sugerido: {formatMoney(line.suggested_unit_price)}</span>:null}
                        {isEditingPrice && line.unrounded_suggested_unit_price !== null
                          && line.unrounded_suggested_unit_price !== undefined
                          && line.unrounded_suggested_unit_price !== line.suggested_unit_price ? (
                            <span title={`Original sugerido: ${formatMoney(line.unrounded_suggested_unit_price)}`}>
                              <InfoBadge>Redondeado</InfoBadge>
                            </span>
                          ) : null}
                        {isEditingPrice && line.is_product_override ? (
                          <span title="Usa precio personalizado para esta lista">
                            <CategoryBadge>Personalizado</CategoryBadge>
                          </span>
                        ) : null}
                      </div>
                      </>}
                    </div>

                    <div className="space-y-1 xl:space-y-0 text-right"><Label className="text-xs text-muted-foreground xl:hidden">Stock</Label><p className="text-sm tabular-nums" aria-label={`Stock de ${line.description}`}>{isManualLine?"—":stock===undefined||!Number.isFinite(stock)?"Sin consultar":`${stock.toLocaleString("es-AR",{maximumFractionDigits:3})} ${line.unit}`}</p></div>
                    <div className="space-y-1 xl:space-y-0">
                      <Label className="text-xs text-muted-foreground xl:hidden">Cantidad</Label>
                      <EditableNumberInput
                        aria-label={isManualLine ? `Cantidad línea manual ${index + 1}` : `Cantidad de ${line.description}`}
                        className="h-9 text-sm tabular-nums text-right"
                        type="number"
                        min={0.001}
                        step="any"
                        value={line.quantity}
                        onValueChange={(quantity) => updateLine(index, { quantity })}
                      />
                    </div>

                    <div className="space-y-1 xl:space-y-0">
                      <Label className="text-xs text-muted-foreground xl:hidden">Unitario final</Label>
                      {isManualLine || isEditingPrice ? <EditableNumberInput
                        aria-label={isManualLine ? `Precio unitario línea manual ${index + 1}` : `Precio unitario de ${line.description}`}
                        className="h-9 text-sm tabular-nums text-right"
                        type="number"
                        min={0}
                        step="any"
                        disabled={lockPrice}
                        value={line.unit_price}
                        onValueChange={(unitPrice) =>
                          updateLine(index, {
                            unit_price: unitPrice,
                            price_overridden_at: new Date().toISOString(),
                          })
                        }
                      />:<div className="text-right font-semibold tabular-nums">{formatMoney(line.unit_price)}<p className="text-xs font-normal text-muted-foreground">{line.pricing_mode==="LIST_PRICE"?(priceReview?.changes.some(change=>change.index===index)?"Precio cotizado":line.is_product_override?"Particular de lista":"Lista vigente"):"Personalizado"}</p></div>}
                    </div>

                    <div className="space-y-1 xl:space-y-0">
                      <Label className="text-xs text-muted-foreground xl:hidden">Total</Label>
                      <div className="flex min-h-9 items-center rounded-lg border border-border/40 bg-muted/20 px-3 py-1">
                        <div className="w-full break-words text-right text-sm font-semibold tabular-nums text-foreground">{formatMoney(lineTotal)}</div>
                      </div>
                    </div>

                    <div className="col-span-2 flex items-center justify-end gap-1 xl:col-span-1">
                      {!isManualLine ? <Button type="button" variant="ghost" size="icon" className="h-11 w-11 sm:h-9 sm:w-9" aria-label={`Editar precio de ${line.description}`} aria-expanded={isEditingPrice} onClick={()=>setExpandedLine(isEditingPrice?null:index)} title="Editar precio"><Pencil className="h-4 w-4"/></Button>:null}
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-11 w-11 sm:h-9 sm:w-9 text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-all"
                        onClick={() => { setLinkingManualIndex(null); setExpandedLine(null); setLineValidationError(null); removeLine(index); }}
                        aria-label={`Eliminar línea ${index + 1}`}
                        title="Eliminar linea"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                  {isEditingPrice && !isManualLine ? <div className="mt-2 rounded-lg border bg-muted/20 p-3"><h3 className="mb-2 text-xs font-semibold">Ajustes de precio · sólo este documento</h3>                    <div className="space-y-1 xl:space-y-0">
                      <Label className="text-xs text-muted-foreground">Modo de precio</Label>
                      {isManualLine ? <div className="text-sm text-muted-foreground">Precio manual</div> : <Select
                        value={line.pricing_mode}
                        onValueChange={(value) => {
                          const nextMode = value as LinePricingMode;
                          if (nextMode === "LIST_PRICE") {
                            updateLine(index, {
                              pricing_mode: nextMode,
                              unit_price: line.suggested_unit_price,
                              manual_margin_pct: null,
                              price_overridden_at: null,
                              price_overridden_by: null,
                            });
                            return;
                          }

                          if (nextMode === "MANUAL_MARGIN") {
                            const marginPct =
                              line.manual_margin_pct ?? line.list_utilidad_pct_snapshot ?? 0;
                            updateLine(index, {
                              pricing_mode: nextMode,
                              manual_margin_pct: Number(marginPct),
                              unit_price: calculatePriceFromCostBase(
                                line.base_cost_snapshot ?? 0,
                                line.list_flete_pct_snapshot,
                                Number(marginPct),
                                line.list_impuesto_pct_snapshot,
                              ),
                              price_overridden_at: new Date().toISOString(),
                            });
                            return;
                          }

                          updateLine(index, {
                            pricing_mode: nextMode,
                            price_overridden_at: new Date().toISOString(),
                          });
                        }}
                      >
                        <SelectTrigger aria-label={`Modo de precio de ${line.description}`} className="h-9 text-sm"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="LIST_PRICE">{PRICING_MODE_LABEL.LIST_PRICE}</SelectItem>
                          <SelectItem value="MANUAL_MARGIN">{PRICING_MODE_LABEL.MANUAL_MARGIN}</SelectItem>
                          <SelectItem value="MANUAL_PRICE">{PRICING_MODE_LABEL.MANUAL_PRICE}</SelectItem>
                        </SelectContent>
                      </Select>}
                      {!isManualLine && line.pricing_mode === "MANUAL_MARGIN" ? <div className="mt-2 space-y-1">
                      <Label className="text-xs text-muted-foreground">Margen %</Label>
                      <EditableNumberInput
                        aria-label={`Margen de ${line.description}`}
                        className="h-9 text-sm tabular-nums text-right"
                        type="number"
                        min={0}
                        step="any"
                        disabled={isManualLine || line.pricing_mode !== "MANUAL_MARGIN"}
                        placeholder="N/A"
                        value={
                          line.pricing_mode === "MANUAL_MARGIN"
                            ? (line.manual_margin_pct ?? 0)
                            : ""
                        }
                        onValueChange={(marginPct) => {
                          updateLine(index, {
                            manual_margin_pct: marginPct,
                            unit_price: calculatePriceFromCostBase(
                              line.base_cost_snapshot ?? 0,
                              line.list_flete_pct_snapshot,
                              marginPct,
                              line.list_impuesto_pct_snapshot,
                            ),
                            price_overridden_at: new Date().toISOString(),
                          });
                        }}
                      />
                    </div> : null}
                    </div>

</div>:null}
                </div>
              );
            })}
          </div>
        </div>

        <div className="space-y-2 rounded-xl border bg-card p-4">
          <div className="flex items-center justify-between"><h2 className="text-lg font-semibold">3. Observaciones para el cliente</h2><span className="text-xs text-muted-foreground">Opcional</span></div>
          <Label htmlFor="document-notes" className="sr-only">Notas generales</Label>
          <Textarea
            id="document-notes" className="resize-none min-h-[80px]"
            placeholder="Aclaraciones adicionales del documento..."
            value={documentForm.notes}
            onChange={(event) =>
              setDraftForm((previousForm) => ({ ...previousForm, notes: event.target.value }))
            }
          />
        </div>


        </div>
        </div>
        <aside className="space-y-3 lg:sticky lg:top-0 lg:self-start" aria-label="Resumen y control previo">
          <section className="rounded-xl border border-t-[3px] border-t-primary bg-card p-4 space-y-4"><h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Resumen del {isBudget?"presupuesto":"remito"}</h2><dl className="space-y-2 text-sm tabular-nums"><div className="flex justify-between gap-2"><dt className="text-muted-foreground">Subtotal sin IVA</dt><dd className="font-medium">{formatMoney(vat.subtotal)}</dd></div><div className="flex justify-between gap-2"><dt className="text-muted-foreground">IVA incluido</dt><dd className="font-medium">{formatMoney(vat.tax_total)}</dd></div><div className="border-t pt-3"><dt className="text-muted-foreground text-xs">Total final · ARS</dt><dd className="text-2xl font-bold tabular-nums">{formatMoney(totalDraft)}</dd></div></dl>
          {onVatDisplayChange ? <div className="border-t pt-3"><h3 className="text-sm font-semibold mb-2">Formato para el cliente</h3><div className="grid grid-cols-2 gap-1"><Button type="button" size="sm" aria-pressed={vatDisplay==="compact"} variant={vatDisplay==="compact"?"default":"outline"} onClick={()=>onVatDisplayChange("compact")}>Simple</Button><Button type="button" size="sm" aria-pressed={vatDisplay==="detailed"} variant={vatDisplay==="detailed"?"default":"outline"} onClick={()=>onVatDisplayChange("detailed")}>IVA detallado</Button></div><p className="text-xs text-muted-foreground mt-2">Sólo cambia la presentación. Los importes se conservan.</p></div>:null}
          <div className="border-t pt-3 space-y-2"><h3 className="text-sm font-semibold">Control previo</h3>{[[recipientReady,"Destinatario definido"],[linesReady,"Productos, cantidades e importes válidos"],[!priceUnresolved&&!priceDataError&&lines.length>0,"Precios confirmados"]].map(([ready,label])=><div key={String(label)} className="flex items-center gap-2 text-xs">{ready?<CheckCircle2 className="size-4 text-success shrink-0"/>:<AlertCircle className="size-4 text-warning shrink-0"/>}<span>{String(label)}</span></div>)}</div>
          <Button type="button" variant="outline" disabled={!buildPreviewHtml} className="w-full" onClick={()=>setViewTab("preview")}><Eye className="size-4 mr-2"/> Vista previa del comprobante</Button></section>
          <section className="rounded-xl border bg-card p-4 space-y-2"><h3 className="font-semibold">Próximo paso</h3><p className="text-xs leading-relaxed text-muted-foreground">{isBudget?"Emití y compartí con el cliente. Una vez aprobado, convertí a remito vinculando las líneas libres al catálogo.":"Revisá los productos y emití el remito. Caja se registra por separado. Las devoluciones quedan vinculadas al documento original."}</p></section>
        </aside>
        </div>
      </form>
    </EntityDialog>
    <DocumentConfirmationDialog open={issueReview} title="Confirmar emisión de remito" description={`Total con IVA: ${formatMoney(totalDraft)}. Se registrará salida de stock de ${lines.length} líneas. ${isInternal ? "Retiro interno: no se ofrece cobro automático." : "El débito de cuenta corriente se verifica según las condiciones del cliente. Caja sólo se ofrece después de emitir, sin registrar cobro automáticamente."} El servidor valida las cantidades acumuladas y las reglas de existencia antes de emitir.`} confirmLabel="Emitir remito" onOpenChange={setIssueReview} onConfirm={() => { setIssueReview(false); submitWithIntent("ISSUE_REMITO"); }} isPending={isSubmitting} tone="warning" />
    <UnsavedChangesDialog open={guard.confirmOpen} onOpenChange={guard.setConfirmOpen} onDiscard={guard.discard} />
    </>
  );
}
