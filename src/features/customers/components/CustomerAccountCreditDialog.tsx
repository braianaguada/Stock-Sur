import { useState } from "react";
import { EntityDialog } from "@/components/common/EntityDialog";
import { UnsavedChangesDialog } from "@/components/common/UnsavedChangesDialog";
import { useDialogDiscardGuard } from "@/hooks/use-dialog-discard-guard";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { getErrorMessage } from "@/lib/errors";
import { todayBusinessDateInputValue } from "@/lib/formatters";

type Props = {
  open: boolean;
  companyId: string | null | undefined;
  customerId: string | null | undefined;
  customerName: string;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void | Promise<void>;
  onToast: (options: { title: string; description?: string; variant?: "default" | "destructive" }) => void;
};

export function CustomerAccountCreditDialog({
  open,
  companyId,
  customerId,
  customerName,
  onOpenChange,
  onSuccess,
  onToast,
}: Props) {
  const [amount, setAmount] = useState("");
  const [businessDate, setBusinessDate] = useState(todayBusinessDateInputValue);
  const [description, setDescription] = useState("");
  const [notes, setNotes] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const reset = () => {
    setAmount("");
    setBusinessDate(todayBusinessDateInputValue());
    setDescription("");
    setNotes("");
  };

  const guard = useDialogDiscardGuard({
    open, snapshot: JSON.stringify({ amount, businessDate, description, notes }),
    busy: isSaving, onClose: () => { reset(); onOpenChange(false); },
  });

  const submit = async () => {
    if (isSaving || !companyId || !customerId || !Number.isFinite(Number(amount)) || Number(amount) <= 0 || !businessDate) return;
    setIsSaving(true);
    try {
      const { error } = await supabase.rpc("register_customer_account_credit_manual", {
        p_company_id: companyId,
        p_customer_id: customerId,
        p_amount: Number(amount),
        p_business_date: businessDate,
        p_description: description.trim() || "Cobro manual de cuenta corriente",
        p_notes: notes || null,
        p_metadata: { source: "customers-ui" },
      });
      if (error) throw error;
      onToast({ title: "Cobro registrado" });
      reset();
      onOpenChange(false);
      try { await onSuccess(); } catch { onToast({ title: "El cobro se registró", description: "No se pudo actualizar la cuenta. Refrescá los movimientos.", variant: "destructive" }); }
    } catch (error) {
      onToast({ title: "Error al registrar cobro", description: getErrorMessage(error), variant: "destructive" });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <>
      <EntityDialog open={open} onOpenChange={(next) => { if (!next) guard.requestClose(); }}
        title="Registrar cobro" description={customerName} busy={isSaving}
        contentClassName="sm:max-w-lg"
        footer={<><Button variant="outline" onClick={guard.requestClose} disabled={isSaving}>Cancelar</Button>
          <Button onClick={submit} disabled={isSaving || !companyId || !customerId || !Number.isFinite(Number(amount)) || Number(amount) <= 0 || !businessDate}>
            {isSaving ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Registrando…</> : "Registrar cobro"}
          </Button></>}>
        <fieldset disabled={isSaving} className="grid gap-4">
          <div className="space-y-2">
            <Label htmlFor="credit-amount">Importe (ARS)</Label>
            <Input id="credit-amount" type="number" step="0.01" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="credit-date">Fecha operativa</Label>
            <Input id="credit-date" type="date" value={businessDate} onChange={(e) => setBusinessDate(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="credit-description">Descripción</Label>
            <Input id="credit-description" value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="credit-notes">Observaciones</Label>
            <Textarea id="credit-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </fieldset>
      </EntityDialog>
      <UnsavedChangesDialog open={guard.confirmOpen} onOpenChange={guard.setConfirmOpen} onDiscard={guard.discard} />
    </>
  );
}
