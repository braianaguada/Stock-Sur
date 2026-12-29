import { arcaStandardAHomologationEnabled } from "@/lib/features";
import { canUseDirectHomoProfileForA } from "@/features/customers/fiscal";
import { CashDailyExport } from "@/features/cash/components/CashDailyExport";
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { validatedCashBusinessDate } from "@/features/cash/lib/cashBusinessDateFilter";
import { AppLayout } from "@/components/AppLayout";
import { DataState } from "@/components/common/DataState";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { CompanyAccessNotice } from "@/components/common/CompanyAccessNotice";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import { canCreateBilling } from "@/lib/permissions";
import { openPrintWindow } from "@/lib/print";
import { currentTimeInBuenosAires, formatBusinessDate, formatMoney, todayBusinessDateInputValue } from "@/lib/formatters";
import { AlertTriangle, ArrowLeft, History, Plus } from "lucide-react";
import { CashClosureTab } from "@/features/cash/components/CashClosureTab";
import { CashExpensesTab } from "@/features/cash/components/CashExpensesTab";
import { CashHistoryTab } from "@/features/cash/components/CashHistoryTab";
import { CashSalesTab } from "@/features/cash/components/CashSalesTab";
import { CashOverviewPanel } from "@/features/cash/components/CashSummaryCards";
import { useCashData } from "@/features/cash/hooks/useCashData";
import { useCashMutations } from "@/features/cash/hooks/useCashMutations";
import { useBillingActions } from "@/features/billing/hooks/useBillingActions";
import { useActiveBillingSourceIds, useBillingSettings, useBillingDiagnostics } from "@/features/billing/hooks/useBillingData";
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
  ReceiptKind,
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
  const key = [currentCompany?.id, user?.id, actorUser?.id, impersonationMeta?.impersonationId, requestedDate ?? todayBusinessDateInputValue(), readOnly].join(":");
  return <CashWorkspace key={key} requestedDate={requestedDate} readOnly={readOnly} onDateChange={(date) => {
    const next = new URLSearchParams(params);
    next.set("date", date);
    setParams(next, { replace: true });
  }} />;
}

