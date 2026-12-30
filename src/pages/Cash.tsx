import { CashDailyExport } from "@/features/cash/components/CashDailyExport";
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { validatedCashBusinessDate } from "@/features/cash/lib/cashBusinessDateFilter";
import { AppLayout } from "@/components/AppLayout";
import { DataState } from "@/components/common/DataState";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { CompanyAccessNotice } from "@/components/common/CompanyAccessNotice";
import { Button } from "@/components/ui/button";
import { EntityDialog } from "@/components/common/EntityDialog";
import { ConfirmDeleteDialog } from "@/components/common/ConfirmDeleteDialog";
import { useDialogDiscardGuard } from "@/hooks/use-dialog-discard-guard";
import { EMPTY_MOVEMENT_FILTERS, EMPTY_HISTORY_FILTERS, filterCashMovements, filterCashHistory, summarizeVisibleMovements } from "@/features/cash/lib/view-filters";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { StatusBadge } from "@/components/common/VisualSystem";
import { PageContainer, PageHeader } from "@/components/ui/page";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/AuthContext";
import { useCompanyBrand } from "@/contexts/company-brand-context";
import { usePaginationSlice } from "@/hooks/use-pagination-slice";
import { getErrorMessage } from "@/lib/errors";
import { canCreateBilling, canViewSettlements } from "@/lib/permissions";
import { openPrintWindow } from "@/lib/print";
import { currentTimeInBuenosAires, formatBusinessDate, formatDateTime, formatMoney, todayBusinessDateInputValue } from "@/lib/formatters";
import { AlertTriangle, Plus } from "lucide-react";
import { CashClosureTab } from "@/features/cash/components/CashClosureTab";
import { CashExpensesTab } from "@/features/cash/components/CashExpensesTab";
import { CashHistoryTab } from "@/features/cash/components/CashHistoryTab";
import { CashSalesTab } from "@/features/cash/components/CashSalesTab";
import { CashOverviewPanel } from "@/features/cash/components/CashSummaryCards";
import { useCashData, openCashClosureForDate } from "@/features/cash/hooks/useCashData";
import { useCashMutations } from "@/features/cash/hooks/useCashMutations";
import { cashExpenseAttemptKey, makeExpenseAttempt, readExpenseAttempt, type ExpenseAttempt, type ExpenseAttemptMode, type ExpenseAttemptScope } from "@/features/cash/lib/expense-attempt";
import { useBillingActions } from "@/features/billing/hooks/useBillingActions";
import { useActiveBillingSourceIds, useBillingSettings } from "@/features/billing/hooks/useBillingData";
import { canUseCustomerForInvoiceA } from "@/features/customers/fiscal";
import { resolveDocumentRecipient } from "@/features/documents/utils";
import { AmountDisplay } from "@/components/common/VisualSystem";
import type { BillingInvoiceType } from "@/features/billing/types";
import type {
  CashClosureCounts,
  CashExpenseFormState,
  CashExpenseRow,
  CashPendingReceiptState,
  CashSaleFormState,
  CashMovementRow,
  CashSaleRow,
  PaymentMethod,
  SituationFilter,
} from "@/features/cash/types";
import {
  buildCashClosurePrintHtml,
  buildReceiptSearchText,
  formatRemitoOptionLabel,
  normalizeReceiptSearch,
  shouldAutoCloseCashClosure,
} from "@/features/cash/utils";

const CashReceiptDialog = lazy(async () => {
  const module = await import("@/features/cash/components/CashReceiptDialog");
  return { default: module.CashReceiptDialog };
});

const CashDocumentPreviewDialog = lazy(async () => {
  const module = await import("@/features/cash/components/CashDocumentPreviewDialog");
  return { default: module.CashDocumentPreviewDialog };
});

const CashClosurePreviewDialog = lazy(async () => {
  const module = await import("@/features/cash/components/CashClosurePreviewDialog");
  return { default: module.CashClosurePreviewDialog };
});

function CashDialogLoader() {
  return (
    <div className="flex items-center justify-center py-12 text-sm text-muted-foreground">
      Cargando detalle...
    </div>
  );
}

function blankExpenseForm(businessDate:string):CashExpenseFormState {
  return { businessDate, category:"OTROS", description:"", amount:"", expenseKind:"CAJA",
    hasReceipt:false, receiptReference:"", notes:"" };
}

type CashConfirmation = {
  companyId: string;
  date: string;
  title: string;
  description: string;
  label: string;
  kind: "sale" | "expense" | "closure" | "billing";
  id: string;
  invoiceType?: BillingInvoiceType;
  counts?: CashClosureCounts;
  expectedCash?: number;
  expectedSales?: number;
};

export default function CashPage() {
  const { currentCompany, user, actorUser, impersonationMeta } = useAuth();
  const [params, setParams] = useSearchParams();
  const requestedDate = validatedCashBusinessDate(params.get("date"));
  const readOnly = params.get("view") === "1";
  const rawTab = params.get("tab");
  const requestedStatus = params.get("status")==="PENDIENTE_COMPROBANTE" ? "PENDIENTE_COMPROBANTE":"ALL";
  const requestedTab = rawTab === "expenses" || rawTab === "history" || (!readOnly && rawTab === "closure") ? rawTab : "day";
  const key = [currentCompany?.id, user?.id, actorUser?.id, impersonationMeta?.impersonationId, requestedDate ?? todayBusinessDateInputValue(), readOnly,requestedStatus].join(":");
  return <CashWorkspace key={key} requestedDate={requestedDate} requestedStatus={requestedStatus} readOnly={readOnly} tab={requestedTab} setTab={(tab) => { const next = new URLSearchParams(params); next.set("tab",tab); setParams(next,{replace:true}); }} onDateChange={(date) => {
    const next = new URLSearchParams(params);
    next.set("date", date);
    setParams(next, { replace: true });
  }} />;
}

