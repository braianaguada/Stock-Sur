import { useMemo } from "react";
import { useMutation } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { getErrorMessage } from "@/lib/errors";
import { formatDocumentNumber } from "@/lib/formatters";
import { registerCashSaleFromRemito } from "../api/registerCashSaleFromRemito";
import type {
  CashClosureRow,
  CashPendingReceiptState,
  CashSaleFormState,
  CustomerOption,
  RemitoOption,
} from "../types";
import { resolveExpenseAttempt, type ExpenseAttempt, type ExpenseAttemptMode, type ExpenseAttemptScope } from "../lib/expense-attempt";
import { isCommercialCashRemito } from "../lib/cash-remito-selection";

type MutationDeps = {
  currentCompanyId: string | null;
  businessDate: string;
  customers: CustomerOption[];
  remitos: RemitoOption[];
  usedReceiptReferences: Set<string>;
  closure: CashClosureRow | null;
  closureError: unknown;
  closeNotes: string;
  refreshCash: () => Promise<void>;
  toast: (args: { title: string; description?: string; variant?: "default" | "destructive" }) => void;
  onCreateSaleSuccess: () => void;
  onCreateExpenseSuccess: () => void;
  expenseScope?: ExpenseAttemptScope | null;
  onAttachReceiptSuccess: () => void;
};