function CashWorkspace({ requestedDate, readOnly, onDateChange }: { requestedDate: string | null; readOnly: boolean; onDateChange: (date: string) => void }) {
  const PAGE_SIZE_OPTIONS = [10, 50, 100, 200] as const;
  const { roles, currentCompany, companyRoleCodes, companyPermissionCodes } = useAuth();
  const canCash = (permission: string) => !readOnly && (roles.includes("superadmin") || roles.includes("admin") || companyPermissionCodes?.includes(permission) || false);
  const canCloseCashAction = canCash("cash.close");
  const { toast } = useToast();
  const { settings: companySettings } = useCompanyBrand();
  const businessDate = requestedDate ?? todayBusinessDateInputValue();
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("EFECTIVO_REMITO");
  const [receiptKind, setReceiptKind] = useState<ReceiptKind>("REMITO");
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
  const [expenseForm, setExpenseForm] = useState<CashExpenseFormState>({
    businessDate,
    category: "OTROS",
    description: "",
    amount: "",
    expenseKind: "CAJA",
    hasReceipt: false,
    receiptReference: "",
    notes: "",
  });
  const [tab, setTab] = useState("day");
  const [expenseOpen, setExpenseOpen] = useState(false);
  const [confirmation, setConfirmation] = useState<CashConfirmation | null>(null);
  const [secondaryView, setSecondaryView] = useState<"history" | null>(null);
  const [salesPage, setSalesPage] = useState(1);
  const [salesPageSize, setSalesPageSize] = useState<(typeof PAGE_SIZE_OPTIONS)[number]>(50);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyPageSize, setHistoryPageSize] = useState<(typeof PAGE_SIZE_OPTIONS)[number]>(10);
  const saleFormRef = useRef<HTMLDivElement | null>(null);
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
    retryCashData,
    linkedDocument,
    linkedDocumentLines,
    linkedDocumentEvents,
    closuresHistory,
    selectedClosureMovementsForPreview,
    summary,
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
    readOnly,
    detailDocumentId: detailSale?.status === "ANULADA" ? null : detailSale?.document_id ?? null,
    detailReceiptReference: detailSale?.status === "ANULADA" ? null : detailSale?.receipt_reference ?? null,
    selectedClosureId,
    situationFilter,
    currentCompanyId: currentCompany?.id ?? null,
  });
  const remitosById = useMemo(() => new Map(remitos.map((remito) => [remito.id, remito])), [remitos]);
  const billingSettingsQuery = useBillingSettings(currentCompany?.id ?? null);
  const billingDiagnosticsQuery=useBillingDiagnostics(currentCompany?.id??null);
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
  const derivedDisplayAmount =
    receiptKind === "REMITO_DEVOLUCION" && derivedAmount ? -Number(derivedAmount) : Number(derivedAmount || 0);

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
    if (receiptKind === "REMITO_DEVOLUCION") {
      setPaymentMethod("SERVICIOS_REMITO");
    }
  }, [receiptKind]);

  useEffect(() => {
    if (pendingReceiptKind === "REMITO") {
      setPendingRemitoId("__none__");
    }
  }, [pendingReceiptKind]);

  useEffect(() => {
    setHistoryPage(1);
  }, [closuresHistory.length, historyPageSize]);

  useEffect(() => {
    setExpenseForm((current) => ({ ...current, businessDate }));
  }, [businessDate]);

  useEffect(() => {
    setSalesPage(1);
  }, [businessDate, situationFilter, filteredSales.length, salesPageSize]);

  const resetSaleForm = () => {
    setPaymentMethod("EFECTIVO_REMITO");
    setReceiptKind("REMITO");
    setSelectedRemitoId("__none__");
    setReceiptSearch("");
    setReceiptReference("");
    setNotes("");
  };

  const resetExpenseForm = () => {
    setExpenseForm({
      businessDate,
      category: "OTROS",
      description: "",
      amount: "",
      expenseKind: "CAJA",
      hasReceipt: false,
      receiptReference: "",
      notes: "",
    });
  };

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
    onCreateSaleSuccess: resetSaleForm,
    onCreateExpenseSuccess: () => { resetExpenseForm(); setExpenseOpen(false); },
    onAttachReceiptSuccess: resetPendingReceiptForm,
  });

  useEffect(() => {
    if (!currentCompany || !canCloseCashAction) return;
    if (!closure || closure.status !== "ABIERTO" || closureError || cashDataLoading || cashDataFetching || closeClosureMutation.isPending) return;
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
  }, [businessDate, closure, closeClosureMutation, companySettings.auto_close_cash_enabled, companySettings.auto_close_cash_time, currentCompany, closureError, cashDataLoading, cashDataFetching, canCloseCashAction]);

  const formatCashOptionCustomer = (remito: (typeof availableRemitos)[number]) => {
    const recipient = resolveDocumentRecipient(remito);
    return recipient.secondaryName ? `${recipient.primaryName} - ${recipient.secondaryName}` : recipient.primaryName;
  };
  const remitoOptionLabels = useMemo(
    () =>
      new Map(
        [...availableRemitos, ...availableFacturableRemitos, ...availableReturnRemitos].map((remito) => [
          remito.id,
          formatRemitoOptionLabel(remito),
        ]),
      ),
    [availableFacturableRemitos, availableRemitos, availableReturnRemitos],
  );
  const selectedReceiptOption = selectedReceiptRemito
    ? {
        receiptLabel:
          receiptKind === "FACTURA" && selectedReceiptRemito.external_invoice_number
            ? selectedReceiptRemito.external_invoice_number
            : receiptKind === "REMITO_DEVOLUCION"
              ? `DEV ${String(selectedReceiptRemito.point_of_sale).padStart(4, "0")}-${String(selectedReceiptRemito.document_number ?? 0).padStart(8, "0")}`
            : `${String(selectedReceiptRemito.point_of_sale).padStart(4, "0")}-${String(selectedReceiptRemito.document_number ?? 0).padStart(8, "0")}`,
        customerLabel: formatCashOptionCustomer(selectedReceiptRemito),
        amount: Number(selectedReceiptRemito.total).toLocaleString("es-AR", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }),
      }
    : null;
  const receiptOptions =
    receiptKind === "REMITO"
      ? availableRemitos
      : receiptKind === "REMITO_DEVOLUCION"
        ? availableReturnRemitos
        : availableFacturableRemitos;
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
  const historyPagination = usePaginationSlice({
    items: closuresHistory,
    page: historyPage,
    pageSize: historyPageSize,
  });
  const salesPagination = usePaginationSlice({
    items: filteredSales,
    page: salesPage,
    pageSize: salesPageSize,
  });

  const canCreateSale = canCash("cash.create");
  const canCreateExpense = (canCash("cash.create") || canCash("cash.edit"));
  const canCreateBillingDraft = !readOnly && canCreateBilling(roles, { companyRoleCodes, companyPermissionCodes });
  const canCancelSale = (sale: CashMovementRow) =>
    sale.movement_kind === "SALE" && canCash("cash.cancel") && !sale.closure_id;
  const canCancelExpense = (expense: CashExpenseRow) => canCash("cash.cancel") && !expense.closure_id;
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
    if(!arcaStandardAHomologationEnabled || !billingDiagnosticsQuery.data?.standardAReady)return {
      allowed:false,reasons:["Factura A estándar requiere habilitación del responsable y preflight específico."],
    };
    const remito=sale.document_id?remitosById.get(sale.document_id):null;
    const customer=remito?.customers??null;
    const profile=customer?.customer_fiscal_profiles?.[0]??null;
    return canUseDirectHomoProfileForA(customer,profile);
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
  const operationUnavailable = readOnly || Boolean(cashError || cashDataLoading || cashDataFetching);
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
                  disabled={createExpenseMutation.isPending || createSaleMutation.isPending || closeClosureMutation.isPending}
                  className="h-8 min-w-0 w-[145px] border-0 bg-transparent px-1 shadow-none focus-visible:ring-0"
                />
              </div>
            </>
          )}
          tabs={secondaryView ? undefined : [
            { value: "day", label: "Movimientos" },
            { value: "expenses", label: "Gastos" },
            ...(!readOnly ? [{ value: "closure", label: "Cierre" }] : []),
          ]}
          activeTab={secondaryView ? undefined : tab}
          onTabChange={(value) => {
            setSecondaryView(null);
            setTab(value);
          }}
          actions={(
            <>
              {currentCompany && <CashDailyExport key={currentCompany.id} companyId={currentCompany.id} date={businessDate} />}
              {!readOnly && <Button
                data-ux-control="cash.new-sale"
                onClick={() => {
                  setSecondaryView(null);
                  setTab("day");
                  window.requestAnimationFrame(() => {
                    saleFormRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                  });
                }}
              >
                <Plus className="mr-2 h-4 w-4" /> Nueva venta
              </Button>}
              <Button type="button" variant="outline" onClick={() => setSecondaryView("history")}>
                <History className="mr-2 h-4 w-4" /> Ver historial
              </Button>
            </>
          )}
        />

        {cashDataFetching && !cashDataLoading && !cashError ? <p role="status" className="text-sm text-muted-foreground">Actualizando Caja…</p> : null}

        {!cashError && !cashDataLoading && hasClosedClosureForDay && unclosedSalesAfterClosure.length > 0 ? (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            Hay {unclosedSalesAfterClosure.length} movimiento
            {unclosedSalesAfterClosure.length === 1 ? "" : "s"} posterior
            {unclosedSalesAfterClosure.length === 1 ? "" : "es"} al cierre. No forman parte de la
            caja ya cerrada.
          </div>
        ) : null}

        {secondaryView ? (
          <section className="space-y-4">
            <Button type="button" variant="ghost" onClick={() => setSecondaryView(null)} className="w-fit">
              <ArrowLeft className="mr-2 h-4 w-4" /> Volver a caja del dia
            </Button>
            {historyError ? <DataState variant="error" title="No se pudo cargar el historial" actionLabel="Reintentar" onAction={() => void retryCashData()} /> : historyLoading ? <DataState variant="loading" title="Cargando historial" /> : <CashHistoryTab
              closuresHistory={historyPagination.pagedItems}
              totalItems={closuresHistory.length}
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
            <CashOverviewPanel
              summary={summary}
              movementCount={filteredSales.length}
              pendingCount={pendingSales.length}
            />
            {tab === "day" ? (
              <div className={readOnly ? "grid min-w-0" : "grid items-start gap-6 xl:grid-cols-[380px_minmax(0,1fr)]"}>
                <div className="order-2 min-w-0">
                  <CashSalesTab
                    readOnly={readOnly}
                    filteredSales={salesPagination.pagedItems}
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
                    totalItems={filteredSales.length}
                    onPageChange={setSalesPage}
                    pageSize={salesPageSize}
                    pageSizeOptions={PAGE_SIZE_OPTIONS}
                    onPageSizeChange={(value) => setSalesPageSize(value as (typeof PAGE_SIZE_OPTIONS)[number])}
                  />
                </div>

                {!readOnly && <Card
                  ref={saleFormRef}
                  className="order-1 h-fit border-primary/8 bg-card shadow-[var(--shadow-xs)] xl:sticky xl:top-4"
                >
                  <CardHeader>
                    <CardTitle>{receiptKind === "REMITO_DEVOLUCION" ? "Nueva devolución" : "Nueva venta"}</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <form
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
                        <Label>Comprobante</Label>
                        <Select
                          value={receiptKind}
                          onValueChange={(value) => {
                            setReceiptKind(value as ReceiptKind);
                            setReceiptSearch("");
                            setSelectedRemitoId("__none__");
                          }}
                        >
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="REMITO">Remito</SelectItem>
                            <SelectItem value="FACTURA">Factura</SelectItem>
                            <SelectItem value="REMITO_DEVOLUCION">Devolucion / Remito devolucion</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-2">
                        <Label>
                          {receiptKind === "REMITO"
                            ? "Remito"
                            : receiptKind === "REMITO_DEVOLUCION"
                              ? "Devolucion"
                              : "Factura"}
                        </Label>
                        <Select value={selectedRemitoId} onValueChange={setSelectedRemitoId}>
                          <SelectTrigger className="justify-start">
                            {selectedReceiptOption ? (
                              <div className="grid w-full grid-cols-[132px_minmax(0,1fr)_max-content] items-center gap-2 text-left">
                                <span className="min-w-0 whitespace-nowrap font-medium text-left tabular-nums">
                                  {selectedReceiptOption.receiptLabel}
                                </span>
                                <span className="min-w-0 truncate text-left text-xs text-muted-foreground">
                                  {selectedReceiptOption.customerLabel}
                                </span>
                                <span className="whitespace-nowrap text-right text-xs text-muted-foreground tabular-nums">
                                  ${selectedReceiptOption.amount}
                                </span>
                              </div>
                            ) : (
                              <SelectValue
                                placeholder={
                                  receiptKind === "REMITO"
                                    ? "Seleccionar remito"
                                    : receiptKind === "REMITO_DEVOLUCION"
                                      ? "Seleccionar devolucion"
                                      : "Seleccionar factura"
                                }
                              />
                            )}
                          </SelectTrigger>
                          <SelectContent className="max-h-[22rem] overflow-hidden p-0">
                            <div className="border-b border-border/60 p-2">
                              <Input
                                value={receiptSearch}
                                onChange={(event) => setReceiptSearch(event.target.value)}
                                placeholder="Buscar por remito, factura, cliente o monto"
                                autoComplete="off"
                              />
                            </div>
                            <SelectItem value="__none__">
                              {receiptKind === "REMITO"
                                ? "Seleccionar remito"
                                : receiptKind === "REMITO_DEVOLUCION"
                                  ? "Seleccionar devolucion"
                                  : "Seleccionar factura"}
                            </SelectItem>
                            {filteredReceiptOptions.map((remito) => {
                              const remitoNumber = `${String(remito.point_of_sale).padStart(4, "0")}-${String(remito.document_number ?? 0).padStart(8, "0")}`;
                              const receiptLabel =
                                receiptKind === "FACTURA" && remito.external_invoice_number
                                  ? remito.external_invoice_number
                                  : receiptKind === "REMITO_DEVOLUCION"
                                    ? `DEV ${remitoNumber}`
                                  : remitoNumber;
                              const amount = Number(remito.total).toLocaleString("es-AR", {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              });
                              const customerLabel = formatCashOptionCustomer(remito);
                              return (
                                <SelectItem key={remito.id} value={remito.id}>
                                  <div className="grid w-full grid-cols-[132px_minmax(0,1fr)_max-content] items-center gap-2 py-0.5 leading-tight text-left">
                                    <span className="min-w-0 whitespace-nowrap font-medium text-left tabular-nums">{receiptLabel}</span>
                                    <span className="min-w-0 truncate text-left text-xs text-muted-foreground">
                                      {receiptKind === "REMITO_DEVOLUCION" && remito.source_document_number_snapshot
                                        ? `${customerLabel} · Origen ${remito.source_document_number_snapshot}`
                                        : customerLabel}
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
                        <Label>Medio de pago</Label>
                        <Select
                          value={paymentMethod}
                          onValueChange={(value) => setPaymentMethod(value as PaymentMethod)}
                          disabled={receiptKind === "REMITO_DEVOLUCION"}
                        >
                          <SelectTrigger>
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

                      {paymentMethod === "SERVICIOS_REMITO" ? (
                        <p className="rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-sm text-warning">
                          {receiptKind === "REMITO_DEVOLUCION"
                            ? "La devolucion se registra como ajuste negativo de Servicios / remito y no toca la caja original."
                            : "Este movimiento impacta en el total del dia, pero no entra en el efectivo a rendir del cierre."}
                        </p>
                      ) : null}

                      <Button
                        data-ux-control="cash.sale"
                        type="submit"
                        className="w-full"
                        disabled={createSaleMutation.isPending || !canCreateSale || operationUnavailable}
                      >
                        {createSaleMutation.isPending
                          ? "Guardando..."
                          : receiptKind === "REMITO_DEVOLUCION"
                            ? "Registrar devolucion"
                            : "Registrar venta"}
                      </Button>

                      {!canCreateSale ? (
                        <p className="text-sm text-muted-foreground">
                          Tu rol no tiene permiso para registrar ventas.
                        </p>
                      ) : null}
                    </form>
                  </CardContent>
                </Card>}
              </div>
            ) : null}

            {tab === "expenses" ? (
              <CashExpensesTab
                readOnly={readOnly}
                expenses={expenses}
                expensesLoading={expensesLoading}
                form={expenseForm}
                onFormChange={setExpenseForm}
                open={expenseOpen}
                onOpenChange={setExpenseOpen}
                onDiscard={resetExpenseForm}
                onSubmit={() => { if (!createExpenseMutation.isPending && !operationUnavailable) createExpenseMutation.mutate({ ...expenseForm, businessDate }); }}
                onCancelExpense={requestCancelExpense}
                canCreateExpense={canCreateExpense && !operationUnavailable}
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
                closePending={closeClosureMutation.isPending}
                canCloseCash={canCloseCashAction && !operationUnavailable}
              />
            ) : null}

          </div>
        )}
      </PageContainer>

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
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><span>{currentCompany?.name ?? companySettings.app_name}</span><StatusBadge tone="success">Caja abierta</StatusBadge></div>
            <dl className="divide-y rounded-lg border px-3 text-sm">
              {([
                ["Efectivo esperado", confirmation.expectedCash],
                ["Efectivo contado", confirmation.counts?.countedCashTotal],
                ["Diferencia de efectivo", confirmation.counts?.countedCashTotal != null && confirmation.expectedCash != null ? confirmation.counts.countedCashTotal - confirmation.expectedCash : null],
                ["Ventas totales", confirmation.expectedSales],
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
            canCancelSale={canCancelSale}
            onAssignReceipt={openReceiptDialog}
            onCancelSale={requestCancelSale}
            cancelPending={cancelSaleMutation.isPending}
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
          />
        </Suspense>
      ) : null}
    </AppLayout>
  );
}