function CashWorkspace({ requestedDate, requestedStatus,readOnly, tab, setTab, onDateChange }: { requestedDate: string | null; requestedStatus:string; readOnly: boolean; tab: string; setTab:(tab:string)=>void; onDateChange: (date: string) => void }) {
  const navigate = useNavigate();
  const PAGE_SIZE_OPTIONS = [10, 50, 100, 200] as const;
  const { roles, currentCompany, companyRoleCodes, companyPermissionCodes, user, actorUser } = useAuth();
  const canCash = (permission: string) => !readOnly && (roles.includes("superadmin") || roles.includes("admin") || companyPermissionCodes?.includes(permission) || false);
  const canCloseCashAction = canCash("cash.close");
  const { toast } = useToast();
  const { settings: companySettings } = useCompanyBrand();
  const businessDate = requestedDate ?? todayBusinessDateInputValue();
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("EFECTIVO_REMITO");
  const [receiptKind, setReceiptKind] = useState<"REMITO" | "FACTURA">("REMITO");
  const [selectedRemitoId, setSelectedRemitoId] = useState<string>("__none__");
  const [receiptSearch, setReceiptSearch] = useState("");
  const [receiptReference, setReceiptReference] = useState("");
  const [notes, setNotes] = useState("");
  const [receiptDialogOpen, setReceiptDialogOpen] = useState(false);
  const [selectedSale, setSelectedSale] = useState<CashSaleRow | null>(null);
  const [pendingReceiptKind, setPendingReceiptKind] = useState<"REMITO" | "FACTURA">("REMITO");
  const [pendingRemitoId, setPendingRemitoId] = useState<string>("__none__");
  const [pendingReceiptReference, setPendingReceiptReference] = useState("");
  const [detailDialogOpen, setDetailDialogOpen] = useState(false);
  const [detailSale, setDetailSale] = useState<CashMovementRow | null>(null);
  const [closurePreviewOpen, setClosurePreviewOpen] = useState(false);
  const [selectedClosureId, setSelectedClosureId] = useState<string | null>(null);
  const [closeNotes, setCloseNotes] = useState("");
  const [isCloseNotesDirty, setIsCloseNotesDirty] = useState(false);
  const [situationFilter, setSituationFilter] = useState<SituationFilter>("TODAS");
  const [expenseForm, setExpenseForm] = useState(() => blankExpenseForm(businessDate));
  const [saleOpen,setSaleOpen] = useState(false);
  const [openingCash,setOpeningCash] = useState(false);
  const openingCashLock = useRef(false);
  const [returnReviewOpen,setReturnReviewOpen] = useState(false);
  const [returnSearch,setReturnSearch] = useState("");
  const [movementFilters,setMovementFilters] = useState({...EMPTY_MOVEMENT_FILTERS,status:requestedStatus});
  const [historyFilters,setHistoryFilters] = useState(EMPTY_HISTORY_FILTERS);
  const [expenseOpen, setExpenseOpen] = useState(false);
  const expenseScope = useMemo<ExpenseAttemptScope | null>(() => currentCompany?.id && user?.id && !readOnly ? { companyId: currentCompany.id, userId: user.id, contextId: actorUser?.id ?? user.id } : null, [currentCompany?.id, user?.id, actorUser?.id, readOnly]);
  const [expenseAttempt,setExpenseAttempt] = useState<ExpenseAttempt | null>(null);
  const [expenseStorageError,setExpenseStorageError] = useState<string | null>(null);
  const [expenseHydrated,setExpenseHydrated] = useState(false);
  const expenseSubmitLock = useRef(false);
  const expenseAttemptRef = useRef(expenseAttempt); expenseAttemptRef.current = expenseAttempt;
  const refreshCashRef = useRef<(() => Promise<void>) | null>(null);
  const rawTabRef = useRef(tab); rawTabRef.current = tab;
  const syncExpenseAttempt = useCallback(() => {
    if (!expenseScope) { setExpenseAttempt(null); setExpenseStorageError(null); setExpenseHydrated(true); return null; }
    try {
      const pending = readExpenseAttempt(expenseScope);
      setExpenseAttempt(pending); setExpenseStorageError(null);
      if (pending?.form.businessDate === businessDate) setExpenseForm(pending.form);
      return pending;
    } catch (error) {
      setExpenseStorageError(getErrorMessage(error,"No se pudo verificar la solicitud local de gasto."));
      return null;
    } finally { setExpenseHydrated(true); }
  },[expenseScope,businessDate]);
  useEffect(() => {
    const pending = syncExpenseAttempt();
    if (pending?.form.businessDate === businessDate && rawTabRef.current === "expenses") setExpenseOpen(true);
    const onStorage = (event:StorageEvent) => {
      if (!expenseScope || event.key !== cashExpenseAttemptKey(expenseScope) || expenseSubmitLock.current) return;
      const prior = expenseAttemptRef.current;
      syncExpenseAttempt();
      // A second tab may already have verified and cleared the same operation.
      // Never unlock the old populated form as a fresh expense.
      if (prior && event.newValue===null) {
        setExpenseOpen(false); setExpenseForm(blankExpenseForm(businessDate));
        toast({title:"Solicitud actualizada en otra pestaña",description:"Revisá los movimientos de Caja antes de registrar otro gasto."});
        void refreshCashRef.current?.().catch(()=>toast({title:"No se pudo actualizar Caja",description:"Volvé a consultar antes de operar.",variant:"destructive"}));
      }
    };
    window.addEventListener("storage",onStorage);
    return () => window.removeEventListener("storage",onStorage);
  }, [syncExpenseAttempt,expenseScope,businessDate,toast]);
  const [confirmation, setConfirmation] = useState<CashConfirmation | null>(null);
  const [salesPage, setSalesPage] = useState(1);
  const [salesPageSize, setSalesPageSize] = useState<(typeof PAGE_SIZE_OPTIONS)[number]>(10);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyPageSize, setHistoryPageSize] = useState<(typeof PAGE_SIZE_OPTIONS)[number]>(10);
  const autoCloseTriggeredRef = useRef<string | null>(null);

  const {
    customers,
    remitos,
    closure,
    closureLoading,
    closureError,
    salesLoading,
    expenses,
    expensesLoading,
    salesError,
    expensesError,
    remitosError,
    customersError,
    cashDataLoading,
    cashDataFetching,
    historyError,
    historyLoading,
    previewError,
    previewLoading,
    retryClosurePreview,
    retryCashData,
    linkedDocument,
    linkedDocumentLines,
    linkedDocumentEvents,
    linkedDetailLoading, linkedDetailError, retryLinkedDetail,
    closuresHistory,
    selectedClosureMovementsForPreview,
    summary,
    cashMovements,
    daySummary,
    pendingSales,
    effectiveClosure,
    hasClosedClosureForDay,
    availableRemitos,
    availableFacturableRemitos,
    availableReturnRemitos,
    unclosedSalesAfterClosure,
    filteredSales,
    selectedClosurePreview,
    usedReceiptReferences,
    refreshCash,
  } = useCashData({
    businessDate,
    readOnly: readOnly || tab === "history",
    enableDocumentSelection: tab === "day",
    enableHistory: tab === "history",
    detailDocumentId: detailSale?.status === "ANULADA" ? null : detailSale?.document_id ?? null,
    detailReceiptReference: detailSale?.status === "ANULADA" ? null : detailSale?.receipt_reference ?? null,
    selectedClosureId,
    situationFilter,
    currentCompanyId: currentCompany?.id ?? null,
  });
  refreshCashRef.current = refreshCash;
  const remitosById = useMemo(() => new Map(remitos.map((remito) => [remito.id, remito])), [remitos]);
  const billingSettingsQuery = useBillingSettings(currentCompany?.id ?? null);
  const { billedSourceIds } = useActiveBillingSourceIds(currentCompany?.id ?? null);
  const { createBillingDraftMutation } = useBillingActions({
    companyId: currentCompany?.id ?? null,
    businessDate,
  });
  const selectedReceiptRemito = useMemo(
    () => remitosById.get(selectedRemitoId) ?? null,
    [remitosById, selectedRemitoId],
  );
  const derivedAmount = selectedReceiptRemito ? Number(selectedReceiptRemito.total).toFixed(2) : "";
  const derivedDisplayAmount = Number(derivedAmount || 0);

  useEffect(() => {
    if (!closure || isCloseNotesDirty) return;
    setCloseNotes(closure.notes ?? "");
  }, [closure, isCloseNotesDirty]);

  useEffect(() => {
    setIsCloseNotesDirty(false);
  }, [businessDate]);

  useEffect(() => {
    setSelectedRemitoId("__none__");
    setReceiptReference("");
  }, [receiptKind]);

  useEffect(() => {
    if (pendingReceiptKind === "REMITO") {
      setPendingRemitoId("__none__");
    }
  }, [pendingReceiptKind]);

  useEffect(() => {
    setHistoryPage(1);
  }, [closuresHistory.length, historyPageSize, historyFilters]);

  useEffect(() => {
    setExpenseForm((current) => ({ ...current, businessDate }));
  }, [businessDate]);

  useEffect(() => {
    setSalesPage(1);
  }, [businessDate, situationFilter, filteredSales.length, salesPageSize, movementFilters]);

  const resetSaleForm = () => {
    setPaymentMethod("EFECTIVO_REMITO");
    setReceiptKind("REMITO");
    setSelectedRemitoId("__none__");
    setReceiptSearch("");
    setReceiptReference("");
    setNotes("");
  };

  const resetExpenseForm = () => { setExpenseForm(blankExpenseForm(businessDate)); };

  const resetPendingReceiptForm = () => {
    setReceiptDialogOpen(false);
    setSelectedSale(null);
    setPendingReceiptKind("REMITO");
    setPendingRemitoId("__none__");
    setPendingReceiptReference("");
  };

  const {
    createSaleMutation,
    createExpenseMutation,
    attachReceiptMutation,
    cancelSaleMutation,
    cancelExpenseMutation,
    closeClosureMutation,
  } = useCashMutations({
    currentCompanyId: currentCompany?.id ?? null,
    businessDate,
    customers,
    remitos,
    usedReceiptReferences,
    closure,
    closureError,
    closeNotes,
    refreshCash,
    toast,
    onCreateSaleSuccess: () => { resetSaleForm(); setSaleOpen(false); },
    expenseScope,
    onCreateExpenseSuccess: () => { setExpenseAttempt(null); resetExpenseForm(); setExpenseOpen(false); },
    onAttachReceiptSuccess: resetPendingReceiptForm,
  });

  const saleGuard = useDialogDiscardGuard({open:saleOpen,snapshot:JSON.stringify([paymentMethod,receiptKind,selectedRemitoId,receiptReference,notes]),busy:createSaleMutation.isPending,onClose:()=>{resetSaleForm();setSaleOpen(false);}});
  useEffect(() => {
    if (!currentCompany || !canCloseCashAction || tab === "history") return;
    if (!closure || closure.status !== "ABIERTO" || closureError || cashDataLoading || cashDataFetching || closeClosureMutation.isPending || createExpenseMutation.isPending) return;
    const { hour: currentHour, minute: currentMinute } = currentTimeInBuenosAires();
    const result = shouldAutoCloseCashClosure({
      enabled: companySettings.auto_close_cash_enabled,
      configuredTime: companySettings.auto_close_cash_time,
      businessDate,
      todayBusinessDate: todayBusinessDateInputValue(),
      currentHour,
      currentMinute,
      closureId: closure.id,
      triggeredKey: autoCloseTriggeredRef.current,
    });

    if (!result.shouldClose) return;
    autoCloseTriggeredRef.current = result.nextTriggeredKey;
    closeClosureMutation.mutate({
      countedCashTotal: Number(closure.expected_cash_to_render ?? 0),
      countedPointTotal: Number(closure.expected_point_sales_total ?? 0),
      countedTransferTotal: Number(closure.expected_transfer_sales_total ?? 0),
      notes: "Cierre automatico por hora maxima configurada",
    });
  }, [businessDate, closure, closeClosureMutation, companySettings.auto_close_cash_enabled, companySettings.auto_close_cash_time, currentCompany, closureError, cashDataLoading, cashDataFetching, canCloseCashAction, tab, createExpenseMutation.isPending]);

  const formatCashOptionCustomer = (remito: (typeof availableRemitos)[number]) => {
    const recipient = resolveDocumentRecipient(remito);
    return recipient.secondaryName ? `${recipient.primaryName} - ${recipient.secondaryName}` : recipient.primaryName;
  };
  const remitoOptionLabels = useMemo(
    () =>
      new Map(
        [...availableRemitos, ...availableFacturableRemitos].map((remito) => [
          remito.id,
          formatRemitoOptionLabel(remito),
        ]),
      ),
    [availableFacturableRemitos, availableRemitos],
  );
  const selectedReceiptOption = selectedReceiptRemito
    ? {
        receiptLabel:
          receiptKind === "FACTURA" && selectedReceiptRemito.external_invoice_number
            ? selectedReceiptRemito.external_invoice_number
            : `${String(selectedReceiptRemito.point_of_sale).padStart(4, "0")}-${String(selectedReceiptRemito.document_number ?? 0).padStart(8, "0")}`,
        customerLabel: formatCashOptionCustomer(selectedReceiptRemito),
        amount: Number(selectedReceiptRemito.total).toLocaleString("es-AR", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }),
      }
    : null;
  const receiptOptions = receiptKind === "REMITO" ? availableRemitos : availableFacturableRemitos;
  const filteredReceiptOptions = useMemo(() => {
    const query = normalizeReceiptSearch(receiptSearch);
    if (!query) return receiptOptions;
    return receiptOptions.filter((remito) => {
      const label = remitoOptionLabels.get(remito.id) ?? formatRemitoOptionLabel(remito);
      return buildReceiptSearchText(remito).includes(query) || normalizeReceiptSearch(label).includes(query);
    });
  }, [receiptOptions, remitoOptionLabels, receiptSearch]);

  useEffect(() => {
    if (selectedRemitoId === "__none__") return;
    if (!filteredReceiptOptions.some((remito) => remito.id === selectedRemitoId)) {
      setSelectedRemitoId("__none__");
    }
  }, [filteredReceiptOptions, selectedRemitoId]);
  const visibleHistory = filterCashHistory(closuresHistory,historyFilters);
  const visibleMovements = filterCashMovements(filteredSales,movementFilters);
  const fullDayMovements = cashMovements ?? filteredSales;
  const visibleMovementSummary = summarizeVisibleMovements(visibleMovements);
  const historyPagination = usePaginationSlice({
    items: visibleHistory,
    page: historyPage,
    pageSize: historyPageSize,
  });
  const salesPagination = usePaginationSlice({
    items: visibleMovements,
    page: salesPage,
    pageSize: salesPageSize,
  });

  const canCreateSale = canCash("cash.create");
  const canViewCashDocuments = roles.includes("superadmin") || roles.includes("admin") || Boolean(companyPermissionCodes?.includes("documents.view"));
  const canReviewReturns = canCash("cash.view") && canCreateSale && canViewCashDocuments;
  const visibleReturnRemitos = availableReturnRemitos.filter(remito => !returnSearch.trim() || buildReceiptSearchText(remito).includes(normalizeReceiptSearch(returnSearch)) || normalizeReceiptSearch(formatRemitoOptionLabel(remito)).includes(normalizeReceiptSearch(returnSearch)));
  const canCreateExpense = (canCash("cash.create") || canCash("cash.edit"));
  const canCreateBillingDraft = !readOnly && canCreateBilling(roles, { companyRoleCodes, companyPermissionCodes });
  const canCancelSale = (sale: CashMovementRow) =>
    sale.movement_kind === "SALE" && sale.status !== "ANULADA" && canCash("cash.cancel") && !sale.closure_id;
  const canCancelExpense = (expense: CashExpenseRow) => canCash("cash.cancel") && !expense.cancelled_at && !expense.closure_id;
  const canAttachReceipt = (sale: CashMovementRow) =>
    sale.movement_kind === "SALE" && canCash("cash.edit") && sale.status === "PENDIENTE_COMPROBANTE";

  const openReceiptDialog = (sale: CashMovementRow) => {
    if (!canCash("cash.edit")) return;
    if (sale.movement_kind !== "SALE") return;
    setSelectedSale(sale);
    setPendingReceiptKind("REMITO");
    setPendingRemitoId("__none__");
    setPendingReceiptReference("");
    setReceiptDialogOpen(true);
  };

  const openClosurePreview = (closureId: string) => {
    setSelectedClosureId(closureId);
    setClosurePreviewOpen(true);
  };

  const openSaleDetail = (sale: CashMovementRow) => {
    setDetailSale(sale);
    setDetailDialogOpen(true);
  };

  const getInvoiceAReadiness = (sale: CashMovementRow) => {
    const remito = sale.document_id ? remitosById.get(sale.document_id) : null;
    const customer = remito?.customers ?? null;
    const fiscalProfile = remito?.customers?.customer_fiscal_profiles?.[0] ?? null;
    return canUseCustomerForInvoiceA(customer, fiscalProfile);
  };

  const createBillingDraft = (sale: CashMovementRow, invoiceType: BillingInvoiceType = "FACTURA_B") => {
    if (invoiceType === "FACTURA_A") {
      const readiness = getInvoiceAReadiness(sale);
      if (!readiness.allowed) {
        toast({
          title: "Factura A bloqueada",
          description: readiness.reasons.join(" "),
          variant: "destructive",
        });
        return;
      }
    }

    if (!currentCompany) return;
    setConfirmation({
      companyId: currentCompany.id, date: businessDate, id: sale.id, kind: "billing",
      invoiceType,
      title: `Preparar borrador de ${invoiceType === "FACTURA_A" ? "Factura A" : "Factura B"}`,
      label: "Crear borrador fiscal",
      description: "Se creará un borrador interno. No se autoriza, no se emite CAE y no se modifica caja, stock ni cuenta corriente.",
    });
  };

  const submitBillingDraft = (saleId: string, invoiceType: BillingInvoiceType) => {
    createBillingDraftMutation.mutate(
      { cashSaleId: saleId, invoiceType },
      {
        onSuccess: () => {
          toast({
            title: "Borrador fiscal creado",
            description: invoiceType === "FACTURA_A"
              ? "Se creo una Factura A en preparacion. No tiene CAE ni numero fiscal."
              : "Se creo una Factura B interna en estado borrador. No tiene CAE.",
          });
          window.location.assign("/billing");
        },
        onError: (error) => {
          toast({
            title: "No se pudo crear el borrador fiscal",
            description: getErrorMessage(error),
            variant: "destructive",
          });
        },
      },
    );
  };

  const cashError = closureError || salesError || expensesError || remitosError || customersError;
  const canOpenCash = canCash("cash.view") && (canCash("cash.create") || canCash("cash.edit"))
    && !!currentCompany && !effectiveClosure && tab!=="history" && !cashError && !cashDataLoading && !cashDataFetching;
  const requestOpenCash = async () => {
    if (!canOpenCash || !currentCompany || openingCashLock.current) return;
    openingCashLock.current = true; setOpeningCash(true);
    try {
      const row = await openCashClosureForDate(currentCompany.id,businessDate);
      await refreshCash();
      toast({title:row.status==="CERRADO"?"La caja ya estaba cerrada":"Caja abierta",description:formatBusinessDate(businessDate)});
    } catch(error) {
      // A lost response can still be committed. Reconsult without any additional write.
      await retryCashData().catch(()=>undefined);
      toast({title:"No se pudo confirmar la apertura", description:getErrorMessage(error,"Revisá el estado de Caja antes de reintentar."),variant:"destructive"});
    } finally { openingCashLock.current=false;setOpeningCash(false); }
  };
  const operationUnavailable = readOnly || tab === "history" || openingCash || !effectiveClosure || Boolean(cashError || cashDataLoading || cashDataFetching);
  const canVerifyExpense = Boolean(expenseScope && canCash("cash.view"));
  const canSubmitExpense = Boolean(canVerifyExpense && expenseHydrated && canCreateExpense && !operationUnavailable && !hasClosedClosureForDay);
  const handleExpenseSubmit = async (mode: ExpenseAttemptMode) => {
    if (!expenseScope || !expenseHydrated || expenseStorageError || expenseSubmitLock.current || !canVerifyExpense) return;
    if (mode !== "verify" && !canSubmitExpense) return;
    expenseSubmitLock.current = true;
    try {
      let attempt: ExpenseAttempt | null;
      try { attempt = readExpenseAttempt(expenseScope); }
      catch (error) { setExpenseStorageError(getErrorMessage(error,"No se pudo comprobar la solicitud local.")); return; }
      if (mode === "new" && attempt) {
        setExpenseAttempt(attempt);
        if (attempt.form.businessDate === businessDate) setExpenseForm(attempt.form);
        toast({title:"Hay otro gasto pendiente",description:"Verificá esa solicitud antes de registrar otro.",variant:"destructive"});
        return;
      }
      if (mode === "new") {
        try { attempt = makeExpenseAttempt(expenseScope, { ...expenseForm, businessDate }); }
        catch (error) { toast({ title:"Revisá los datos del gasto",description:getErrorMessage(error,"Datos inválidos"),variant:"destructive" }); return; }
      }
      if (!attempt || attempt.form.businessDate !== businessDate) return;
      setExpenseAttempt(attempt);
      try { await createExpenseMutation.mutateAsync({attempt,mode}); }
      catch { /* The mutation reports its specific error; the marker remains if uncertain. */ }
      syncExpenseAttempt();
    } finally { expenseSubmitLock.current = false; }
  };
  const openExpense = () => {
    if (!expenseScope || !expenseHydrated || expenseStorageError || expenseSubmitLock.current) return;
    let pending:ExpenseAttempt|null;
    try { pending = readExpenseAttempt(expenseScope); setExpenseAttempt(pending); }
    catch(error) { setExpenseStorageError(getErrorMessage(error,"No se pudo comprobar la solicitud local.")); return; }
    if (pending) {
      if (pending.form.businessDate !== businessDate) {
        navigate("/cash?date="+encodeURIComponent(pending.form.businessDate)+"&tab=expenses");
      } else { setExpenseForm(pending.form); setTab("expenses"); setExpenseOpen(true); }
      return;
    }
    if (canSubmitExpense) { resetExpenseForm(); setExpenseOpen(true); }
  };

  const requestCancelSale = (saleId: string) => {
    const sale = filteredSales.find((row) => row.id === saleId) ?? (detailSale?.id === saleId ? detailSale : null);
    if (!currentCompany || !sale || !canCancelSale(sale) || operationUnavailable) return;
    setConfirmation({
      kind: "sale", id: saleId, companyId: currentCompany.id, date: businessDate,
      title: "¿Anular venta?",
      label: "Anular venta",
      description: `Se anulará el movimiento de ${formatMoney(sale.display_amount)} de la caja de ${formatBusinessDate(businessDate)}. El historial conservará la anulación.`,
    });
  };

  const requestCancelExpense = (expenseId: string) => {
    const expense = expenses.find((row) => row.id === expenseId);
    if (!currentCompany || !expense || !canCancelExpense(expense) || operationUnavailable) return;
    setConfirmation({
      kind: "expense", id: expenseId, companyId: currentCompany.id, date: businessDate,
      title: "¿Anular gasto?",
      label: "Anular gasto",
      description: `Se anulará «${expense.description}» por ${formatMoney(expense.amount_total)} de la caja de ${formatBusinessDate(businessDate)}. El historial conservará la anulación.`,
    });
  };

  const requestCloseClosure = (counts: CashClosureCounts) => {
    if (!currentCompany || !effectiveClosure || effectiveClosure.status !== "ABIERTO" || operationUnavailable || !canCloseCashAction) return;
    setConfirmation({
      kind: "closure", id: effectiveClosure.id, companyId: currentCompany.id, date: businessDate,
      title: `¿Cerrar caja del ${formatBusinessDate(businessDate)}?`,
      label: "Cerrar caja",
      counts,
      expectedCash: Number(effectiveClosure.expected_cash_to_render),
      expectedSales: Number(effectiveClosure.expected_sales_total),
      description: `${currentCompany.name ?? companySettings.app_name} · Efectivo esperado: ${formatMoney(effectiveClosure.expected_cash_to_render)}. Ventas: ${formatMoney(effectiveClosure.expected_sales_total)}. ${counts.countedCashTotal == null ? "Sin conteo físico registrado." : `Efectivo contado: ${formatMoney(counts.countedCashTotal)}.`} Los movimientos posteriores no se incorporarán a este cierre.`,
    });
  };

  const submitConfirmation = () => {
    const confirmed = confirmation;
    setConfirmation(null);
    if (!confirmed || confirmed.companyId !== currentCompany?.id || confirmed.date !== businessDate || operationUnavailable) return;
    if (confirmed.kind === "sale" && canCash("cash.cancel") && !cancelSaleMutation.isPending) cancelSaleMutation.mutate(confirmed.id);
    else if (confirmed.kind === "expense" && canCash("cash.cancel") && !cancelExpenseMutation.isPending) cancelExpenseMutation.mutate(confirmed.id);
    else if (confirmed.kind === "closure" && canCloseCashAction && !closeClosureMutation.isPending && effectiveClosure?.id === confirmed.id && effectiveClosure.status === "ABIERTO") {
      if (confirmed.expectedCash !== Number(effectiveClosure.expected_cash_to_render) || confirmed.expectedSales !== Number(effectiveClosure.expected_sales_total)) {
        toast({ title: "Los totales cambiaron", description: "Revisá los importes actualizados y confirmá nuevamente.", variant: "destructive" });
        return;
      }
      closeClosureMutation.mutate(confirmed.counts ?? {});
    }
    else if (confirmed.kind === "billing" && canCreateBillingDraft && !createBillingDraftMutation.isPending && confirmed.invoiceType) submitBillingDraft(confirmed.id, confirmed.invoiceType);
  };

  const printClosurePreview = () => {
    if (!selectedClosurePreview || previewError || previewLoading) return;

    const win = openPrintWindow(
        buildCashClosurePrintHtml({
          closure: selectedClosurePreview,
          movements: selectedClosureMovementsForPreview,
          appName: companySettings.app_name,
          documentFooter: companySettings.document_footer,
        }),
      "width=1100,height=800",
    );
    if (!win) return;
    win.print();
  };

  return (
    <AppLayout>
      <PageContainer archetype="analytical" className="page-shell domain-cash">
        {!currentCompany ? (
          <CompanyAccessNotice description="Necesitas una empresa activa para registrar ventas, asociar comprobantes y cerrar caja." />
        ) : null}

        <PageHeader
          eyebrow="Caja y cierre diario"
          title="Caja"
          variant="analytical"
          meta={(
            <>
              {readOnly && <StatusBadge tone="info">Solo consulta</StatusBadge>}
              <StatusBadge tone={cashError || cashDataLoading || !effectiveClosure ? "muted" : effectiveClosure.status === "CERRADO" ? "success" : "warning"}>
                {cashError ? "Sin verificar" : cashDataLoading ? "Consultando" : !effectiveClosure ? "Sin cierre registrado" : effectiveClosure.status === "CERRADO" ? "Caja cerrada" : "Caja abierta"}
              </StatusBadge>
              <div className="flex min-w-0 items-center gap-2 rounded-lg border border-border/70 bg-background px-2 py-1">
                <Label htmlFor="business-date" className="whitespace-nowrap text-xs text-muted-foreground">
                  Fecha operativa
                </Label>
                <Input
                  id="business-date"
                  type="date"
                  value={businessDate}
                  onChange={(event) => { const date = validatedCashBusinessDate(event.target.value); if (date) onDateChange(date); }}
                  disabled={openingCash || createExpenseMutation.isPending || createSaleMutation.isPending || closeClosureMutation.isPending}
                  className="h-8 min-w-0 w-[145px] border-0 bg-transparent px-1 shadow-none focus-visible:ring-0"
                />
              </div>
            </>
          )}
          tabs={[
            { value: "day", label: "Movimientos" },
            { value: "expenses", label: "Gastos" },
            ...(!readOnly ? [{ value: "closure", label: "Cierre" }] : []),
            { value: "history", label: "Historial" },
          ]}
          activeTab={tab}
          onTabChange={setTab}
          actions={(<>
            {canOpenCash && <Button data-ux-control="cash.open" disabled={openingCash} onClick={()=>void requestOpenCash()}>{openingCash?"Abriendo…":"Abrir caja"}</Button>}
            {tab !== "history" && currentCompany && <CashDailyExport key={currentCompany.id} companyId={currentCompany.id} date={businessDate} compact />}
            {tab==="day" && canReviewReturns && <Button variant="outline" disabled={operationUnavailable} onClick={()=>{setReturnSearch("");setReturnReviewOpen(true);}}>Revisar devoluciones</Button>}
            {tab==="day" && !readOnly && canCreateSale && <Button data-ux-control="cash.new-sale" disabled={operationUnavailable} onClick={()=>{resetSaleForm();setSaleOpen(true);}}><Plus className="mr-2 h-4 w-4"/> Nueva venta</Button>}
            {tab==="expenses" && !readOnly && canCreateExpense && <Button data-ux-control="cash.new-expense" disabled={!canSubmitExpense || Boolean(expenseAttempt || expenseStorageError)} onClick={openExpense}><Plus className="mr-2 h-4 w-4"/> Registrar gasto</Button>}
          </>)}
        />

        {!readOnly && tab!=="history" && !effectiveClosure && !cashError && !cashDataLoading && !cashDataFetching && <p className="rounded-md border bg-muted/20 p-3 text-sm text-muted-foreground">{canOpenCash?"Todavía no se abrió la caja de esta fecha. Abrila para registrar operaciones; consultar no modifica registros.":"Todavía no hay una apertura para esta fecha."}</p>}
        {readOnly && <p className="rounded-md border border-info/20 bg-info/5 p-3 text-sm text-muted-foreground">Solo consulta del día enlazado. No crea ni modifica cierres.</p>}
        {!readOnly && expenseStorageError && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm">{expenseStorageError} <Button variant="ghost" size="sm" onClick={()=>syncExpenseAttempt()}>Volver a comprobar</Button></p>}
        {!readOnly && expenseAttempt && !expenseStorageError && <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/30 bg-warning/5 p-3 text-sm"><div><p className="font-semibold">Gasto pendiente de confirmación</p><p>Fecha: {formatBusinessDate(expenseAttempt.form.businessDate)}. No lo registres nuevamente como un gasto nuevo.</p></div><div className="flex flex-wrap gap-2">{expenseAttempt.form.businessDate!==businessDate||tab!=="expenses"||(!expenseOpen&&!cashError&&!cashDataLoading) ? <Button variant="outline" size="sm" disabled={createExpenseMutation.isPending} onClick={openExpense}>Revisar solicitud</Button>:null}{expenseAttempt.form.businessDate===businessDate&&(cashError||cashDataLoading)&&canVerifyExpense?<Button variant="outline" size="sm" disabled={createExpenseMutation.isPending} onClick={()=>void handleExpenseSubmit("verify")}>Comprobar solicitud</Button>:null}</div></div>}
        {tab!=="history" && cashDataFetching && !cashDataLoading && !cashError ? <p role="status" className="text-sm text-muted-foreground">Actualizando Caja…</p> : null}

        {tab!=="history" && !cashError && !cashDataLoading && hasClosedClosureForDay && unclosedSalesAfterClosure.length > 0 ? (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            Hay {unclosedSalesAfterClosure.length} movimiento
            {unclosedSalesAfterClosure.length === 1 ? "" : "s"} posterior
            {unclosedSalesAfterClosure.length === 1 ? "" : "es"} al cierre. No forman parte de la
            caja ya cerrada. {daySummary && <>Ventas netas actuales del día: <strong>{formatMoney(daySummary.total)}</strong>. Al corte: <strong>{formatMoney(summary.total)}</strong>.</>}
          </div>
        ) : null}

        {tab === "history" ? (
          <section className="space-y-4">
            <p className="rounded-md border bg-muted/30 p-3 text-sm text-muted-foreground">Consultar cierres guardados no crea cierres nuevos ni modifica los importes al corte.</p>
            {historyError ? <DataState variant="error" title="No se pudo cargar el historial" actionLabel="Reintentar" onAction={() => void retryCashData()} /> : historyLoading ? <DataState variant="loading" title="Cargando historial" /> : <CashHistoryTab
              closuresHistory={historyPagination.pagedItems}
              totalItems={visibleHistory.length}
              dayCount={closuresHistory.length}
              filters={historyFilters}
              onFiltersChange={setHistoryFilters}
              onConsultDay={(date)=>{navigate(`/cash?date=${encodeURIComponent(date)}&view=1`);}}
              onOpenSummary={openClosurePreview}
              page={historyPagination.page}
              totalPages={historyPagination.totalPages}
              onPageChange={setHistoryPage}
              pageSize={historyPageSize}
              pageSizeOptions={PAGE_SIZE_OPTIONS}
              onPageSizeChange={(value) => setHistoryPageSize(value as (typeof PAGE_SIZE_OPTIONS)[number])}
            />}
          </section>
        ) : !currentCompany ? null : cashError ? (
          <DataState variant="error" title="No se pudo verificar Caja" description={getErrorMessage(cashError, "Volvé a cargar los datos antes de operar.")} actionLabel="Reintentar" onAction={() => void retryCashData()} />
        ) : cashDataLoading ? (
          <DataState variant="loading" title="Cargando Caja" />
        ) : (
          <div className="space-y-6">
            {tab === "day" && <CashOverviewPanel
              summary={summary}
              movementCount={fullDayMovements.length}
              pendingCount={pendingSales.length}
              closureCut={hasClosedClosureForDay ? formatDateTime(effectiveClosure?.closed_at ?? null) : undefined}
              returnTotal={fullDayMovements.filter(row=>row.movement_kind==="ADJUSTMENT" && row.status!=="ANULADA" && (!hasClosedClosureForDay || row.closure_id===effectiveClosure?.id)).reduce((sum,row)=>sum+Number(row.display_amount),0)}
              onReviewPending={()=>{setMovementFilters({...EMPTY_MOVEMENT_FILTERS,status:"PENDIENTE_COMPROBANTE"});setSituationFilter("TODAS");setSalesPage(1);}}
            />}
            {tab === "day" ? (
              <div className="min-w-0">
                <div className="order-2 min-w-0">
                  <CashSalesTab
                    readOnly={readOnly}
                    filteredSales={salesPagination.pagedItems}
                    dayCount={fullDayMovements.length}
                    filteredNet={visibleMovementSummary.net}
                    filters={movementFilters}
                    onFiltersChange={setMovementFilters}
                    salesLoading={salesLoading}
                    situationFilter={situationFilter}
                    onSituationFilterChange={setSituationFilter}
                    effectiveClosure={effectiveClosure}
                    onOpenDetail={openSaleDetail}
                    onCancelSale={requestCancelSale}
                    canCancelSale={canCancelSale}
                    cancelPending={cancelSaleMutation.isPending}
                    billingEnabled={billingSettingsQuery.billingEnabled}
                    billedSourceIds={billedSourceIds}
                    canCreateBillingDraft={canCreateBillingDraft}
                    onCreateBillingDraft={(sale) => createBillingDraft(sale, "FACTURA_B")}
                    onCreateInvoiceADraft={(sale) => createBillingDraft(sale, "FACTURA_A")}
                    getInvoiceAReadiness={getInvoiceAReadiness}
                    createBillingDraftPending={createBillingDraftMutation.isPending}
                    page={salesPagination.page}
                    totalPages={salesPagination.totalPages}
                    totalItems={visibleMovements.length}
                    onPageChange={setSalesPage}
                    pageSize={salesPageSize}
                    pageSizeOptions={PAGE_SIZE_OPTIONS}
                    onPageSizeChange={(value) => setSalesPageSize(value as (typeof PAGE_SIZE_OPTIONS)[number])}
                  />
                </div>


              </div>
            ) : null}

            {tab === "expenses" ? (
              <CashExpensesTab
                readOnly={readOnly}
                showCreateButton={false}
                expectedCash={summary.efectivoNetoEsperado}
                cashBeforeExpenses={summary.efectivoAntesGastos}
                closureCut={hasClosedClosureForDay ? formatDateTime(effectiveClosure?.closed_at ?? null) : undefined}
                expenses={expenses}
                expensesLoading={expensesLoading}
                form={expenseForm}
                onFormChange={form=>{ if (!expenseAttempt && !expenseSubmitLock.current) setExpenseForm(form); }}
                open={expenseOpen}
                onOpenChange={setExpenseOpen}
                onDiscard={resetExpenseForm}
                onSubmit={() => void handleExpenseSubmit("new")}
                pendingAttempt={expenseAttempt?.form.businessDate===businessDate}
                canVerifyAttempt={canVerifyExpense}
                onVerifyAttempt={()=>void handleExpenseSubmit("verify")}
                onRetryAttempt={()=>void handleExpenseSubmit("retry")}
                onCancelExpense={requestCancelExpense}
                canCreateExpense={canSubmitExpense && !expenseStorageError && (!expenseAttempt || expenseAttempt.form.businessDate===businessDate)}
                canCancelExpense={canCancelExpense}
                createPending={createExpenseMutation.isPending}
                cancelPending={cancelExpenseMutation.isPending}
                hasClosedClosureForDay={hasClosedClosureForDay}
              />
            ) : null}

            {tab === "closure" && !readOnly ? (
              <CashClosureTab
                key={businessDate}
                effectiveClosure={effectiveClosure}
                closureLoading={closureLoading}
                closureError={closureError}
                closeNotes={closeNotes}
                onCloseNotesChange={(value) => {
                  setIsCloseNotesDirty(true);
                  setCloseNotes(value);
                }}
                onRecalculate={() => void refreshCash().catch(() => toast({ title: "No se pudo recalcular Caja", description: "Reintentá antes de cerrar la jornada.", variant: "destructive" }))}
                onCloseClosure={requestCloseClosure}
                onOpenSummary={openClosurePreview}
                pendingCount={pendingSales.length}
                onReviewPending={()=>{setTab("day");setMovementFilters({...EMPTY_MOVEMENT_FILTERS,status:"PENDIENTE_COMPROBANTE"});setSituationFilter("TODAS");}}
                closePending={closeClosureMutation.isPending}
                canCloseCash={canCloseCashAction && !operationUnavailable}
              />
            ) : null}

          </div>
        )}
        <nav className="flex flex-wrap items-center gap-3 border-t pt-3 text-xs text-muted-foreground" aria-label="Finanzas relacionadas"><span>Caja: operación diaria</span><Link className="font-medium text-info" to="/cash-totals">Totales: analizar períodos →</Link>{canViewSettlements(roles,{companyRoleCodes,companyPermissionCodes})&&<Link className="font-medium text-info" to="/settlements">Rendiciones: registro administrativo →</Link>}</nav>
      </PageContainer>

      {canReviewReturns && <EntityDialog open={returnReviewOpen} onOpenChange={setReturnReviewOpen} title="Revisar remitos de devolución" description={`Devoluciones emitidas el ${formatBusinessDate(businessDate)} sin ajuste activo registrado. Su elegibilidad se comprueba en Documentos.`} mobileFullScreen focusHeading contentClassName="sm:max-w-2xl" footer={<Button variant="outline" onClick={()=>setReturnReviewOpen(false)}>Cerrar</Button>}>
        <div className="space-y-3">
          <p className="rounded-lg border border-info/25 bg-info/5 p-3 text-sm">Abrí la devolución para revisar el origen y, sólo si ya se realizó un reintegro real, confirmar el ajuste comercial de Caja. No registra salida de efectivo físico ni atribuye un medio de pago.</p>
          <Input aria-label="Buscar devoluciones" placeholder="Buscar por remito, cliente o importe" value={returnSearch} onChange={event=>setReturnSearch(event.target.value)} />
          {remitosError ? <DataState variant="error" title="No se pudieron verificar las devoluciones" actionLabel="Reintentar" onAction={()=>void retryCashData()} /> : cashDataFetching ? <DataState variant="loading" title="Consultando devoluciones" /> : visibleReturnRemitos.length === 0 ? <DataState variant="empty" title="Sin devoluciones para revisar" description="También podés consultar el historial completo en Documentos." /> : <div className="divide-y rounded-md border">
            {visibleReturnRemitos.map(remito=><div key={remito.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <div className="min-w-0"><p className="font-medium">{formatRemitoOptionLabel(remito)}</p>{remito.source_document_number_snapshot && <p className="text-xs text-muted-foreground">Origen {remito.source_document_number_snapshot}</p>}<p className="text-xs text-muted-foreground">Valor documental: {formatMoney(remito.total)}</p></div>
              <Button asChild variant="outline" size="sm"><Link to={`/documents?document_id=${encodeURIComponent(remito.id)}`}>Ver devolución</Link></Button>
            </div>)}
          </div>}
        </div>
      </EntityDialog>}
      {!readOnly && <EntityDialog open={saleOpen} onOpenChange={next=>{if(!next)saleGuard.requestClose();}} title="Registrar venta" description={`Caja · ${formatBusinessDate(businessDate)}. El importe proviene del comprobante.`} mobileFullScreen focusHeading busy={createSaleMutation.isPending} contentClassName="sm:max-w-2xl" footer={<><Button type="button" variant="outline" onClick={saleGuard.requestClose} disabled={createSaleMutation.isPending}>Cancelar</Button><Button data-ux-control="cash.sale" type="submit" form="cash-sale-form" disabled={!selectedReceiptRemito || createSaleMutation.isPending || !canCreateSale || operationUnavailable}>{createSaleMutation.isPending?"Guardando…":"Registrar venta"}</Button></>}>
                    <form
                      id="cash-sale-form"
                      className="space-y-4"
                      onSubmit={(event) => {
                        event.preventDefault();
                        if (!canCreateSale || operationUnavailable || createSaleMutation.isPending) return;
                        createSaleMutation.mutate({
                          amount: derivedAmount,
                          paymentMethod,
                          receiptKind,
                          customerId: selectedReceiptRemito?.customer_id ?? "__none__",
                          selectedRemitoId,
                          receiptReference,
                          notes,
                        } satisfies CashSaleFormState);
                      }}
                    >
                      <div className="space-y-2">
                        <Label htmlFor="cash-sale-kind">Comprobante</Label>
                        <Select
                          value={receiptKind}
                          onValueChange={(value) => {
                            if (value !== "REMITO" && value !== "FACTURA") return;
                            setReceiptKind(value);
                            setReceiptSearch("");
                            setSelectedRemitoId("__none__");
                          }}
                        >
                          <SelectTrigger id="cash-sale-kind">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="REMITO">Remito</SelectItem>
                            <SelectItem value="FACTURA">Factura</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-2">
                        <Label>
                          {receiptKind === "REMITO" ? "Remito" : "Factura"}
                        </Label>
                        <Select value={selectedRemitoId} onValueChange={setSelectedRemitoId}>
                          <SelectTrigger aria-label="Seleccionar comprobante" className="justify-start h-auto min-h-11">
                            {selectedReceiptOption ? (
                              <div className="grid w-full grid-cols-1 sm:grid-cols-[132px_minmax(0,1fr)_max-content] items-center gap-2 text-left">
                                <span className="min-w-0 whitespace-nowrap font-medium text-left tabular-nums">
                                  {selectedReceiptOption.receiptLabel}
                                </span>
                                <span className="min-w-0 break-words text-left text-xs text-muted-foreground">
                                  {selectedReceiptOption.customerLabel}
                                </span>
                                <span className="whitespace-nowrap text-right text-xs text-muted-foreground tabular-nums">
                                  ${selectedReceiptOption.amount}
                                </span>
                              </div>
                            ) : (
                              <SelectValue
                                placeholder={
                                  receiptKind === "REMITO" ? "Seleccionar remito" : "Seleccionar factura"
                                }
                              />
                            )}
                          </SelectTrigger>
                          <SelectContent className="max-h-[22rem] overflow-hidden p-0">
                            <div className="border-b border-border/60 p-2">
                              <Input
                                value={receiptSearch}
                                onChange={(event) => setReceiptSearch(event.target.value)}
                                aria-label="Buscar comprobante" placeholder="Buscar por remito, factura, cliente o monto"
                                autoComplete="off"
                              />
                            </div>
                            <SelectItem value="__none__">
                              {receiptKind === "REMITO" ? "Seleccionar remito" : "Seleccionar factura"}
                            </SelectItem>
                            {filteredReceiptOptions.map((remito) => {
                              const remitoNumber = `${String(remito.point_of_sale).padStart(4, "0")}-${String(remito.document_number ?? 0).padStart(8, "0")}`;
                              const receiptLabel =
                                receiptKind === "FACTURA" && remito.external_invoice_number
                                  ? remito.external_invoice_number
                                  : remitoNumber;
                              const amount = Number(remito.total).toLocaleString("es-AR", {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              });
                              const customerLabel = formatCashOptionCustomer(remito);
                              return (
                                <SelectItem key={remito.id} value={remito.id}>
                                  <div className="grid w-full grid-cols-1 sm:grid-cols-[132px_minmax(0,1fr)_max-content] items-center gap-2 py-0.5 leading-tight text-left">
                                    <span className="min-w-0 whitespace-nowrap font-medium text-left tabular-nums">{receiptLabel}</span>
                                    <span className="min-w-0 break-words text-left text-xs text-muted-foreground">
                                      {customerLabel}
                                    </span>
                                    <span className="whitespace-nowrap text-right text-xs text-muted-foreground tabular-nums">
                                      ${amount}
                                    </span>
                                  </div>
                                </SelectItem>
                              );
                            })}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="cash-sale-payment">Medio de pago</Label>
                        <Select
                          value={paymentMethod}
                          onValueChange={(value) => setPaymentMethod(value as PaymentMethod)}
                        >
                          <SelectTrigger id="cash-sale-payment">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="EFECTIVO_REMITO">Efectivo remito</SelectItem>
                            <SelectItem value="EFECTIVO_FACTURABLE">Efectivo facturable</SelectItem>
                            <SelectItem value="POINT">Point</SelectItem>
                            <SelectItem value="TRANSFERENCIA">Transferencia</SelectItem>
                            <SelectItem value="CUENTA_CORRIENTE">Cuenta corriente</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="notes">Observaciones</Label>
                        <Textarea
                          id="notes"
                          placeholder="Cliente, detalle rapido o algo util para revisar la venta despues"
                          value={notes}
                          onChange={(event) => setNotes(event.target.value)}
                          rows={4}
                        />
                      </div>

                      <div className="rounded-2xl border border-border/60 bg-[hsl(var(--panel))]/44 p-4">
                        <div className="text-xs font-semibold uppercase tracking-[0.22em] text-muted-foreground">
                          Total a registrar
                        </div>
                        <AmountDisplay
                          value={derivedDisplayAmount}
                          size="lg"
                          className={`mt-1 text-3xl ${derivedDisplayAmount < 0 ? "text-destructive" : ""}`}
                        />
                      </div>

                      {!["EFECTIVO_REMITO","EFECTIVO_FACTURABLE","EFECTIVO","SERVICIOS_REMITO"].includes(paymentMethod) && <p className="rounded-md border bg-muted/30 p-3 text-sm">No ingresa al efectivo a rendir. El importe se toma del comprobante seleccionado.</p>}
                      {paymentMethod === "SERVICIOS_REMITO" ? (
                        <p className="rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-sm text-warning">
                          Este movimiento impacta en el total del día, pero no entra en el efectivo a rendir del cierre.
                        </p>
                      ) : null}




                    </form>
      </EntityDialog>}
      <ConfirmDeleteDialog open={saleGuard.confirmOpen} onOpenChange={saleGuard.setConfirmOpen} title="¿Descartar venta sin registrar?" description="Se perderán los datos que ingresaste. No se registrará ningún movimiento." confirmLabel="Descartar" cancelLabel="Seguir editando" onConfirm={saleGuard.discard}/>

      <AlertDialog open={confirmation !== null} onOpenChange={(open) => { if (!open) setConfirmation(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-start gap-3">
              {confirmation?.kind !== "billing" && <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-destructive/20 bg-destructive/10 text-destructive"><AlertTriangle className="size-5" /></span>}
              <span className="self-center">{confirmation?.title}</span>
            </AlertDialogTitle>
            <AlertDialogDescription>{confirmation?.kind === "closure" ? "Revisá los importes de la jornada antes de confirmar." : confirmation?.description}</AlertDialogDescription>
          </AlertDialogHeader>
          {confirmation?.kind === "closure" && <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><span>{currentCompany?.name ?? companySettings.app_name}</span><StatusBadge tone="warning">Caja abierta</StatusBadge></div>
            <dl className="divide-y rounded-lg border px-3 text-sm">
              {([
                ["Efectivo esperado", confirmation.expectedCash],
                ["Efectivo contado", confirmation.counts?.countedCashTotal],
                ["Diferencia de efectivo", confirmation.counts?.countedCashTotal != null && confirmation.expectedCash != null ? confirmation.counts.countedCashTotal - confirmation.expectedCash : null],
                ["Ventas − devoluciones", confirmation.expectedSales],
                ["Point conciliado", confirmation.counts?.countedPointTotal],
                ["Transferencias conciliadas", confirmation.counts?.countedTransferTotal],
              ] as const).map(([label, value]) => <div key={String(label)} className="flex flex-wrap justify-between gap-x-3 py-2">
                <dt className="text-muted-foreground">{label}</dt><dd className="font-semibold tabular-nums">{value == null ? "Sin conteo" : formatMoney(value)}</dd>
              </div>)}
            </dl>
            <p className="rounded-md border border-amber-500/30 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-100">Los movimientos posteriores no se incorporarán a este cierre. Si los importes cambian, deberás revisar y confirmar nuevamente.</p>
          </div>}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction className={confirmation?.kind !== "billing" ? "bg-destructive text-destructive-foreground hover:bg-destructive/90" : undefined} onClick={submitConfirmation} disabled={operationUnavailable}>{confirmation?.label}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {receiptDialogOpen ? (
        <Suspense fallback={<CashDialogLoader />}>
          <CashReceiptDialog
            open={receiptDialogOpen}
            onOpenChange={setReceiptDialogOpen}
            selectedSale={selectedSale}
            pendingReceiptKind={pendingReceiptKind}
            pendingRemitoId={pendingRemitoId}
            pendingReceiptReference={pendingReceiptReference}
            availableRemitos={pendingReceiptKind === "FACTURA" ? availableFacturableRemitos : availableRemitos}
            saving={attachReceiptMutation.isPending}
            onPendingReceiptKindChange={setPendingReceiptKind}
            onPendingRemitoIdChange={setPendingRemitoId}
            onSave={(state) => attachReceiptMutation.mutate(state satisfies CashPendingReceiptState)}
            canSave={canCash("cash.edit") && !operationUnavailable}
          />
        </Suspense>
      ) : null}

      {detailDialogOpen ? (
        <Suspense fallback={<CashDialogLoader />}>
          <CashDocumentPreviewDialog
            open={detailDialogOpen}
            onOpenChange={setDetailDialogOpen}
            detailSale={detailSale}
            linkedDocument={linkedDocument}
            linkedDocumentLines={linkedDocumentLines}
            linkedDocumentEvents={linkedDocumentEvents}
            companyBrand={{
              appName: companySettings.app_name,
              logoUrl: companySettings.logo_url,
              documentTagline: companySettings.document_tagline,
            }}
            canAttachReceipt={canAttachReceipt}
            canViewReturnDocument={canViewCashDocuments}
            canCancelSale={canCancelSale}
            onAssignReceipt={openReceiptDialog}
            onCancelSale={requestCancelSale}
            cancelPending={cancelSaleMutation.isPending}
            readOnly={readOnly}
            loading={linkedDetailLoading}
            error={linkedDetailError}
            onRetry={()=>void retryLinkedDetail?.()}
          />
        </Suspense>
      ) : null}

      {closurePreviewOpen ? (
        <Suspense fallback={<CashDialogLoader />}>
          <CashClosurePreviewDialog
            open={closurePreviewOpen}
            onOpenChange={setClosurePreviewOpen}
            selectedClosurePreview={selectedClosurePreview}
            selectedClosureMovements={selectedClosureMovementsForPreview}
            error={previewError}
            loading={previewLoading}
            onPrint={printClosurePreview}
            onRetry={()=>void retryClosurePreview?.()}
            onConsultDay={(date)=>{setClosurePreviewOpen(false);navigate("/cash?date="+encodeURIComponent(date)+"&view=1");}}
          />
        </Suspense>
      ) : null}
    </AppLayout>
  );
}


