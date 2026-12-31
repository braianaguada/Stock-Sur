import { RowActionButton, RowActions } from "@/components/common/RowActions";
import { TableEmptyState } from "@/components/common/TableEmptyState";
import { SupplierSelect } from "@/features/suppliers/components/SupplierSelect";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Printer, Trash2, X } from "lucide-react";
import { AppLayout } from "@/components/AppLayout";
import { CompanyAccessNotice } from "@/components/common/CompanyAccessNotice";
import { CountBadge, MetricCard, MetricGrid, StatusBadge } from "@/components/common/VisualSystem";
import { DataTablePagination } from "@/components/data-table/DataTablePagination";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FilterToolbar, PageContainer, PageHeader } from "@/components/ui/page";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/contexts/AuthContext";
import { useCompanyBrand } from "@/contexts/company-brand-context";
import { usePaginationSlice } from "@/hooks/use-pagination-slice";
import {
  createSettlementDraft,
  fetchSettlementSnapshot,
  transitionSettlement,
  fetchSettlementPreparerName,
  fetchSettlements,
  saveSettlementDraft,
} from "@/features/settlements/api";
import type { EditableExpenseLine, EditableIncomeLine, SettlementHeaderForm, SettlementSnapshot } from "@/features/settlements/types";
import {
  EMPTY_SETTLEMENT_TOTALS,
  calculateSettlementTotals,
  createHeaderForm,
  editableLineTotal,
  expenseLineToForm,
  hasSettlementDraftChanges,
  incomeLineToForm,
  isDraftSettlement,
  makeExpenseLineDraft,
  makeIncomeLineDraft,
  settlementLineAmounts,
  formatSettlementNumber,
  settlementStatusLabel,
} from "@/features/settlements/utils";
import { buildSettlementPrintHtml } from "@/features/settlements/print";
import { useToast } from "@/hooks/use-toast";
import { getErrorMessage } from "@/lib/errors";
import { currency, formatBusinessDate } from "@/lib/formatters";
import {
  canCreateSettlements,
  canEditSettlements,
  canSubmitSettlements,
  canReceiveSettlements,
  canCancelSettlements,
  canViewSettlements,
} from "@/lib/permissions";
import { queryKeys } from "@/lib/query-keys";
import { SettlementPrintPreview } from "@/features/settlements/SettlementPrintPreview";

const SETTLEMENT_LINES_PAGE_SIZE = 10;

const SETTLEMENT_HISTORY_PAGE_SIZE = 15;

function moneyInput(value: string, onChange: (value: string) => void, disabled: boolean, required = false, ariaLabel?: string) {
  return (
    <Input
      type="text"
      inputMode="decimal"
      placeholder="0,00"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      disabled={disabled}
      required={required}
      aria-required={required}
      aria-label={ariaLabel}
      className="min-w-28 text-right tabular-nums"
    />
  );
}

function readOnlyDate(value: string | null | undefined) {
  return value ? formatBusinessDate(value) : "Sin dato";
}

function isDateInRange(lineDate: string, from: string, to: string) {
  return (!from || lineDate >= from) && (!to || lineDate <= to);
}

