import { useNavigationRisk } from "@/hooks/use-navigation-risk";
import { useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Ban, Plus, ReceiptText } from "lucide-react";
import { DataTable } from "@/components/data-table/DataTable";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AmountDisplay, CountBadge, MoneyCell, PrimaryCell, StatusBadge } from "@/components/common/VisualSystem";
import { RowActionButton, RowActions } from "@/components/common/RowActions";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { EntityDialog } from "@/components/common/EntityDialog";
import { ConfirmDeleteDialog } from "@/components/common/ConfirmDeleteDialog";
import { formatBusinessDate, formatTime } from "@/lib/formatters";
import {
  CASH_EXPENSE_CATEGORIES,
  CASH_EXPENSE_CATEGORY_LABEL,
  CASH_EXPENSE_KIND_LABEL,
} from "../constants";
import type { CashExpenseCategory, CashExpenseFormState, CashExpenseKind, CashExpenseRow } from "../types";
import { buildCashExpenseSummary, parseCashExpenseAmount, validateCashExpenseForm } from "../utils";

type CashExpensesTabProps = {
  readOnly?: boolean;
  expenses: CashExpenseRow[];
  expensesLoading: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDiscard: () => void;
  form: CashExpenseFormState;
  onFormChange: (form: CashExpenseFormState) => void;
  onSubmit: () => void;
  onCancelExpense: (expenseId: string) => void;
  canCreateExpense: boolean;
  canCancelExpense: (expense: CashExpenseRow) => boolean;
  createPending: boolean;
  cancelPending: boolean;
  hasClosedClosureForDay: boolean;
};

export function CashExpensesTab({
  readOnly = false,
  expenses,
  expensesLoading,
  open,
  onOpenChange,
  onDiscard,
  form,
  onFormChange,
  onSubmit,
  onCancelExpense,
  canCreateExpense,
  canCancelExpense,
  createPending,
  cancelPending,
  hasClosedClosureForDay,
}: CashExpensesTabProps) {
  const summary = buildCashExpenseSummary(expenses);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const dirty = !!(form.description || form.amount || form.notes || form.receiptReference ||
    form.hasReceipt || form.category !== "OTROS" || form.expenseKind !== "CAJA");
  useNavigationRisk({ dirty: open && dirty, busy: open && createPending, protectReload: true });
  const validationError = validateCashExpenseForm(form);
  const amount = parseCashExpenseAmount(form.amount);
  const requestClose = () => {
    if (createPending) return;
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
      cell: ({ row }) => <span className="font-mono text-xs">{formatTime(row.original.spent_at)}</span>,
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
        <StatusBadge tone={row.original.cancelled_at ? "danger" : row.original.expense_kind === "CAJA" ? "warning" : "muted"}>
          {row.original.cancelled_at ? "Anulado" : CASH_EXPENSE_KIND_LABEL[row.original.expense_kind]}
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
    {
      id: "actions",
      header: () => <div className="text-right">Acciones</div>,
      cell: ({ row }) => readOnly || row.original.cancelled_at ? null : (
        <RowActions>
          <RowActionButton
            label="Anular gasto"
            tone="danger"
            onClick={() => onCancelExpense(row.original.id)}
            disabled={cancelPending || !canCancelExpense(row.original)}
          >
            <Ban className="h-4 w-4" />
          </RowActionButton>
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
        onOpenChange={(next) => next ? onOpenChange(true) : requestClose()}
        title="Registrar gasto"
        description={`Fecha operativa: ${formatBusinessDate(form.businessDate)}. Los gastos de efectivo reducen el importe a rendir.`}
        footer={<>
          <Button type="button" variant="outline" disabled={createPending} onClick={requestClose}>Cancelar</Button>
          <Button data-ux-control="cash.expense" type="submit" form="cash-expense-form" disabled={createPending || !canCreateExpense || hasClosedClosureForDay}>
            {createPending ? "Guardando..." : "Guardar gasto"}
          </Button>
        </>}
      >
          <form
            id="cash-expense-form"
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              setAttempted(true);
              if (!canCreateExpense || hasClosedClosureForDay || createPending || validationError) return;
              onSubmit();
            }}
          >
            <div className="space-y-2">
              <Label htmlFor="expense-category">Categoría</Label>
              <Select
                value={form.category}
                onValueChange={(value) => setField("category", value as CashExpenseCategory)}
                disabled={hasClosedClosureForDay || createPending || !canCreateExpense}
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
                disabled={hasClosedClosureForDay || createPending || !canCreateExpense}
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
                  disabled={hasClosedClosureForDay || createPending || !canCreateExpense}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="expense-kind">Impacto</Label>
                <Select
                  value={form.expenseKind}
                  onValueChange={(value) => setField("expenseKind", value as CashExpenseKind)}
                  disabled={hasClosedClosureForDay || createPending || !canCreateExpense}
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
                disabled={hasClosedClosureForDay || createPending || !canCreateExpense}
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
                disabled={!form.hasReceipt || hasClosedClosureForDay || createPending || !canCreateExpense}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="expense-notes">Notas</Label>
              <Textarea
                id="expense-notes"
                rows={3}
                value={form.notes}
                onChange={(event) => setField("notes", event.target.value)}
                disabled={hasClosedClosureForDay || createPending || !canCreateExpense}
              />
            </div>

            {hasClosedClosureForDay ? (
              <p className="rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-sm text-warning">
                La caja de esta fecha esta cerrada. No se pueden registrar gastos.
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

      <Card className="min-w-0 border-border/70 shadow-none">
        <CardHeader className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
          <div>
            <CardTitle>Gastos del día</CardTitle>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <CountBadge>{expenses.length} {expenses.length === 1 ? "gasto" : "gastos"}</CountBadge>
            <StatusBadge tone={hasClosedClosureForDay ? "success" : "warning"}>
            {hasClosedClosureForDay ? "Caja cerrada" : "Caja abierta"}
            </StatusBadge>
            {!readOnly && <Button data-ux-control="cash.new-expense" onClick={() => { setAttempted(false); onOpenChange(true); }} disabled={expensesLoading || !canCreateExpense || hasClosedClosureForDay || createPending}>
              <Plus className="mr-2 h-4 w-4" /> Registrar gasto
            </Button>}
          </div>
        </CardHeader>
        <CardContent>
          <div className="mb-4 grid gap-3 border-b pb-4 sm:grid-cols-3">
            <div>
              <p className="text-xs font-medium text-muted-foreground">Total egresos</p>
              <AmountDisplay value={summary.total} size="sm" className="mt-1" />
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground">Gastos efectivo</p>
              <AmountDisplay value={summary.cash} size="sm" className="mt-1 text-destructive" />
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground">Gastos fuera de caja</p>
              <AmountDisplay value={summary.nonCash} size="sm" className="mt-1" />
            </div>
          </div>
          <DataTable tableId="cash-expenses-list" pattern="list" mobile={{primary:"description",labels:{"spent_at":"Hora","category":"Categoría","expense_kind":"Medio","receipt":"Comprobante","amount_total":"Monto"}}}
            columns={columns}
            data={expenses}
            isLoading={expensesLoading}
            loadingMessage="Cargando gastos..."
            emptyMessage="Todavía no hay gastos cargados para esta fecha."
          />
        </CardContent>
      </Card>
    </div>
  );
}
