import { useMemo, useState } from "react";
import { EntityDialog } from "@/components/common/EntityDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StatusBadge } from "@/components/common/VisualSystem";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { currency, formatBusinessDate, formatTime } from "@/lib/formatters";
import type { CashPendingReceiptState, CashSaleRow, RemitoOption } from "../types";
import { PAYMENT_LABEL } from "../constants";
import { formatRemitoOptionLabel, buildReceiptSearchText, normalizeReceiptSearch } from "../utils";

type CashReceiptDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedSale: CashSaleRow | null;
  pendingReceiptKind: "REMITO" | "FACTURA";
  pendingRemitoId: string;
  pendingReceiptReference: string;
  availableRemitos: RemitoOption[];
  saving: boolean;
  canSave: boolean;
  onPendingReceiptKindChange: (value: "REMITO" | "FACTURA") => void;
  onPendingRemitoIdChange: (value: string) => void;
  onSave: (state: CashPendingReceiptState) => void;
};

export function CashReceiptDialog({
  open,
  onOpenChange,
  selectedSale,
  pendingReceiptKind,
  pendingRemitoId,
  pendingReceiptReference,
  availableRemitos,
  saving,
  canSave,
  onPendingReceiptKindChange,
  onPendingRemitoIdChange,
  onSave,
}: CashReceiptDialogProps) {
  const [search,setSearch]=useState("");
  const options = availableRemitos.filter(row=>row.id===pendingRemitoId||buildReceiptSearchText(row).includes(normalizeReceiptSearch(search)));
  const remitoOptionLabels = useMemo(
    () => new Map(availableRemitos.map((remito) => [remito.id, formatRemitoOptionLabel(remito)])),
    [availableRemitos],
  );

  return (
    <EntityDialog
      open={open}
      busy={saving} mobileFullScreen focusHeading
      onOpenChange={onOpenChange}
      title="Asignar comprobante"
      description="La venta ya cuenta en caja. Desde acá solo completás el comprobante faltante."
      footer={(
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button
            onClick={() =>
              onSave({
                selectedSale,
                pendingReceiptKind,
                pendingRemitoId,
                pendingReceiptReference,
              })
            }
            disabled={saving || !canSave || pendingRemitoId==="__none__"}
          >
            {saving ? "Guardando..." : "Guardar comprobante"}
          </Button>
        </>
      )}
    >
      <div className="space-y-4">
        <div className="rounded-xl border bg-muted/30 p-3 text-sm">
          <p className="font-medium">{selectedSale?.customer_name_snapshot ?? "Consumidor final"}</p>
          <p className="text-muted-foreground">
            {selectedSale ? `${formatTime(selectedSale.sold_at)} · ${currency.format(Number(selectedSale.amount_total))}` : ""}
          </p><p className="text-xs text-muted-foreground">{selectedSale ? formatBusinessDate(selectedSale.business_date)+" · "+PAYMENT_LABEL[selectedSale.payment_method] : ""}</p><StatusBadge tone="warning">Sin comprobante</StatusBadge>
        </div>
        <div className="space-y-2">
          <Label>Tipo de comprobante</Label>
          <Select value={pendingReceiptKind} onValueChange={(value) => {setSearch("");onPendingRemitoIdChange("__none__");onPendingReceiptKindChange(value as "REMITO" | "FACTURA");}}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="REMITO">Remito</SelectItem>
              <SelectItem value="FACTURA">Factura</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {pendingReceiptKind === "REMITO" || pendingReceiptKind === "FACTURA" ? (
          <div className="space-y-2">
            <Label>{pendingReceiptKind === "REMITO" ? "Remito emitido" : "Remito facturado"}</Label>
            <Input aria-label="Buscar comprobante compatible" placeholder="Comprobante, cliente o importe" value={search} onChange={event=>setSearch(event.target.value)}/>
            <Select value={pendingRemitoId} onValueChange={onPendingRemitoIdChange}>
              <SelectTrigger><SelectValue placeholder="Seleccionar remito facturable" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Seleccionar remito facturable</SelectItem>
                {options.map((remito) => (
                  <SelectItem key={remito.id} value={remito.id}>
                    {remitoOptionLabels.get(remito.id) ?? formatRemitoOptionLabel(remito)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
        {pendingReceiptKind === "FACTURA" ? (
          <div className="rounded-xl border bg-muted/30 p-3 text-sm">
            <p className="text-muted-foreground">La caja toma el monto y la referencia desde el remito facturado seleccionado.</p>
            <p className="mt-1 font-mono font-medium">{pendingReceiptReference || "Sin factura asociada"}</p>
          </div>
        ) : null}
      </div>
    </EntityDialog>
  );
}
