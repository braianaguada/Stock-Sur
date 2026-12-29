import { useEffect, useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Link } from "react-router-dom";
import { AlertCircle, RefreshCw } from "lucide-react";
import { CategoryBadge, MoneyCell, PrimaryCell } from "@/components/common/VisualSystem";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DataTable } from "@/components/data-table/DataTable";
import { CustomerAccountCreditDialog } from "./CustomerAccountCreditDialog";
import type { Customer } from "@/features/customers/types";
import { useCustomerAccountData, type CustomerAccountEntry } from "@/features/customers/hooks/useCustomerAccountData";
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
  useEffect(() => { setOpenCredit(false); }, [open, customer?.id, companyId]);
  const { summary, entries, isLoading, error, refetch } = useCustomerAccountData(companyId, customer?.id);
  const columns = useMemo<ColumnDef<CustomerAccountEntry, unknown>[]>(() => [
    { accessorKey: "business_date", header: "Fecha", cell: ({ row }) => formatBusinessDate(row.original.business_date) },
    { accessorKey: "entry_type", header: "Tipo", cell: ({ row }) => <CategoryBadge>{row.original.entry_type === "DEBIT" ? "Débito" : row.original.entry_type === "CREDIT" ? "Crédito" : row.original.entry_type}</CategoryBadge> },
    { accessorKey: "origin_type", header: "Origen", cell: ({ row }) => row.original.origin_type === "DOCUMENT" ? "Documento" : row.original.origin_type === "CASH_SALE" ? "Caja" : row.original.origin_type === "MANUAL" ? "Manual" : row.original.origin_type },
    { accessorKey: "description", header: "Descripción", cell: ({ row }) => <PrimaryCell title={row.original.description ?? "-"} /> },
    { accessorKey: "amount", header: () => <div className="text-right">Importe</div>, cell: ({ row }) => <MoneyCell value={money.format(row.original.amount)} format="plain" /> },
  ], []);

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => { if (!openCredit) onOpenChange(next); }}>
        <DialogContent className="sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Cuenta corriente - {customer?.name ?? "-"}</DialogTitle>
            <DialogDescription>{customer?.cuit ?? "Sin CUIT"}</DialogDescription>
          </DialogHeader>

          {customer?.is_occasional ? (
            <div className="flex items-start gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-warning">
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

          <div className="flex flex-wrap justify-end gap-2 [&>button]:min-h-11 [&>a]:min-h-11 md:[&>button]:min-h-9 md:[&>a]:min-h-9">
            {customer && !customer.is_occasional ? <Button asChild variant="outline"><Link to={customerAccountPath(customer.id)}>Abrir estado de cuenta</Link></Button> : <Button variant="outline" disabled>Abrir estado de cuenta</Button>}
            <Button variant="outline" onClick={() => refetch()}>
              <RefreshCw className="mr-2 h-4 w-4" />
              Refrescar
            </Button>
            <Button onClick={() => setOpenCredit(true)} disabled={!customer || customer.is_occasional || Boolean(error) || isLoading}>
              Registrar cobro
            </Button>
          </div>

          <div className="min-w-0 rounded-md border border-border">
            <DataTable tableId="customer-account-detail" pattern="ledger"
              columns={columns} data={entries} getRowId={(entry) => entry.id}
              mobile={{ primary: "description", labels: { business_date: "Fecha", entry_type: "Tipo", origin_type: "Origen", amount: "Importe" } }}
              isLoading={isLoading}
              loadingMessage="Cargando movimientos…"
              errorMessage={error ? "No se pudieron cargar los movimientos." : undefined}
              onRetry={() => void refetch()}
              emptyMessage="No hay movimientos para mostrar"
            />
          </div>
        </DialogContent>
      </Dialog>

      <CustomerAccountCreditDialog
        key={`${companyId}:${customer?.id}`}
        open={openCredit && open && Boolean(customer)}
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