export default function SettlementsPage() {
  const { roles, currentCompany, companyRoleCodes, companyPermissionCodes, user } = useAuth();
  const { settings: companySettings } = useCompanyBrand();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const companyId = currentCompany?.id ?? null;
  const accessContext = useMemo(
    () => ({ companyRoleCodes, companyPermissionCodes }),
    [companyPermissionCodes, companyRoleCodes],
  );
  const canView = canViewSettlements(roles, accessContext);
  const canCreate = canCreateSettlements(roles, accessContext);
  const canEdit = canEditSettlements(roles, accessContext);
  const canSubmit = canSubmitSettlements(roles, accessContext);
  const canReceive = canReceiveSettlements(roles, accessContext);
  const canCancel = canCancelSettlements(roles, accessContext);

  const [selectedSettlementId, setSelectedSettlementId] = useState<string | null>(null);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyExpanded, setHistoryExpanded] = useState(false);
  const [baseline, setBaseline] = useState<SettlementSnapshot | null>(null);
  const [printHtml, setPrintHtml] = useState<string | null>(null);
  const [workflowAction, setWorkflowAction] = useState<"submit" | "receive" | "cancel" | null>(null);
  const [receivedByName, setReceivedByName] = useState("");
  const [discardOpen, setDiscardOpen] = useState(false);
  const saveLock = useRef(false);
  const createLock = useRef(false);
  const workflowLock = useRef(false);
  const scopeRef = useRef({ companyId, selectedSettlementId });
  scopeRef.current = { companyId, selectedSettlementId };
  const [headerForm, setHeaderForm] = useState(createHeaderForm());
  const [incomeLines, setIncomeLines] = useState<EditableIncomeLine[]>([]);
  const [expenseLines, setExpenseLines] = useState<EditableExpenseLine[]>([]);
  const [originalHeaderForm, setOriginalHeaderForm] = useState<SettlementHeaderForm | null>(null);
  const [originalIncomeLines, setOriginalIncomeLines] = useState<EditableIncomeLine[]>([]);
  const [originalExpenseLines, setOriginalExpenseLines] = useState<EditableExpenseLine[]>([]);
  const [filterFrom, setFilterFrom] = useState("");
  const [filterTo, setFilterTo] = useState("");
  const [printOpen, setPrintOpen] = useState(false);
  const [printRange, setPrintRange] = useState<"all" | "period" | "custom">("period");
  const [printFrom, setPrintFrom] = useState("");
  const [printTo, setPrintTo] = useState("");
  const [printNote, setPrintNote] = useState("");
  const [editingIncomeId, setEditingIncomeId] = useState<string | null>(null);
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);
  const [incomeDialogOpen, setIncomeDialogOpen] = useState(false);
  const [expenseDialogOpen, setExpenseDialogOpen] = useState(false);
  const [incomePage, setIncomePage] = useState(1);
  const [expensePage, setExpensePage] = useState(1);
  const [incomeDraft, setIncomeDraft] = useState(() => makeIncomeLineDraft());
  const [expenseSupplierId, setExpenseSupplierId] = useState("");
  const [expenseDraft, setExpenseDraft] = useState(() => makeExpenseLineDraft());
  const [pendingDeletion, setPendingDeletion] = useState<{ type: "income" | "expense"; id: string } | null>(null);

  useEffect(() => {
    setIncomeDialogOpen(false);
    setEditingIncomeId(null);
    setEditingExpenseId(null);
    setPendingDeletion(null);
    setExpenseDialogOpen(false);
    setExpenseSupplierId("");
    setExpenseDraft(makeExpenseLineDraft());
    setSelectedSettlementId(null);
    setHistoryPage(1);
    setHistoryExpanded(false);
    setBaseline(null);
    setPrintHtml(null);
    setWorkflowAction(null);
    setDiscardOpen(false);
    setHeaderForm(createHeaderForm());
    setIncomeLines([]);
    setExpenseLines([]);
    setOriginalHeaderForm(null);
    setOriginalIncomeLines([]);
    setOriginalExpenseLines([]);
    setFilterFrom("");
    setFilterTo("");
    setPrintOpen(false);
    setIncomePage(1);
    setExpensePage(1);
  }, [companyId]);

  useEffect(() => {
    setBaseline(null);
    setPrintHtml(null);
    setWorkflowAction(null);
    setDiscardOpen(false);
    setHeaderForm(createHeaderForm());
    setIncomeLines([]);
    setExpenseLines([]);
    setOriginalHeaderForm(null);
    setOriginalIncomeLines([]);
    setOriginalExpenseLines([]);
    setFilterFrom("");
    setFilterTo("");
    setPrintOpen(false);
    setIncomePage(1);
    setExpensePage(1);
  }, [selectedSettlementId]);

  const settlementsQuery = useQuery({
    queryKey: [...queryKeys.settlements.list(companyId), historyPage],
    enabled: Boolean(companyId && canView),
    queryFn: () => fetchSettlements(companyId!, (historyPage - 1) * SETTLEMENT_HISTORY_PAGE_SIZE, SETTLEMENT_HISTORY_PAGE_SIZE),
  });

  const profileQuery = useQuery({
    queryKey: queryKeys.profiles.name(user?.id ?? null),
    enabled: Boolean(user?.id),
    queryFn: () => fetchSettlementPreparerName(user!.id),
  });
  const currentUserName = profileQuery.data
    || String(user?.user_metadata?.full_name ?? user?.user_metadata?.name ?? "").trim()
    || user?.email
    || "";

  useEffect(() => {
    if (selectedSettlementId || !settlementsQuery.data?.rows.length) return;
    const activeDraft = settlementsQuery.data.rows.find((settlement) => settlement.status === "DRAFT");
    if (activeDraft) setSelectedSettlementId(activeDraft.id);
  }, [selectedSettlementId, settlementsQuery.data]);

  const detailQuery = useQuery({
    queryKey: queryKeys.settlements.detail(companyId, selectedSettlementId),
    enabled: Boolean(companyId && selectedSettlementId && canView),
    queryFn: () => fetchSettlementSnapshot(companyId!, selectedSettlementId!),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });

  const baselineCurrent = baseline?.settlement.id === selectedSettlementId && baseline?.settlement.company_id === companyId;
  const selectedSettlement = baselineCurrent ? baseline?.settlement ?? null : null;
  const editorLoading = Boolean(selectedSettlementId && !baselineCurrent && !detailQuery.isError && (detailQuery.isLoading || detailQuery.isFetching || detailQuery.data));
  const editorError = detailQuery.error;
  const editorBlocked = editorLoading || detailQuery.isFetching || Boolean(editorError) || !baselineCurrent;
  const visibleIncomeSource = incomeLines;
  const visibleExpenseSource = expenseLines;
  const visibleIncomeLines = useMemo(
    () => visibleIncomeSource.filter((line) => isDateInRange(line.line_date, filterFrom, filterTo)),
    [filterFrom, filterTo, visibleIncomeSource],
  );
  const visibleExpenseLines = useMemo(
    () => visibleExpenseSource.filter((line) => isDateInRange(line.line_date, filterFrom, filterTo)),
    [filterFrom, filterTo, visibleExpenseSource],
  );
  const incomePagination = usePaginationSlice({
    items: visibleIncomeLines,
    page: incomePage,
    pageSize: SETTLEMENT_LINES_PAGE_SIZE,
  });
  const expensePagination = usePaginationSlice({
    items: visibleExpenseLines,
    page: expensePage,
    pageSize: SETTLEMENT_LINES_PAGE_SIZE,
  });
  const displayedTotals = selectedSettlement
    ? calculateSettlementTotals(visibleIncomeLines, visibleExpenseLines)
    : EMPTY_SETTLEMENT_TOTALS;
  const draftHasChanges = useMemo(
    () => hasSettlementDraftChanges(headerForm, incomeLines, expenseLines, originalHeaderForm, originalIncomeLines, originalExpenseLines),
    [expenseLines, headerForm, incomeLines, originalExpenseLines, originalHeaderForm, originalIncomeLines],
  );

  function adoptSnapshot(snapshot: SettlementSnapshot) {
    setBaseline(snapshot);
    const header = createHeaderForm(snapshot.settlement);
    const incomes = snapshot.incomeLines.map(incomeLineToForm);
    const expenses = snapshot.expenseLines.map(expenseLineToForm);
    setHeaderForm(header);
    setOriginalHeaderForm(header);
    setIncomeLines(incomes);
    setOriginalIncomeLines(incomes);
    setExpenseLines(expenses);
    setOriginalExpenseLines(expenses);
  }

  useEffect(() => {
    const snapshot = detailQuery.data;
    if (!snapshot || detailQuery.isFetching || detailQuery.isError ||
        snapshot.settlement.id !== selectedSettlementId || snapshot.settlement.company_id !== companyId) return;
    // Do not overwrite a local draft when a refetch returns a newer revision.
    if (!baselineCurrent || (!draftHasChanges && baseline?.revision !== snapshot.revision)) adoptSnapshot(snapshot);
  }, [baseline?.revision, baselineCurrent, companyId, detailQuery.data, detailQuery.isError, detailQuery.isFetching, draftHasChanges, selectedSettlementId]);

  useEffect(() => {
    if (!draftHasChanges) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [draftHasChanges]);

  const invalidateList = (scopeCompany: string) =>
    queryClient.invalidateQueries({ queryKey: queryKeys.settlements.list(scopeCompany) });

  const draftValidation = () => {
    if (!headerForm.settlement_date || !headerForm.prepared_by_name.trim()) throw new Error("Indicá fecha y responsable de preparación.");
    if (headerForm.period_from && headerForm.period_to && headerForm.period_from > headerForm.period_to) throw new Error("El período Desde no puede superar Hasta.");
    for (const line of incomeLines) {
      if (!line.line_date || !line.customer_name.trim() || !line.concept.trim()) throw new Error("Cada ingreso requiere fecha, cliente y concepto.");
      settlementLineAmounts(line);
    }
    for (const line of expenseLines) {
      if (!line.line_date || !line.detail.trim()) throw new Error("Cada egreso requiere fecha y detalle.");
      settlementLineAmounts(line);
    }
  };

  const persistDraft = async () => {
    if (!companyId || !selectedSettlementId || !baseline || !baselineCurrent) throw new Error("Seleccioná una rendición completa.");
    if (!isDraftSettlement(selectedSettlement?.status) || !canEdit || editorBlocked) throw new Error("No se puede editar esta rendición.");
    draftValidation();
    return saveSettlementDraft({
      companyId, settlementId: selectedSettlementId, revision: baseline.revision,
      headerForm, incomeLines, expenseLines, originalIncomeLines, originalExpenseLines,
    });
  };

  const createMutation = useMutation({
    mutationFn: async () => {
      if (!companyId || !user?.id || !canCreate) throw new Error("No tenés permiso para crear rendiciones.");
      const storageKey = "stock-sur:settlement-create:" + companyId + ":" + user.id;
      const requestId = sessionStorage.getItem(storageKey) || crypto.randomUUID();
      sessionStorage.setItem(storageKey, requestId);
      const settlement = await createSettlementDraft(companyId, currentUserName, requestId);
      sessionStorage.removeItem(storageKey);
      return settlement;
    },
    onSuccess: async (settlement) => {
      if (scopeRef.current.companyId === settlement.company_id) {
        setHistoryPage(1);
        setHistoryExpanded(false);
        setSelectedSettlementId(settlement.id);
        toast({ title: "Borrador creado" });
      }
      await invalidateList(settlement.company_id);
    },
    onError: (error) => toast({ title: "No se pudo confirmar la creación", description: getErrorMessage(error), variant: "destructive" }),
    onSettled: () => { createLock.current = false; },
  });

  const saveMutation = useMutation({
    mutationFn: persistDraft,
    onSuccess: async (snapshot) => {
      const { company_id: scopeCompany, id } = snapshot.settlement;
      queryClient.setQueryData(queryKeys.settlements.detail(scopeCompany, id), snapshot);
      if (scopeRef.current.companyId === scopeCompany && scopeRef.current.selectedSettlementId === id) adoptSnapshot(snapshot);
      await invalidateList(scopeCompany);
    },
    onError: (error) => toast({ title: "No se pudo confirmar el guardado", description: getErrorMessage(error), variant: "destructive" }),
    onSettled: () => { saveLock.current = false; },
  });

  const requestSave = () => {
    if (saveLock.current || saveMutation.isPending || !draftHasChanges) return;
    try { draftValidation(); }
    catch (error) { toast({ title: "Revisá los datos", description: getErrorMessage(error), variant: "destructive" }); return; }
    saveLock.current = true;
    saveMutation.mutate();
  };

  useEffect(() => {
    if (!draftHasChanges || !selectedSettlement || !isDraftSettlement(selectedSettlement.status) ||
      !canEdit || editorBlocked || discardOpen || incomeDialogOpen || expenseDialogOpen || saveMutation.isPending || saveMutation.isError || saveLock.current) return;
    try { draftValidation(); } catch { return; }
    const timeout = window.setTimeout(requestSave, 700);
    return () => window.clearTimeout(timeout);
  });

  const workflowMutation = useMutation({
    mutationFn: async (action: "submit" | "receive" | "cancel") => {
      if (!companyId || !selectedSettlementId || !baseline || !baselineCurrent || draftHasChanges || editorBlocked) throw new Error("Revisá y guardá la rendición antes de confirmar.");
      return transitionSettlement(companyId, selectedSettlementId, baseline.revision, action, action === "receive" ? receivedByName.trim() : null);
    },
    onSuccess: async (snapshot) => {
      const { company_id: scopeCompany, id } = snapshot.settlement;
      queryClient.setQueryData(queryKeys.settlements.detail(scopeCompany, id), snapshot);
      if (scopeRef.current.companyId === scopeCompany && scopeRef.current.selectedSettlementId === id) {
        adoptSnapshot(snapshot);
        setWorkflowAction(null);
      }
      await invalidateList(scopeCompany);
      toast({ title: "Estado actualizado" });
    },
    onError: (error) => { toast({ title: "No se pudo confirmar el estado", description: getErrorMessage(error), variant: "destructive" }); void detailQuery.refetch(); },
    onSettled: () => { workflowLock.current = false; },
  });

  const mutationPending = saveMutation.isPending || createMutation.isPending || workflowMutation.isPending;
  const editorLocked = editorBlocked || mutationPending;
  const canEditSelectedDraft = Boolean(selectedSettlement && isDraftSettlement(selectedSettlement.status) && canEdit);
  const editable = Boolean(canEditSelectedDraft && !editorLocked);
  const canSwitch = !draftHasChanges && !mutationPending && !incomeDialogOpen && !expenseDialogOpen;
  const historyRows = settlementsQuery.data?.rows ?? [];
  const historyTotal = settlementsQuery.data?.total ?? 0;
  const createDraft = () => {
    if (!canSwitch || createLock.current || createMutation.isPending) return;
    createLock.current = true; createMutation.mutate();
  };

  const removeIncomeLine = (lineId: string) => setIncomeLines((current) => current.filter((line) => line.id !== lineId));
  const removeExpenseLine = (lineId: string) => setExpenseLines((current) => current.filter((line) => line.id !== lineId));
  const openIncomeDialog = () => {
    setEditingIncomeId(null);
    setIncomeDraft(makeIncomeLineDraft(headerForm.settlement_date));
    setIncomeDialogOpen(true);
  };
  const editIncome = (line: EditableIncomeLine) => {
    setEditingIncomeId(line.id); setIncomeDraft({...line}); setIncomeDialogOpen(true);
  };
  const editExpense = (line: EditableExpenseLine) => {
    setEditingExpenseId(line.id); setExpenseDraft({...line}); setExpenseSupplierId(""); setExpenseDialogOpen(true);
  };
  const openExpenseDialog = () => {
    setEditingExpenseId(null);
    setExpenseSupplierId("");
    setExpenseDraft(makeExpenseLineDraft(headerForm.settlement_date));
    setExpenseDialogOpen(true);
  };
  const addIncomeLine = () => {
    if (!incomeDraft.line_date || !incomeDraft.customer_name.trim() || !incomeDraft.concept.trim() || !incomeDraft.cash_amount.trim()) {
      toast({ title: "Faltan datos obligatorios", description: "Completa fecha de cobro, cliente, concepto de pago y efectivo.", variant: "destructive" });
      return;
    }
    if (!editable) return;
    let amounts: ReturnType<typeof settlementLineAmounts>;
    try { amounts = settlementLineAmounts(incomeDraft); }
    catch (error) { toast({ title: "Importe inválido", description: getErrorMessage(error), variant: "destructive" }); return; }
    const normalized = { ...incomeDraft, cash_amount: String(amounts.cash), other_amount: String(amounts.other) };
    setIncomeLines((current) => editingIncomeId ? current.map(line => line.id === editingIncomeId ? normalized : line) : [...current, normalized]);
    if (!editingIncomeId) setIncomePage(Math.max(1, Math.ceil((visibleIncomeLines.length + 1) / SETTLEMENT_LINES_PAGE_SIZE)));
    setIncomeDialogOpen(false);
  };
  const addExpenseLine = () => {
    if (!expenseDraft.line_date || !expenseDraft.detail.trim() || !expenseDraft.cash_amount.trim()) {
      toast({ title: "Faltan datos obligatorios", description: "Completa fecha, detalle y efectivo.", variant: "destructive" });
      return;
    }
    if (!editable) return;
    let amounts: ReturnType<typeof settlementLineAmounts>;
    try { amounts = settlementLineAmounts(expenseDraft); }
    catch (error) { toast({ title: "Importe inválido", description: getErrorMessage(error), variant: "destructive" }); return; }
    const normalized = { ...expenseDraft, cash_amount: String(amounts.cash), other_amount: String(amounts.other) };
    setExpenseLines((current) => editingExpenseId ? current.map(line => line.id === editingExpenseId ? normalized : line) : [...current, normalized]);
    if (!editingExpenseId) setExpensePage(Math.max(1, Math.ceil((visibleExpenseLines.length + 1) / SETTLEMENT_LINES_PAGE_SIZE)));
    setExpenseDialogOpen(false);
  };
  const confirmDeletion = () => {
    if (!pendingDeletion || !editable) return;
    if (pendingDeletion.type === "income") removeIncomeLine(pendingDeletion.id);
    else removeExpenseLine(pendingDeletion.id);
    setPendingDeletion(null);
  };
  const openPrintDialog = () => {
    if (!originalHeaderForm || editorLocked || draftHasChanges || !canView) return;
    setPrintRange(originalHeaderForm.period_from || originalHeaderForm.period_to ? "period" : "all");
    setPrintFrom(originalHeaderForm.period_from);
    setPrintTo(originalHeaderForm.period_to);
    setPrintNote("");
    setPrintOpen(true);
  };

  const printSettlement = () => {
    if (!selectedSettlement || !originalHeaderForm || editorLocked || draftHasChanges || !canView) return;
    const from = printRange === "all" ? "" : printRange === "period" ? originalHeaderForm.period_from : printFrom;
    const to = printRange === "all" ? "" : printRange === "period" ? originalHeaderForm.period_to : printTo;
    if (from && to && from > to) { toast({ title: "Rango inválido", description: "Desde no puede superar Hasta.", variant: "destructive" }); return; }
    setPrintHtml(buildSettlementPrintHtml({
      companyName: currentCompany?.name ?? "Stock Sur",
      companyLogoUrl: companySettings.company_id === companyId ? companySettings.logo_url : null,
      settlementNumber: selectedSettlement.settlement_number,
      status: selectedSettlement.status,
      header: originalHeaderForm,
      createdAt: selectedSettlement.created_at,
      incomeLines: originalIncomeLines.filter((line) => isDateInRange(line.line_date, from, to)),
      expenseLines: originalExpenseLines.filter((line) => isDateInRange(line.line_date, from, to)),
      filterFrom: from,
      filterTo: to,
      printNote,
      preparedByName: originalHeaderForm.prepared_by_name,
      receivedByName: selectedSettlement.received_by_name,
      receivedAt: selectedSettlement.received_at,
    }));
    setPrintOpen(false);
  };

  const renderAccessState = () => {
    if (!currentCompany) {
      return <CompanyAccessNotice description="Necesitas una empresa activa para operar Rendiciones." />;
    }
    if (!canView) {
      return (
        <Card>
          <CardHeader>
            <CardTitle>Sin permiso</CardTitle>
            <CardDescription>Tu rol no tiene permisos para ver rendiciones en esta empresa.</CardDescription>
          </CardHeader>
        </Card>
      );
    }
    return null;
  };

  const accessState = renderAccessState();

  return (
    <AppLayout>
      <PageContainer archetype="analytical" className="page-shell">
        <PageHeader
          eyebrow="Administración"
          title="Rendiciones"
          variant="analytical"
        />

        {accessState ? accessState : (
          <div className="space-y-5">
            <Card>
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div><div className="flex items-center gap-2"><CardTitle>Historial de rendiciones</CardTitle>{settlementsQuery.isSuccess ? <CountBadge>{historyTotal}</CountBadge> : null}</div><CardDescription>Consultá registros sin generar movimientos.</CardDescription></div>
                <div className="flex flex-wrap gap-2">
                  {selectedSettlementId ? <Button type="button" variant="outline" aria-expanded={historyExpanded} aria-controls="settlement-history" onClick={() => setHistoryExpanded(value => !value)}>{historyExpanded ? "Ocultar historial" : "Ver historial"}</Button> : null}
                  {canCreate ? <Button type="button" onClick={createDraft} disabled={!canSwitch || settlementsQuery.isLoading || settlementsQuery.isError}><Plus className="mr-2 h-4 w-4" /> Nueva rendición</Button> : null}
                </div>
              </CardHeader>
              <CardContent id="settlement-history" className="space-y-3" hidden={Boolean(selectedSettlementId && !historyExpanded)}>
                {settlementsQuery.isLoading ? <p role="status" className="text-sm text-muted-foreground">Cargando historial...</p>
                  : settlementsQuery.isError ? <div role="alert" className="space-y-2 text-sm text-destructive">No se pudo cargar el historial. <Button variant="outline" size="sm" onClick={() => void settlementsQuery.refetch()}>Reintentar</Button></div>
                  : historyRows.length === 0 ? <p className="text-sm text-muted-foreground">No hay rendiciones en esta página.</p>
                  : <div className="divide-y rounded-lg border">
                    {historyRows.map(row => <button key={row.id} type="button"
                      onClick={() => { if (canSwitch) { setSelectedSettlementId(row.id); setHistoryExpanded(false); } }}
                      disabled={!canSwitch || row.id === selectedSettlementId}
                      aria-current={row.id === selectedSettlementId ? "true" : undefined}
                      className="flex w-full flex-wrap items-center justify-between gap-3 px-3 py-2.5 text-left text-sm transition-colors hover:bg-muted/60 disabled:cursor-default aria-[current=true]:bg-muted">
                      <span className="min-w-0 flex-1"><span className="block font-medium">{formatSettlementNumber(row.settlement_number)} · {readOnlyDate(row.settlement_date)}</span>
                        <span className="block break-words text-muted-foreground">{row.prepared_by_name || "Responsable sin registrar"}</span></span>
                      <StatusBadge tone={row.status === "RECEIVED" ? "success" : row.status === "SUBMITTED" ? "info" : "default"}>{settlementStatusLabel(row.status)}</StatusBadge>
                      <span className="text-right font-semibold tabular-nums">{currency.format(row.totals.settlement_total)}</span>
                    </button>)}
                  </div>}
                {historyTotal > SETTLEMENT_HISTORY_PAGE_SIZE ? <DataTablePagination page={historyPage}
                  totalPages={Math.ceil(historyTotal / SETTLEMENT_HISTORY_PAGE_SIZE)} totalItems={historyTotal}
                  rangeStart={(historyPage - 1) * SETTLEMENT_HISTORY_PAGE_SIZE + 1}
                  rangeEnd={Math.min(historyPage * SETTLEMENT_HISTORY_PAGE_SIZE, historyTotal)}
                  onPageChange={setHistoryPage} itemLabel="rendiciones" /> : null}
                {!canSwitch && draftHasChanges ? <p className="text-sm text-muted-foreground">Guardá o descartá los cambios antes de abrir otra rendición.</p> : null}
              </CardContent>
            </Card>
            <section className="space-y-5" aria-label="Detalle de la rendicion">
              {editorLoading || createMutation.isPending ? (
                <Card>
                  <CardContent className="p-8 text-center text-sm text-muted-foreground">
                    Preparando ingresos y egresos...
                  </CardContent>
                </Card>
              ) : editorError && !baselineCurrent ? (
                <Card>
                  <CardContent className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
                    {getErrorMessage(editorError, "No se pudo cargar el detalle de la rendición.")} <Button variant="outline" size="sm" onClick={() => void detailQuery.refetch()}>Reintentar detalle</Button>
                  </CardContent>
                </Card>
              ) : !selectedSettlement ? (
                <Card>
                  <CardContent className="p-8 text-center text-sm text-muted-foreground">
                    Elegí una rendición del historial o creá un nuevo borrador.
                  </CardContent>
                </Card>
              ) : (
                <>
                  <Card>
                    <CardHeader className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                      <div><div className="flex flex-wrap items-center gap-2"><CardTitle>{formatSettlementNumber(selectedSettlement.settlement_number)} · Datos de la rendición</CardTitle>
                        <StatusBadge tone={selectedSettlement.status === "RECEIVED" ? "success" : selectedSettlement.status === "SUBMITTED" ? "info" : "default"}>{settlementStatusLabel(selectedSettlement.status)}</StatusBadge></div>
                        <CardDescription>{selectedSettlement.status === "DRAFT" ? "Los cambios válidos se guardan automáticamente; verificá el estado antes de presentar." : "Registro de solo lectura."}</CardDescription>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {canEditSelectedDraft && draftHasChanges ? <>
                          <Button type="button" variant="outline" disabled={editorLocked} onClick={requestSave}>Guardar borrador</Button>
                          <Button type="button" variant="ghost" disabled={mutationPending || detailQuery.isFetching} onClick={() => setDiscardOpen(true)}>Descartar cambios y recargar</Button>
                        </> : null}
                        {selectedSettlement.status === "DRAFT" && canSubmit ? <Button type="button" onClick={() => setWorkflowAction("submit")} disabled={editorLocked || draftHasChanges}>Presentar</Button> : null}
                        {selectedSettlement.status === "SUBMITTED" && canReceive ? <Button type="button" onClick={() => { setReceivedByName(currentUserName); setWorkflowAction("receive"); }} disabled={editorLocked}>Recibir</Button> : null}
                        {selectedSettlement.status !== "CANCELLED" && canCancel ? <Button type="button" variant="outline" onClick={() => setWorkflowAction("cancel")} disabled={editorLocked || draftHasChanges}>Anular</Button> : null}
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      {editorError ? <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">No se pudo actualizar el detalle. Los cambios locales se conservan. <Button variant="outline" size="sm" onClick={() => void detailQuery.refetch()}>Reintentar detalle</Button></div> : null}
                      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        <div className="space-y-1"><Label htmlFor="settlement-date">Fecha de rendición</Label><Input id="settlement-date" type="date" value={headerForm.settlement_date} disabled={!editable} onChange={e => setHeaderForm(form => ({ ...form, settlement_date: e.target.value }))} /></div>
                        <div className="space-y-1"><Label htmlFor="settlement-from">Período desde</Label><Input id="settlement-from" type="date" value={headerForm.period_from} disabled={!editable} onChange={e => setHeaderForm(form => ({ ...form, period_from: e.target.value }))} /></div>
                        <div className="space-y-1"><Label htmlFor="settlement-to">Período hasta</Label><Input id="settlement-to" type="date" value={headerForm.period_to} disabled={!editable} onChange={e => setHeaderForm(form => ({ ...form, period_to: e.target.value }))} /></div>
                        <div className="space-y-1"><Label htmlFor="settlement-preparer">Preparado por</Label><Input id="settlement-preparer" value={headerForm.prepared_by_name} disabled={!editable} onChange={e => setHeaderForm(form => ({ ...form, prepared_by_name: e.target.value }))} /></div>
                      </div>
                      <div className="space-y-1"><Label htmlFor="settlement-notes">Observaciones</Label><Textarea id="settlement-notes" rows={2} value={headerForm.notes} disabled={!editable} onChange={e => setHeaderForm(form => ({ ...form, notes: e.target.value }))} /></div>
                      {selectedSettlement.received_by_name ? <p className="text-sm text-muted-foreground">Recibido por {selectedSettlement.received_by_name} · {readOnlyDate(selectedSettlement.received_at?.slice(0, 10))}</p> : null}
                      {saveMutation.isError && draftHasChanges ? <p role="alert" className="text-sm text-destructive">Hay cambios sin confirmar. {getErrorMessage(saveMutation.error)} No se descartaron los datos ingresados.</p>
                        : draftHasChanges && !saveMutation.isPending ? <p role="status" className="text-sm text-muted-foreground">Cambios pendientes de guardar</p> : null}
                    </CardContent>
                  </Card>
                  <MetricGrid columns={3}>
                    <MetricCard label="Ingresos" value={displayedTotals.income_total} helper={`Efectivo ${currency.format(displayedTotals.income_cash_total)}`} />
                    <MetricCard label="Egresos" value={displayedTotals.expense_total} helper={`Efectivo ${currency.format(displayedTotals.expense_cash_total)}`} tone="warning" />
                    <MetricCard label="Total a rendir" value={displayedTotals.settlement_total} helper={filterFrom || filterTo ? "Total de las fechas visibles" : "Ingresos menos egresos"} tone={displayedTotals.settlement_total < 0 ? "danger" : "success"} />
                  </MetricGrid>

                  <FilterToolbar className="flex flex-col gap-3 lg:flex-row lg:items-end">
                    <Button type="button" variant="outline" onClick={openPrintDialog} disabled={editorLocked || draftHasChanges}>
                      <Printer className="mr-2 h-4 w-4" /> Imprimir
                    </Button>
                    {saveMutation.isPending ? <p className="text-sm text-muted-foreground">Guardando cambios...</p> : null}
                    <div className="space-y-2">
                      <Label htmlFor="lines-filter-from">Mostrar desde</Label>
                      <Input id="lines-filter-from" type="date" value={filterFrom} onChange={(event) => { setFilterFrom(event.target.value); setIncomePage(1); setExpensePage(1); }} className="md:w-44" disabled={editorLocked} />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="lines-filter-to">Mostrar hasta</Label>
                      <Input id="lines-filter-to" type="date" value={filterTo} onChange={(event) => { setFilterTo(event.target.value); setIncomePage(1); setExpensePage(1); }} className="md:w-44" disabled={editorLocked} />
                    </div>
                    <Button type="button" variant="ghost" onClick={() => { setFilterFrom(""); setFilterTo(""); setIncomePage(1); setExpensePage(1); }} disabled={editorLocked || (!filterFrom && !filterTo)}>
                      <X className="mr-2 h-4 w-4" /> Limpiar filtro
                    </Button>
                    <p className="text-sm text-muted-foreground md:ml-auto">
                      {visibleIncomeLines.length} ingresos y {visibleExpenseLines.length} egresos visibles
                    </p>
                  </FilterToolbar>

                  <Card>
                    <CardHeader className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                      <div>
                        <div className="flex items-center gap-2">
                          <CardTitle id="settlement-income-title">Ingresos</CardTitle>
                          <CountBadge>{visibleIncomeLines.length}</CountBadge>
                        </div>
                      </div>
                      {canEditSelectedDraft ? (
                        <Button type="button" onClick={openIncomeDialog} disabled={!editable}>
                          <Plus className="mr-2 h-4 w-4" /> Nuevo ingreso
                        </Button>
                      ) : null}
                    </CardHeader>
                    <CardContent className="min-w-0 p-0">
                      <div className="min-w-0">
                        <Table tableId="settlement-income" pattern="ledger" data-density="compact" aria-labelledby="settlement-income-title">
                          <TableHeader>
                            <TableRow>
                              <TableHead>Fecha de cobro</TableHead>
                              <TableHead>OT n.º</TableHead>
                              <TableHead>Recibo n.º</TableHead>
                              <TableHead>Presupuesto</TableHead>
                              <TableHead>Cliente</TableHead>
                              <TableHead>Concepto de pago</TableHead>
                              <TableHead className="text-right">Efectivo</TableHead>
                              <TableHead className="text-right">Transferencia / tarjeta / cheque</TableHead>
                              <TableHead>Tipo</TableHead>
                              <TableHead className="text-right">Total</TableHead>
                              <TableHead className="text-right">Acciones</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {visibleIncomeLines.length === 0 ? (
                              <TableEmptyState colSpan={11} title="Sin ingresos cargados" />
                            ) : incomePagination.pagedItems.map((line) => (
                              <TableRow key={line.id}>
                                <TableCell>{readOnlyDate(line.line_date)}</TableCell>
                                <TableCell>{line.work_order || "-"}</TableCell>
                                <TableCell>{line.receipt || "-"}</TableCell>
                                <TableCell>{line.quote || "-"}</TableCell>
                                <TableCell>{line.customer_name}</TableCell>
                                <TableCell>{line.concept}</TableCell>
                                <TableCell className="text-right tabular-nums">{currency.format(settlementLineAmounts(line).cash)}</TableCell>
                                <TableCell className="text-right tabular-nums">{currency.format(settlementLineAmounts(line).other)}</TableCell>
                                <TableCell>{line.income_type || "-"}</TableCell>
                                <TableCell className="text-right font-medium tabular-nums">{currency.format(editableLineTotal(line))}</TableCell>
                                <TableCell className="text-right">
                                  {editable ? (
                                    <RowActions><RowActionButton tone="edit" label="Editar ingreso" onClick={() => editIncome(line)}><Pencil className="h-4 w-4" /></RowActionButton><RowActionButton tone="danger" label="Eliminar ingreso" onClick={() => setPendingDeletion({ type: "income", id: line.id })} disabled={!editable}>
                                      <Trash2 className="h-4 w-4" />
                                    </RowActionButton></RowActions>
                                  ) : null}
                                </TableCell>
                              </TableRow>
                            ))}
                            <TableRow className="bg-muted/40 font-semibold">
                              <TableCell colSpan={6}>Subtotal ingresos</TableCell>
                              <TableCell className="text-right tabular-nums">{currency.format(displayedTotals.income_cash_total)}</TableCell>
                              <TableCell className="text-right tabular-nums">{currency.format(displayedTotals.income_other_total)}</TableCell>
                              <TableCell />
                              <TableCell className="text-right tabular-nums">{currency.format(displayedTotals.income_total)}</TableCell>
                              <TableCell>{visibleIncomeLines.length} filas</TableCell>
                            </TableRow>
                          </TableBody>
                        </Table>
                      </div>
                      <div className="mt-3">
                        <DataTablePagination
                          page={incomePagination.page}
                          totalPages={incomePagination.totalPages}
                          totalItems={visibleIncomeLines.length}
                          rangeStart={incomePagination.rangeStart}
                          rangeEnd={incomePagination.rangeEnd}
                          onPageChange={setIncomePage}
                          itemLabel="ingresos"
                        />
                      </div>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                      <div>
                        <div className="flex items-center gap-2">
                          <CardTitle id="settlement-expense-title">Egresos</CardTitle>
                          <CountBadge>{visibleExpenseLines.length}</CountBadge>
                        </div>
                      </div>
                      {canEditSelectedDraft ? (
                        <Button type="button" onClick={openExpenseDialog} disabled={!editable}>
                          <Plus className="mr-2 h-4 w-4" /> Nuevo egreso
                        </Button>
                      ) : null}
                    </CardHeader>
                    <CardContent className="min-w-0 p-0">
                      <div className="min-w-0">
                        <Table tableId="settlement-expenses" pattern="ledger" data-density="compact" aria-labelledby="settlement-expense-title">
                          <TableHeader>
                            <TableRow>
                              <TableHead>Fecha</TableHead>
                              <TableHead>Factura n.º</TableHead>
                              <TableHead>Proveedor</TableHead>
                              <TableHead>Detalle</TableHead>
                              <TableHead>O/C</TableHead>
                              <TableHead className="text-right">Efectivo</TableHead>
                              <TableHead className="text-right">Otros medios</TableHead>
                              <TableHead className="text-right">Total</TableHead>
                              <TableHead className="text-right">Acciones</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {visibleExpenseLines.length === 0 ? (
                              <TableEmptyState colSpan={9} title="Sin egresos cargados" />
                            ) : expensePagination.pagedItems.map((line) => (
                              <TableRow key={line.id}>
                                <TableCell>{readOnlyDate(line.line_date)}</TableCell>
                                <TableCell>{line.receipt || "-"}</TableCell>
                                <TableCell>{line.supplier_name || "-"}</TableCell>
                                <TableCell>{line.detail}</TableCell>
                                <TableCell>{line.purchase_order || "-"}</TableCell>
                                <TableCell className="text-right tabular-nums">{currency.format(settlementLineAmounts(line).cash)}</TableCell>
                                <TableCell className="text-right tabular-nums">{currency.format(settlementLineAmounts(line).other)}</TableCell>
                                <TableCell className="text-right font-medium tabular-nums">{currency.format(editableLineTotal(line))}</TableCell>
                                <TableCell className="text-right">
                                  {editable ? (
                                    <RowActions><RowActionButton tone="edit" label="Editar egreso" onClick={() => editExpense(line)}><Pencil className="h-4 w-4" /></RowActionButton><RowActionButton tone="danger" label="Eliminar egreso" onClick={() => setPendingDeletion({ type: "expense", id: line.id })} disabled={!editable}>
                                      <Trash2 className="h-4 w-4" />
                                    </RowActionButton></RowActions>
                                  ) : null}
                                </TableCell>
                              </TableRow>
                            ))}
                            <TableRow className="bg-muted/40 font-semibold">
                              <TableCell colSpan={5}>Subtotal egresos</TableCell>
                              <TableCell className="text-right tabular-nums">{currency.format(displayedTotals.expense_cash_total)}</TableCell>
                              <TableCell className="text-right tabular-nums">{currency.format(displayedTotals.expense_other_total)}</TableCell>
                              <TableCell className="text-right tabular-nums">{currency.format(displayedTotals.expense_total)}</TableCell>
                              <TableCell>{visibleExpenseLines.length} filas</TableCell>
                            </TableRow>
                          </TableBody>
                        </Table>
                      </div>
                      <div className="mt-3">
                        <DataTablePagination
                          page={expensePagination.page}
                          totalPages={expensePagination.totalPages}
                          totalItems={visibleExpenseLines.length}
                          rangeStart={expensePagination.rangeStart}
                          rangeEnd={expensePagination.rangeEnd}
                          onPageChange={setExpensePage}
                          itemLabel="egresos"
                        />
                      </div>
                    </CardContent>
                  </Card>

                </>
              )}
            </section>
          </div>
        )}
      </PageContainer>

      {printHtml && baselineCurrent && canView ? <SettlementPrintPreview html={printHtml} onClose={() => setPrintHtml(null)} /> : null}
      <Dialog open={Boolean(workflowAction)} onOpenChange={open => { if (!open && !workflowMutation.isPending) setWorkflowAction(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{workflowAction === "submit" ? "Presentar rendición" : workflowAction === "receive" ? "Recibir rendición" : "Anular rendición"}</DialogTitle>
            <DialogDescription>{workflowAction === "submit" ? "Se asignará un número y el registro quedará de solo lectura." : workflowAction === "receive" ? "Confirmá quién recibió el registro presentado." : "La rendición quedará anulada y seguirá disponible en el historial."}</DialogDescription></DialogHeader>
          {workflowAction === "receive" ? <div className="space-y-2"><Label htmlFor="settlement-receiver">Recibido por</Label><Input id="settlement-receiver" value={receivedByName} onChange={e => setReceivedByName(e.target.value)} disabled={workflowMutation.isPending} /></div> : null}
          {workflowMutation.isError ? <p role="alert" className="text-sm text-destructive">{getErrorMessage(workflowMutation.error)} Revisá el detalle antes de volver a confirmar.</p> : null}
          <DialogFooter><Button type="button" variant="outline" disabled={workflowMutation.isPending} onClick={() => setWorkflowAction(null)}>Cancelar</Button>
            <Button type="button" disabled={editorLocked || draftHasChanges || !workflowAction || (workflowAction === "receive" && !receivedByName.trim())} onClick={() => { if (workflowAction && !workflowLock.current) { workflowLock.current = true; workflowMutation.mutate(workflowAction); } }}>Confirmar</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={printOpen} onOpenChange={setPrintOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Imprimir rendición</DialogTitle>
            <DialogDescription>Elegí qué fechas incluir. La impresión usa únicamente información guardada.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="print-range">Período a imprimir</Label>
              <Select value={printRange} onValueChange={(value: "all" | "period" | "custom") => setPrintRange(value)}>
                <SelectTrigger id="print-range"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todas las fechas</SelectItem>
                  <SelectItem value="period">Período de la rendición</SelectItem>
                  <SelectItem value="custom">Fecha o rango personalizado</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {printRange === "period" ? (
              <p className="rounded-md border bg-muted/30 p-3 text-sm">
                {originalHeaderForm?.period_from ? formatBusinessDate(originalHeaderForm.period_from) : "Inicio"} a {originalHeaderForm?.period_to ? formatBusinessDate(originalHeaderForm.period_to) : "fin"}
              </p>
            ) : null}
            {printRange === "custom" ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="print-from">Desde</Label>
                  <Input id="print-from" type="date" value={printFrom} onChange={(event) => setPrintFrom(event.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="print-to">Hasta</Label>
                  <Input id="print-to" type="date" value={printTo} onChange={(event) => setPrintTo(event.target.value)} />
                </div>
              </div>
            ) : null}
            <div className="space-y-2">
              <Label htmlFor="print-note">Nota para la hoja impresa</Label>
              <Textarea
                id="print-note"
                value={printNote}
                onChange={(event) => setPrintNote(event.target.value)}
                placeholder="Observaciones que deben aparecer en la impresión"
                rows={4}
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setPrintOpen(false)}>Cancelar</Button>
            <Button type="button" onClick={printSettlement}>
              <Printer className="mr-2 h-4 w-4" /> Abrir impresión
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={incomeDialogOpen} onOpenChange={setIncomeDialogOpen}>
        <DialogContent aria-describedby={undefined} className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>{editingIncomeId ? "Editar ingreso" : "Nuevo ingreso"}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-2"><Label>Fecha cobro *</Label><Input aria-label="Fecha cobro ingreso" type="date" value={incomeDraft.line_date} onChange={(event) => setIncomeDraft((line) => ({ ...line, line_date: event.target.value }))} /></div>
            <div className="space-y-2"><Label>OT N°</Label><Input aria-label="OT ingreso" value={incomeDraft.work_order} onChange={(event) => setIncomeDraft((line) => ({ ...line, work_order: event.target.value }))} /></div>
            <div className="space-y-2"><Label>Recibo N°</Label><Input aria-label="Recibo ingreso" value={incomeDraft.receipt} onChange={(event) => setIncomeDraft((line) => ({ ...line, receipt: event.target.value }))} /></div>
            <div className="space-y-2"><Label>Presupuesto</Label><Input aria-label="Presupuesto ingreso" value={incomeDraft.quote} onChange={(event) => setIncomeDraft((line) => ({ ...line, quote: event.target.value }))} /></div>
            <div className="space-y-2"><Label>Cliente *</Label><Input aria-label="Cliente ingreso" value={incomeDraft.customer_name} onChange={(event) => setIncomeDraft((line) => ({ ...line, customer_name: event.target.value }))} /></div>
            <div className="space-y-2 sm:col-span-2"><Label>Concepto pago *</Label><Input aria-label="Concepto pago ingreso" value={incomeDraft.concept} onChange={(event) => setIncomeDraft((line) => ({ ...line, concept: event.target.value }))} /></div>
            <div className="space-y-2"><Label>Efectivo *</Label>{moneyInput(incomeDraft.cash_amount, (value) => setIncomeDraft((line) => ({ ...line, cash_amount: value })), false, true, "Efectivo ingreso")}</div>
            <div className="space-y-2"><Label>Transf/Tarj/Cheq</Label>{moneyInput(incomeDraft.other_amount, (value) => setIncomeDraft((line) => ({ ...line, other_amount: value })), false, false, "Otros medios ingreso")}</div>
            <div className="space-y-2"><Label>Tipo</Label><Input aria-label="Tipo ingreso" value={incomeDraft.income_type} onChange={(event) => setIncomeDraft((line) => ({ ...line, income_type: event.target.value }))} /></div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setIncomeDialogOpen(false)}>Cancelar</Button>
            <Button type="button" onClick={addIncomeLine} disabled={!editable}>{editingIncomeId ? "Guardar cambios" : "Agregar ingreso"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={expenseDialogOpen} onOpenChange={setExpenseDialogOpen}>
        <DialogContent aria-describedby={undefined} className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editingExpenseId ? "Editar egreso" : "Nuevo egreso"}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2"><Label>Fecha *</Label><Input aria-label="Fecha egreso" type="date" value={expenseDraft.line_date} onChange={(event) => setExpenseDraft((line) => ({ ...line, line_date: event.target.value }))} /></div>
            <div className="space-y-2"><Label>FC N°</Label><Input aria-label="FC egreso" value={expenseDraft.receipt} onChange={(event) => setExpenseDraft((line) => ({ ...line, receipt: event.target.value }))} /></div>
            <div className="space-y-2"><Label>Proveedor</Label>{editingExpenseId && expenseDraft.supplier_name && <p className="text-xs text-muted-foreground">Proveedor actual: {expenseDraft.supplier_name}</p>}<SupplierSelect key={companyId} companyId={companyId ?? ""} value={expenseSupplierId} onChange={(id, name) => { setExpenseSupplierId(id); setExpenseDraft((line) => ({ ...line, supplier_name: name })); }} /></div>
            <div className="space-y-2"><Label>O/C</Label><Input aria-label="OC egreso" value={expenseDraft.purchase_order} onChange={(event) => setExpenseDraft((line) => ({ ...line, purchase_order: event.target.value }))} /></div>
            <div className="space-y-2 sm:col-span-2"><Label>Detalle *</Label><Input aria-label="Detalle egreso" value={expenseDraft.detail} onChange={(event) => setExpenseDraft((line) => ({ ...line, detail: event.target.value }))} /></div>
            <div className="space-y-2"><Label>Efectivo *</Label>{moneyInput(expenseDraft.cash_amount, (value) => setExpenseDraft((line) => ({ ...line, cash_amount: value })), false, true, "Efectivo egreso")}</div>
            <div className="space-y-2"><Label>Otros medios</Label>{moneyInput(expenseDraft.other_amount, (value) => setExpenseDraft((line) => ({ ...line, other_amount: value })), false, false, "Otros medios egreso")}</div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setExpenseDialogOpen(false)}>Cancelar</Button>
            <Button type="button" onClick={addExpenseLine} disabled={!editable}>{editingExpenseId ? "Guardar cambios" : "Agregar egreso"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={discardOpen} onOpenChange={setDiscardOpen}>
        <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>¿Descartar cambios locales?</AlertDialogTitle><AlertDialogDescription>Se recargará la rendición guardada. Los cambios no confirmados en pantalla se perderán.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Seguir editando</AlertDialogCancel><AlertDialogAction onClick={async () => {
            const current = await detailQuery.refetch();
            if (current.data && !current.isError && current.data.settlement.id === scopeRef.current.selectedSettlementId && current.data.settlement.company_id === scopeRef.current.companyId) {
              adoptSnapshot(current.data); saveMutation.reset();
            }
          }}>Descartar y recargar</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={Boolean(pendingDeletion)} onOpenChange={(open) => { if (!open) setPendingDeletion(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminar fila</AlertDialogTitle>
            <AlertDialogDescription>Esta fila se quitará de la rendición. El cambio se guardará automáticamente.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDeletion}>Eliminar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppLayout>
  );
}
