import { useRef, useState } from "react";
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
  const busyRef = useRef(false);
  const requestRef = useRef<{ fingerprint: string; id: string } | null>(null);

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
    if (busyRef.current || isSaving || !companyId || !customerId || !Number.isFinite(Number(amount)) || Number(amount) <= 0 || !businessDate) return;
    busyRef.current = true;
    setIsSaving(true);
    const fingerprint = JSON.stringify([Number(amount),businessDate,description.trim() || "Cobro manual de cuenta corriente",notes.trim()]);
    const key = `stock-sur:pending-manual-credit:${companyId}:${customerId}`;
    try {
      // Retain an uncertain request across F5 without retaining the sensitive notes/amount in storage.
      const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(fingerprint));
      const hash = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,"0")).join("");
      let retained: string | null = null;
      try { retained=sessionStorage.getItem(`${key}:${hash}`); } catch {/* blocked storage */}
      const requestId = requestRef.current?.fingerprint === fingerprint ? requestRef.current.id : retained || crypto.randomUUID();
      requestRef.current={fingerprint,id:requestId};
      try {sessionStorage.setItem(`${key}:${hash}`,requestId);} catch {/* blocked storage */}
      const { error } = await supabase.rpc("register_customer_account_credit_once", {
        p_company_id: companyId,
        p_customer_id: customerId,
        p_request_id: requestId,
        p_amount: Number(amount),
        p_business_date: businessDate,
        p_description: description.trim() || "Cobro manual de cuenta corriente",
        p_notes: notes.trim() || null,
      });
      if (error) throw error;
      try {sessionStorage.removeItem(`${key}:${hash}`);} catch {/* blocked storage */}
      requestRef.current=null;
      onToast({ title: "Cobro registrado" });
      reset();
      onOpenChange(false);
      try { await onSuccess(); } catch { onToast({ title: "El cobro se registró", description: "No se pudo actualizar la cuenta. Refrescá los movimientos.", variant: "destructive" }); }
    } catch (error) {
      onToast({ title: "Error al registrar cobro", description: getErrorMessage(error), variant: "destructive" });
    } finally {
      busyRef.current = false;
      setIsSaving(false);
    }
  };

  return (
    <>
      <EntityDialog open={open} onOpenChange={(next) => { if (!next) guard.requestClose(); }}
        title="Registrar cobro" description={`${customerName} · No genera movimiento de Caja.`} busy={isSaving}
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