export function useCashMutations({
  currentCompanyId,
  businessDate,
  customers,
  remitos,
  usedReceiptReferences,
  closure,
  closureError,
  closeNotes,
  refreshCash,
  toast,
  onCreateSaleSuccess,
  onCreateExpenseSuccess,
  expenseScope,
  onAttachReceiptSuccess,
}: MutationDeps) {
  const customersById = useMemo(
    () => new Map(customers.map((customer) => [customer.id, customer])),
    [customers],
  );
  const remitosById = useMemo(
    () => new Map(remitos.map((remito) => [remito.id, remito])),
    [remitos],
  );

  const refreshAfterCommit = async () => {
    try {
      await refreshCash();
    } catch {
      toast({ title: "Cambio registrado; actualización pendiente", description: "No repitas la operación. Volvé a cargar Caja para comprobar el resultado.", variant: "destructive" });
    }
  };

  const createSaleMutation = useMutation({
    meta: { uxFlow: "cash.sale" },
    mutationFn: async (form: CashSaleFormState) => {
      if (!currentCompanyId) throw new Error("Selecciona una empresa para registrar la venta");
      if (form.receiptKind === "REMITO_DEVOLUCION") throw new Error("Revisá el remito de devolución en Documentos y confirmá el ajuste de Caja por reintegro real.");

      if (form.receiptKind !== "PENDIENTE" && form.selectedRemitoId === "__none__") {
        throw new Error("Selecciona un remito emitido");
      }

      if (form.paymentMethod === "CUENTA_CORRIENTE" && form.customerId === "__none__") {
        throw new Error("La cuenta corriente requiere cliente");
      }

      const selectedCustomer = customersById.get(form.customerId);
      const selectedRemito = remitosById.get(form.selectedRemitoId);
      if (selectedRemito?.doc_type === "REMITO_DEVOLUCION") throw new Error("La devolución requiere confirmación explícita en Documentos.");
      const selectedReference =
        form.receiptKind === "FACTURA"
          ? selectedRemito?.external_invoice_number ?? form.receiptReference.trim()
          : formatDocumentNumber(selectedRemito?.point_of_sale ?? 0, selectedRemito?.document_number ?? null);
      const usesDocumentSelection =
        form.receiptKind === "REMITO" || form.receiptKind === "FACTURA";

      if (usesDocumentSelection && selectedRemito && !isCommercialCashRemito(selectedRemito)) {
        throw new Error("El remito interno no genera una venta de Caja.");
      }
      if (usesDocumentSelection && !selectedRemito) {
        throw new Error("El remito seleccionado ya no esta disponible. Recarga la caja e intenta de nuevo");
      }
      if (form.paymentMethod === "CUENTA_CORRIENTE" && form.customerId !== "__none__" && !selectedCustomer) {
        throw new Error("El cliente seleccionado ya no esta disponible. Recarga la caja e intenta de nuevo");
      }
      if (usesDocumentSelection && !selectedReference) {
        throw new Error("El comprobante seleccionado no tiene referencia valida");
      }

      if (form.receiptKind === "FACTURA" && selectedReference && usedReceiptReferences.has(selectedReference)) {
        throw new Error("Ese comprobante ya fue registrado en caja");
      }

      const derivedAmount = usesDocumentSelection
        ? Number(selectedRemito?.total ?? 0)
        : Number(form.amount.replace(",", "."));
      if (!Number.isFinite(derivedAmount) || derivedAmount <= 0) {
        throw new Error("No se pudo determinar un importe valido");
      }

      if (form.receiptKind === "REMITO" || form.receiptKind === "FACTURA") {
        await registerCashSaleFromRemito({
          companyId: currentCompanyId,
          documentId: selectedRemito!.id,
          paymentMethod: form.paymentMethod,
        });
        return form.receiptKind;
      }

      const payload = {
        company_id: currentCompanyId,
        business_date: businessDate,
        amount_total: derivedAmount,
        payment_method: form.paymentMethod,
        receipt_kind: form.receiptKind,
        customer_id: form.customerId === "__none__" ? selectedRemito?.customer_id ?? null : form.customerId,
        customer_name_snapshot: selectedCustomer?.name ?? "Consumidor final",
        document_id: null,
        receipt_reference: null,
        notes: form.notes.trim() || null,
      };

      const { error } = await supabase.from("cash_sales").insert(payload);
      if (error) throw error;
      return form.receiptKind;
    },
    onSuccess: async () => {
      await refreshAfterCommit();
      onCreateSaleSuccess();
      toast({ title: "Venta registrada" });
    },
    onError: (error: unknown) => {
      toast({
        title: "No se pudo registrar la venta",
        description: getErrorMessage(error, "Error desconocido"),
        variant: "destructive",
      });
    },
  });

  const attachReceiptMutation = useMutation({
    mutationFn: async (pendingState: CashPendingReceiptState) => {
      if (!pendingState.selectedSale) throw new Error("Selecciona una venta pendiente");
      if (pendingState.pendingReceiptKind === "REMITO" && pendingState.pendingRemitoId === "__none__") {
        throw new Error("Selecciona un remito emitido");
      }
      if (pendingState.pendingReceiptKind === "FACTURA" && pendingState.pendingRemitoId === "__none__") {
        throw new Error("Selecciona un remito facturado");
      }

      const selectedRemito = remitosById.get(pendingState.pendingRemitoId);
      if ((pendingState.pendingReceiptKind === "REMITO" || pendingState.pendingReceiptKind === "FACTURA") && !selectedRemito) {
        throw new Error("El remito seleccionado ya no esta disponible. Recarga la caja e intenta de nuevo");
      }

      if (selectedRemito && !isCommercialCashRemito(selectedRemito)) throw new Error("El remito no corresponde a una venta comercial de Caja.");
      const receiptAmount = Number(selectedRemito?.total ?? 0);
      if (!Number.isFinite(receiptAmount) || receiptAmount <= 0) {
        throw new Error("No se pudo determinar un importe valido");
      }

      const { error } = await supabase.rpc("attach_cash_sale_receipt", {
        p_sale_id: pendingState.selectedSale.id,
        p_receipt_kind: pendingState.pendingReceiptKind,
        p_document_id: selectedRemito?.id ?? null,
        p_receipt_reference:
          pendingState.pendingReceiptKind === "REMITO"
            ? formatDocumentNumber(selectedRemito?.point_of_sale ?? 0, selectedRemito?.document_number ?? null)
            : selectedRemito?.external_invoice_number ?? null,
      });

      if (error) throw error;
    },
    onSuccess: async () => {
      await refreshAfterCommit();
      onAttachReceiptSuccess();
      toast({ title: "Comprobante asociado" });
    },
    onError: (error: unknown) => {
      toast({
        title: "No se pudo asociar el comprobante",
        description: getErrorMessage(error, "Error desconocido"),
        variant: "destructive",
      });
    },
  });

  const cancelSaleMutation = useMutation({
    mutationFn: async (saleId: string) => {
      const { error } = await supabase.rpc("cancel_cash_sale", { p_sale_id: saleId, p_reason: "Venta anulada desde Caja" });
      if (error) throw error;
    },
    onSuccess: async () => {
      await refreshAfterCommit();
      toast({ title: "Venta anulada" });
    },
    onError: (error: unknown) => {
      toast({
        title: "No se pudo anular la venta",
        description: getErrorMessage(error, "Error desconocido"),
        variant: "destructive",
      });
    },
  });

  const createExpenseMutation = useMutation({
    meta: { uxFlow: "cash.expense" },
    mutationFn: async ({ attempt, mode }: { attempt: ExpenseAttempt; mode: ExpenseAttemptMode }) => {
      if (!currentCompanyId || !expenseScope || attempt.companyId !== currentCompanyId || attempt.payload.business_date !== businessDate) {
        throw new Error("Seleccioná la empresa y la fecha de la solicitud pendiente.");
      }
      return resolveExpenseAttempt(expenseScope, attempt, mode);
    },
    onSuccess: async (outcome) => {
      await refreshAfterCommit();
      onCreateExpenseSuccess();
      if (outcome.status === "REGISTERED") toast({ title: "Gasto registrado" });
      else if (outcome.status === "CANCELLED") toast({ title: "El gasto ya se registró y fue anulado", description: "No se generó otro gasto." });
      else toast({ title: "El gasto se registró, pero su fila ya no está disponible", description: "No se generó otro gasto. Revisá el historial.", variant: "destructive" });
    },
    onError: (error: unknown) => {
      toast({
        title: "No se pudo confirmar el gasto",
        description: getErrorMessage(error, "Verificá el resultado antes de volver a enviarlo."),
        variant: "destructive",
      });
    },
  });

  const cancelExpenseMutation = useMutation({
    mutationFn: async (expenseId: string) => {
      const { error } = await supabase.rpc("cancel_cash_expense", {
        p_expense_id: expenseId,
        p_reason: "Gasto anulado desde Caja",
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      await refreshAfterCommit();
      toast({ title: "Gasto anulado" });
    },
    onError: (error: unknown) => {
      toast({
        title: "No se pudo anular el gasto",
        description: getErrorMessage(error, "Error desconocido"),
        variant: "destructive",
      });
    },
  });

  const closeClosureMutation = useMutation({
    mutationFn: async (payload?: {
      countedCashTotal?: number | null;
      countedPointTotal?: number | null;
      countedTransferTotal?: number | null;
      notes?: string | null;
    }) => {
      if (!currentCompanyId) throw new Error("Selecciona una empresa para operar caja");
      if (closureError) throw closureError;
      if (!closure) throw new Error("No se encontro el cierre del dia");

      const { error } = await supabase.rpc("close_cash_closure", {
        p_closure_id: closure.id,
        p_counted_cash_total: payload?.countedCashTotal ?? null,
        p_counted_point_total: payload?.countedPointTotal ?? null,
        p_counted_transfer_total: payload?.countedTransferTotal ?? null,
        p_notes: payload?.notes ?? (closeNotes.trim() || null),
      });

      if (error) throw error;
    },
    onSuccess: async () => {
      await refreshAfterCommit();
      toast({ title: "Caja cerrada" });
    },
    onError: (error: unknown) => {
      toast({
        title: "No se pudo cerrar la caja",
        description: getErrorMessage(error, "Error desconocido"),
        variant: "destructive",
      });
    },
  });

  return {
    createSaleMutation,
    createExpenseMutation,
    attachReceiptMutation,
    cancelSaleMutation,
    cancelExpenseMutation,
    closeClosureMutation,
  };
}
