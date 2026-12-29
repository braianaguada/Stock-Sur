import { useState } from "react";
import { Link } from "react-router-dom";
import { AlertCircle, RefreshCw } from "lucide-react";
import { CategoryBadge } from "@/components/common/VisualSystem";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CustomerAccountCreditDialog } from "./CustomerAccountCreditDialog";
import type { Customer } from "@/features/customers/types";
import { useCustomerAccountData } from "@/features/customers/hooks/useCustomerAccountData";
import { customerAccountPath } from "@/features/customer-account/lib/routes";
import { formatBusinessDate, formatDateTime } from "@/lib/formatters";

type Props = {
  open: boolean;
  companyId: string | null | undefined;
  customer: Customer | null;
  onOpenChange: (open: boolean) => void;
  onToast: (options: { title: string; description?: string; variant?: "default" | "destructive" }) => void;
};

const money = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" });

export function CustomerAccountDialog({ open, companyId, customer, onOpenChange, onToast }: Props) {
  const [openCredit, setOpenCredit] = useState(false);
  const { summary, entries, isLoading, error, refetch } = useCustomerAccountData(companyId, customer?.id);

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Cuenta corriente - {customer?.name ?? "-"}</DialogTitle>
            <DialogDescription>{customer?.cuit ?? "Sin CUIT"}</DialogDescription>
          </DialogHeader>

          {customer?.is_occasional ? (
            <div className="flex items-start gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <p>El cliente ocasional no usa cuenta corriente.</p>
            </div>
          ) : null}

          <div className="grid gap-3 md:grid-cols-3">
            <div className="rounded-lg border p-4">
              <div className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Saldo</div>
              <div className="mt-2 text-2xl font-semibold">{isLoading || error ? "—" : money.format(summary?.balance ?? 0)}</div>
            </div>
            <div className="rounded-lg border p-4">
              <div className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Movimientos</div>
              <div className="mt-2 text-2xl font-semibold">{isLoading || error ? "—" : summary?.movements_count ?? 0}</div>
            </div>
            <div className="rounded-lg border p-4">
              <div className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Último movimiento</div>
              <div className="mt-2 text-sm font-medium">
                {summary?.last_movement_at ? formatDateTime(summary.last_movement_at) : "-"}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <Button asChild variant="outline" disabled={!customer || customer.is_occasional}>
              <Link to={customerAccountPath(customer?.id)}>Abrir estado de cuenta</Link>
            </Button>
            <Button variant="outline" onClick={() => refetch()}>
              <RefreshCw className="mr-2 h-4 w-4" />
              Refrescar
            </Button>
            <Button onClick={() => setOpenCredit(true)} disabled={!customer || customer.is_occasional || Boolean(error) || isLoading}>
              Registrar cobro
            </Button>
          </div>

          <div className="max-h-[420px] overflow-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Fecha</TableHead>
                  <TableHead>Tipo</TableHead>
                  <TableHead>Origen</TableHead>
                  <TableHead>Descripcion</TableHead>
                  <TableHead className="text-right">Importe</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {error || isLoading ? <TableRow><TableCell colSpan={5} className="py-8 text-center">{error ? "No se pudieron cargar los movimientos. Refrescá para reintentar." : "Cargando movimientos…"}</TableCell></TableRow> : null}
                {!error && !isLoading && entries.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="py-10 text-center text-muted-foreground">
                      No hay movimientos para mostrar
                    </TableCell>
                  </TableRow>
                ) : null}
                {!error && !isLoading && entries.map((entry) => (
                  <TableRow key={entry.id}>
                    <TableCell>{formatBusinessDate(entry.business_date)}</TableCell>
                    <TableCell>
                      <CategoryBadge>
                        {entry.entry_type}
                      </CategoryBadge>
                    </TableCell>
                    <TableCell>{entry.origin_type}</TableCell>
                    <TableCell>{entry.description ?? "-"}</TableCell>
                    <TableCell className="text-right font-medium">{money.format(entry.amount)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </DialogContent>
      </Dialog>

      <CustomerAccountCreditDialog
        open={openCredit}
        companyId={companyId}
        customerId={customer?.id ?? null}
        customerName={customer?.name ?? "-"}
        onOpenChange={setOpenCredit}
        onSuccess={refetch}
        onToast={onToast}
      />
    </>
  );
}
