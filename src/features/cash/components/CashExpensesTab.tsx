import { useNavigationRisk } from "@/hooks/use-navigation-risk";
import { useEffect, useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Ban, NotebookText, Plus, ReceiptText } from "lucide-react";
import { DataTable } from "@/components/data-table/DataTable";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AmountDisplay, MetricCard, MoneyCell, PrimaryCell, StatusBadge } from "@/components/common/VisualSystem";
import { RowActionButton, RowActions } from "@/components/common/RowActions";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { EntityDialog } from "@/components/common/EntityDialog";
import { ConfirmDeleteDialog } from "@/components/common/ConfirmDeleteDialog";
import { formatBusinessDate, formatMoney } from "@/lib/formatters";
import {
  CASH_EXPENSE_CATEGORIES,
  CASH_EXPENSE_CATEGORY_LABEL,
  CASH_EXPENSE_KIND_LABEL,
} from "../constants";
import type { CashExpenseCategory, CashExpenseFormState, CashExpenseKind, CashExpenseRow } from "../types";
import { ExpenseFilterBar } from "./CashViewFilters";
import { EMPTY_EXPENSE_FILTERS, filterCashExpenses, formatCashTime } from "../lib/view-filters";
import { usePaginationSlice } from "@/hooks/use-pagination-slice";
import { DataTablePagination } from "@/components/data-table/DataTablePagination";
import { buildCashExpenseSummary, parseCashExpenseAmount, validateCashExpenseForm } from "../utils";

type CashExpensesTabProps = {
  readOnly?: boolean;
  showCreateButton?: boolean;
  expectedCash?: number;
  cashBeforeExpenses?: number;
  closureCut?: string;
  expenses: CashExpenseRow[];
  expensesLoading: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDiscard: () => void;
  form: CashExpenseFormState;
  onFormChange: (form: CashExpenseFormState) => void;
  onSubmit: () => void;
  pendingAttempt?: boolean;
  canVerifyAttempt?: boolean;
  onVerifyAttempt?: () => void;
  onRetryAttempt?: () => void;
  onCancelExpense: (expenseId: string) => void;
  canCreateExpense: boolean;
  canCancelExpense: (expense: CashExpenseRow) => boolean;
  createPending: boolean;
  cancelPending: boolean;
  hasClosedClosureForDay: boolean;
};

