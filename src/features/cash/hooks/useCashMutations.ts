import { useMemo } from "react";
import { useMutation } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { getErrorMessage } from "@/lib/errors";
import { businessDateFromTimestamp, formatDocumentNumber } from "@/lib/formatters";
import { registerCashSaleFromRemito } from "../api/registerCashSaleFromRemito";
import type {
  CashClosureRow,
  CashExpenseFormState,
  CashPendingReceiptState,
  CashSaleFormState,
  CustomerOption,
  RemitoOption,
} from "../types";
import { parseCashExpenseAmount, validateCashExpenseForm } from "../utils";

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
  const getDocumentBusinessDate = (remito?: RemitoOption | null) =>
    remito?.issue_date
      ?? (remito?.created_at ? businessDateFromTimestamp(remito.created_at) : businessDate);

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

      if (form.receiptKind !== "PENDIENTE" && form.selectedRemitoId === "__none__") {
        throw new Error("Selecciona un remito emitido");
      }

      if (form.paymentMethod === "CUENTA_CORRIENTE" && form.customerId === "__none__") {
        throw new Error("La cuenta corriente requiere cliente");
      }

      const selectedCustomer = customersById.get(form.customerId);
      const selectedRemito = remitosById.get(form.selectedRemitoId);
      const selectedReference =
        form.receiptKind === "FACTURA"
          ? selectedRemito?.external_invoice_number ?? form.receiptReference.trim()
          : formatDocumentNumber(selectedRemito?.point_of_sale ?? 0, selectedRemito?.document_number ?? null);
      const usesDocumentSelection =
        form.receiptKind === "REMITO" || form.receiptKind === "FACTURA" || form.receiptKind === "REMITO_DEVOLUCION";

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

      if (form.receiptKind === "REMITO_DEVOLUCION") {
        if (form.paymentMethod !== "SERVICIOS_REMITO") {
          throw new Error("La devolucion de remito debe registrarse como Servicios / remito");
        }

        const { error } = await supabase.rpc("register_cash_adjustment_from_return", {
          p_document_id: selectedRemito!.id,
          p_business_date: getDocumentBusinessDate(selectedRemito),
          p_notes: form.notes.trim() || null,
        });
        if (error) throw error;
        return "REMITO_DEVOLUCION" as const;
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
    onSuccess: async (receiptKind) => {
      await refreshAfterCommit();
      onCreateSaleSuccess();
      toast({ title: receiptKind === "REMITO_DEVOLUCION" ? "Devolucion registrada" : "Venta registrada" });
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
    mutationFn: async (form: CashExpenseFormState) => {
      if (!currentCompanyId) throw new Error("Selecciona una empresa para registrar el gasto");
      const validationError = validateCashExpenseForm(form);
      if (validationError) throw new Error(validationError);

      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      const userId = userData.user?.id;
      if (!userId) throw new Error("Debes iniciar sesion para registrar gastos");

      const { error } = await supabase.from("cash_expenses").insert({
        company_id: currentCompanyId,
        business_date: form.businessDate,
        spent_at: new Date().toISOString(),
        expense_kind: form.expenseKind,
        category: form.category,
        amount_total: parseCashExpenseAmount(form.amount),
        description: form.description.trim(),
        has_receipt: form.hasReceipt,
        receipt_reference: form.hasReceipt ? form.receiptReference.trim() || null : null,
        notes: form.notes.trim() || null,
        created_by: userId,
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      await refreshAfterCommit();
      onCreateExpenseSuccess();
      toast({ title: "Gasto registrado" });
    },
    onError: (error: unknown) => {
      toast({
        title: "No se pudo registrar el gasto",
        description: getErrorMessage(error, "Error desconocido"),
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