export function CashExpensesTab({
  readOnly = false, showCreateButton = true, expectedCash, cashBeforeExpenses, closureCut,
  expenses,
  expensesLoading,
  open,
  onOpenChange,
  onDiscard,
  form,
  onFormChange,
  onSubmit,
  pendingAttempt = false, canVerifyAttempt = false, onVerifyAttempt, onRetryAttempt,
  onCancelExpense,
  canCreateExpense,
  canCancelExpense,
  createPending,
  cancelPending,
  hasClosedClosureForDay,
}: CashExpensesTabProps) {
  const summary = buildCashExpenseSummary(expenses);
  const [filters,setFilters] = useState(EMPTY_EXPENSE_FILTERS);
  const [page,setPage] = useState(1);
  const [detail,setDetail] = useState<CashExpenseRow | null>(null);
  const visible = filterCashExpenses(expenses,filters);
  const visibleSummary = buildCashExpenseSummary(visible);
  const pagination = usePaginationSlice({items:visible,page,pageSize:10});
  const currentDetail = detail ? expenses.find(expense => expense.id === detail.id) ?? null : null;
  const [discardOpen, setDiscardOpen] = useState(false);
  const [attempted, setAttempted] = useState(false);
  useEffect(()=>{if(!open)setAttempted(false)},[open]);
  const dirty = !!(form.description || form.amount || form.notes || form.receiptReference ||
    form.hasReceipt || form.category !== "OTROS" || form.expenseKind !== "CAJA");
  useNavigationRisk({ dirty: open && dirty && !pendingAttempt, busy: open && createPending, protectReload: true });
  const editBlocked = pendingAttempt || hasClosedClosureForDay || createPending || !canCreateExpense;
  const validationError = validateCashExpenseForm(form);
  const amount = parseCashExpenseAmount(form.amount);
  const requestClose = () => {
    if (createPending) return;
    if (pendingAttempt) { onOpenChange(false); return; }
    if (dirty) {
      setDiscardOpen(true);
      return;
    }
    setAttempted(false);
    onOpenChange(false);
  };

  const columns = useMemo<ColumnDef<CashExpenseRow, unknown>[]>(() => [
    {
      accessorKey: "spent_at",
      header: () => "Hora",
      cell: ({ row }) => <span className="whitespace-nowrap font-mono text-xs">{formatCashTime(row.original.spent_at)}</span>,
    },
    {
      accessorKey: "category",
      header: () => "Categoría",
      cell: ({ row }) => CASH_EXPENSE_CATEGORY_LABEL[row.original.category],
    },
    {
      accessorKey: "description",
      header: () => "Descripción",
      cell: ({ row }) => (
        <PrimaryCell
          title={row.original.description}
          metadata={row.original.cancelled_at ? "Anulado" : row.original.notes}
        />
      ),
    },
    {
      accessorKey: "expense_kind",
      header: () => "Medio",
      cell: ({ row }) => (
        <StatusBadge tone={"muted"}>
          {CASH_EXPENSE_KIND_LABEL[row.original.expense_kind]}
        </StatusBadge>
      ),
    },
    {
      id: "receipt",
      header: () => "Comprobante",
      cell: ({ row }) => row.original.has_receipt ? (
        <span className="inline-flex items-center gap-1"><ReceiptText className="h-3.5 w-3.5" />{row.original.receipt_reference ?? "Sí"}</span>
      ) : "No",
    },
    {
      accessorKey: "amount_total",
      header: () => <div className="text-right">Monto</div>,
      cell: ({ row }) => <MoneyCell value={Number(row.original.amount_total)} className={row.original.cancelled_at ? "text-muted-foreground line-through" : undefined} />,
    },
    {id:"status",header:"Estado",cell:({row})=><StatusBadge tone={row.original.cancelled_at?"muted":"success"}>{row.original.cancelled_at?"Anulado":"Registrado"}</StatusBadge>},
    {
      id: "actions",
      header: () => <div className="text-right">Acciones</div>,
      cell: ({ row }) => (
        <RowActions>
          <RowActionButton label="Ver detalle" tone="view" onClick={()=>setDetail(row.original)}><NotebookText className="h-4 w-4"/></RowActionButton>
          {!readOnly && !row.original.cancelled_at && canCancelExpense(row.original) && <RowActionButton
            label="Anular gasto"
            tone="danger"
            onClick={() => onCancelExpense(row.original.id)}
            disabled={cancelPending || !canCancelExpense(row.original)}
          >
            <Ban className="h-4 w-4" />
          </RowActionButton>}
        </RowActions>
      ),
    },
  ], [readOnly, cancelPending, canCancelExpense, onCancelExpense]);

  const setField = <K extends keyof CashExpenseFormState>(field: K, value: CashExpenseFormState[K]) => {
    onFormChange({ ...form, [field]: value });
  };

  return (
    <div className="space-y-4">
      <EntityDialog
        open={open}
        mobileFullScreen busy={createPending}
        onOpenChange={(next) => next ? onOpenChange(true) : requestClose()}
        title="Registrar gasto"
        description={`Fecha operativa: ${formatBusinessDate(form.businessDate)}. Los gastos de efectivo reducen el importe a rendir.`}
        footer={<>
          <Button type="button" variant="outline" disabled={createPending} onClick={requestClose}>{pendingAttempt ? "Cerrar" : "Cancelar"}</Button>
          {pendingAttempt ? <>
            <Button type="button" variant="outline" disabled={createPending || !canVerifyAttempt} onClick={onVerifyAttempt}>Verificar gasto</Button>
            <Button type="button" disabled={createPending || !canCreateExpense || hasClosedClosureForDay} onClick={onRetryAttempt}>{createPending ? "Comprobando..." : "Reintentar misma solicitud"}</Button>
          </> : <Button data-ux-control="cash.expense" type="submit" form="cash-expense-form" disabled={createPending || !canCreateExpense || hasClosedClosureForDay}>
            {createPending ? "Guardando..." : "Guardar gasto"}
          </Button>}
        </>}
      >
          <form
            id="cash-expense-form"
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              setAttempted(true);
              if (editBlocked || validationError) return;
              onSubmit();
            }}
          >
            {pendingAttempt && <div role="alert" className="rounded-lg border border-warning/30 bg-warning/5 p-3 text-sm"><p className="font-semibold">La confirmación del gasto está pendiente.</p><p>Se conservaron los mismos datos e identificador. Verificá si quedó registrado o reintentá la misma solicitud; no se creará un duplicado.</p></div>}
            <div className="space-y-2">
              <Label htmlFor="expense-category">Categoría</Label>
              <Select
                value={form.category}
                onValueChange={(value) => setField("category", value as CashExpenseCategory)}
                disabled={editBlocked}
              >
                <SelectTrigger id="expense-category">
                  <SelectValue placeholder="Seleccionar categoría" />
                </SelectTrigger>
                <SelectContent>
                  {CASH_EXPENSE_CATEGORIES.map((category) => (
                    <SelectItem key={category} value={category}>
                      {CASH_EXPENSE_CATEGORY_LABEL[category]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="expense-description">Descripción</Label>
              <Input
                id="expense-description"
                value={form.description}
                onChange={(event) => setField("description", event.target.value)}
                placeholder="Ej: bolsas, comida, envio"
                disabled={editBlocked}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="expense-amount">Monto</Label>
                <Input
                  id="expense-amount"
                  inputMode="decimal"
                  value={form.amount}
                  onChange={(event) => setField("amount", event.target.value)}
                  placeholder="0,00"
                  disabled={editBlocked}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="expense-kind">Impacto</Label>
                <Select
                  value={form.expenseKind}
                  onValueChange={(value) => setField("expenseKind", value as CashExpenseKind)}
                  disabled={editBlocked}
                >
                  <SelectTrigger id="expense-kind">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="CAJA">{CASH_EXPENSE_KIND_LABEL.CAJA}</SelectItem>
                    <SelectItem value="CUENTA_CORRIENTE">{CASH_EXPENSE_KIND_LABEL.CUENTA_CORRIENTE}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex items-center gap-2 rounded-xl border border-border/60 p-3">
              <Checkbox
                id="expense-has-receipt"
                checked={form.hasReceipt}
                onCheckedChange={(checked) => setField("hasReceipt", checked === true)}
                disabled={editBlocked}
              />
              <Label htmlFor="expense-has-receipt" className="cursor-pointer">Tiene comprobante</Label>
            </div>

            <div className="space-y-2">
              <Label htmlFor="expense-receipt">Referencia de comprobante</Label>
              <Input
                id="expense-receipt"
                value={form.receiptReference}
                onChange={(event) => setField("receiptReference", event.target.value)}
                placeholder="Ticket, factura o nota interna"
                disabled={!form.hasReceipt || editBlocked}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="expense-notes">Notas</Label>
              <Textarea
                id="expense-notes"
                rows={3}
                value={form.notes}
                onChange={(event) => setField("notes", event.target.value)}
                disabled={editBlocked}
              />
            </div>

            {hasClosedClosureForDay ? (
              <p className="rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-sm text-warning">
                La caja de esta fecha está cerrada. No se pueden registrar gastos nuevos; podés verificar una solicitud previa.
              </p>
            ) : null}

            <div className="rounded-xl border bg-muted/20 p-3 text-sm">
              <p className="font-medium">Impacto en el efectivo a rendir</p>
              <AmountDisplay value={Number.isFinite(amount) && amount > 0 && form.expenseKind === "CAJA" ? -amount : 0} size="sm" />
              <p className="text-muted-foreground">{form.expenseKind === "CAJA" ? "Se descuenta del efectivo de la jornada." : "No altera el conteo físico de efectivo."}</p>
            </div>
            {attempted && validationError && <p role="alert" className="text-sm text-destructive">{validationError}</p>}
          </form>
      </EntityDialog>
      <ConfirmDeleteDialog
        open={discardOpen}
        onOpenChange={setDiscardOpen}
        title="¿Descartar gasto sin guardar?"
        description="Los datos ingresados en este formulario se perderán."
        confirmLabel="Descartar"
        cancelLabel="Seguir editando"
        onConfirm={() => { onDiscard(); setAttempted(false); onOpenChange(false); }}
      />

      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <MetricCard label="Total gastos de la jornada" value={summary.total} helper={`${expenses.length} registros incluyendo anulados`}/>
        <MetricCard label="Gastos en efectivo" value={summary.cash} tone="danger" helper="Reducen efectivo a rendir"/>
        <MetricCard label="Gastos fuera de caja" value={summary.nonCash} helper="No reducen efectivo a rendir"/>
        {expectedCash!=null&&<MetricCard label={closureCut?"Efectivo al corte":"Efectivo esperado"} value={expectedCash} tone="success" helper={closureCut?`Corte ${closureCut}`:"Neto después de gastos"}/>}
      </div>
      <Card className="min-w-0 border-border/70 shadow-none">
        <CardHeader className="flex flex-wrap gap-2 pb-3"><div><CardTitle>Gastos del día</CardTitle><p className="text-xs text-muted-foreground">{visible.length} visibles de {expenses.length} gastos · Neto visible: {formatMoney(visibleSummary.total)} (sin anulados ni efecto de paginación).</p></div>
          {showCreateButton&&!readOnly&&<Button data-ux-control="cash.new-expense" onClick={()=>{setAttempted(false);onOpenChange(true);}} disabled={expensesLoading||!canCreateExpense||hasClosedClosureForDay||createPending||pendingAttempt}><Plus className="mr-2 size-4"/>Registrar gasto</Button>}
        </CardHeader>
        <ExpenseFilterBar filters={filters} onChange={f=>{setFilters(f);setPage(1);}}/>
        <CardContent className="p-0">
          <DataTable tableId="cash-expenses-list" pattern="list" mobile={{primary:"description",labels:{"spent_at":"Hora","category":"Categoría","expense_kind":"Medio","receipt":"Comprobante","amount_total":"Monto",status:"Estado"}}} columns={columns} data={pagination.pagedItems} isLoading={expensesLoading} loadingMessage="Cargando gastos..." emptyMessage={expenses.length?"No hay gastos con estos filtros.":"Todavía no hay gastos cargados para esta fecha."}/>
          {visible.length>0&&<DataTablePagination page={pagination.page} totalPages={pagination.totalPages} totalItems={visible.length} rangeStart={pagination.rangeStart} rangeEnd={pagination.rangeEnd} onPageChange={setPage} itemLabel="gastos"/>}
        </CardContent>
      </Card>
      {cashBeforeExpenses!=null&&expectedCash!=null&&!closureCut&&<Card className="p-4 shadow-none"><h3 className="font-semibold">Impacto en efectivo</h3><dl className="divide-y text-sm">{[["Ingresos en efectivo",cashBeforeExpenses],["Gastos en efectivo",-summary.cash],["Efectivo esperado",expectedCash]].map(([label,value])=><div key={label} className="flex flex-wrap items-center justify-between gap-2 py-2"><dt>{label}</dt><dd className="font-semibold tabular-nums">{formatMoney(Number(value))}</dd></div>)}</dl></Card>}
      {currentDetail&&<EntityDialog open onOpenChange={next=>{if(!next)setDetail(null)}} title="Detalle del gasto" description={`${formatBusinessDate(currentDetail.business_date)} · ${formatCashTime(currentDetail.spent_at)}`} mobileFullScreen focusHeading footer={<><Button variant="outline" onClick={()=>setDetail(null)}>Volver a gastos</Button>{!readOnly&&!currentDetail.cancelled_at&&canCancelExpense(currentDetail)&&<Button variant="outline" className="text-destructive" disabled={cancelPending} onClick={()=>{setDetail(null);onCancelExpense(currentDetail.id);}}>Anular gasto</Button>}</>}>
        <div className="space-y-3"><div className="rounded-lg border p-4"><div className="flex flex-wrap items-center justify-between gap-2"><strong>{currentDetail.description}</strong><StatusBadge tone={currentDetail.cancelled_at?"muted":"success"}>{currentDetail.cancelled_at?"Anulado":"Registrado"}</StatusBadge></div><AmountDisplay value={Number(currentDetail.amount_total)} size="lg" allowHorizontalScroll/></div>
          <dl className="divide-y rounded-lg border px-3 text-sm">{[["Categoría",CASH_EXPENSE_CATEGORY_LABEL[currentDetail.category]],["Medio",CASH_EXPENSE_KIND_LABEL[currentDetail.expense_kind]],["Comprobante",currentDetail.has_receipt?currentDetail.receipt_reference??"Sí":"No"],["Observaciones",currentDetail.notes??"Sin observaciones"]].map(([label,value])=><div key={label} className="flex flex-wrap justify-between gap-3 py-2"><dt className="text-muted-foreground">{label}</dt><dd className="break-words font-medium">{value}</dd></div>)}</dl>
        </div>
      </EntityDialog>}
    </div>
  );
}
