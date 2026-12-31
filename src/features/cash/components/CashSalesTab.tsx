import { Close as DialogClose } from "@radix-ui/react-dialog";
import { useMemo } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Ban, FileText, MoreHorizontal, NotebookText, ReceiptText } from "lucide-react";
import { DataTable } from "@/components/data-table/DataTable";
import { DataTablePagination } from "@/components/data-table/DataTablePagination";
import { MoneyCell, PrimaryCell, StatusBadge } from "@/components/common/VisualSystem";
import { Button } from "@/components/ui/button";
import { RowActionButton, RowActions } from "@/components/common/RowActions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogActionGrid, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { MovementFilterBar } from "./CashViewFilters";
import { formatCashTime, type MovementFilters } from "../lib/view-filters";
import { formatMoney } from "@/lib/formatters";
import { PAYMENT_LABEL, RECEIPT_LABEL, STATUS_LABEL } from "../constants";
import type { CashMovementRow, SituationFilter } from "../types";
import { getClosureSituationWithClosure } from "../utils";
import { canShowCreateBillingDraftAction } from "@/features/billing/lib/draft";

type CashSalesTabProps = {
  readOnly?: boolean;
  filteredSales: CashMovementRow[];
  dayCount: number;
  filteredNet: number;
  filters: MovementFilters;
  onFiltersChange: (filters: MovementFilters) => void;
  salesLoading: boolean;
  situationFilter: SituationFilter;
  onSituationFilterChange: (value: SituationFilter) => void;
  effectiveClosure: { status: string; closed_at: string | null } | null;
  onOpenDetail: (sale: CashMovementRow) => void;
  onCancelSale: (saleId: string) => void;
  canCancelSale: (sale: CashMovementRow) => boolean;
  cancelPending: boolean;
  billingEnabled: boolean;
  billedSourceIds: ReadonlySet<string>;
  canCreateBillingDraft: boolean;
  onCreateBillingDraft: (sale: CashMovementRow) => void;
  onCreateInvoiceADraft: (sale: CashMovementRow) => void;
  getInvoiceAReadiness: (sale: CashMovementRow) => { allowed: boolean; reasons: string[] };
  createBillingDraftPending: boolean;
  page: number;
  totalPages: number;
  totalItems: number;
  onPageChange: (page: number) => void;
  pageSize: number;
  pageSizeOptions: readonly number[];
  onPageSizeChange: (pageSize: number) => void;
};

export function CashSalesTab({
  readOnly = false,
  filteredSales, dayCount, filteredNet, filters, onFiltersChange,
  salesLoading,
  situationFilter,
  onSituationFilterChange,
  effectiveClosure,
  onOpenDetail,
  onCancelSale,
  canCancelSale,
  cancelPending,
  billingEnabled,
  billedSourceIds,
  canCreateBillingDraft,
  onCreateBillingDraft,
  onCreateInvoiceADraft,
  getInvoiceAReadiness,
  createBillingDraftPending,
  page,
  totalPages,
  totalItems,
  onPageChange,
  pageSize,
  pageSizeOptions,
  onPageSizeChange,
}: CashSalesTabProps) {
  const columns = useMemo<ColumnDef<CashMovementRow, unknown>[]>(() => [
    {
      accessorKey: "sold_at",
      header: () => "Hora",
      cell: ({ row }) => <span className="whitespace-nowrap font-mono text-xs">{formatCashTime(row.original.sold_at)}</span>,
      meta: { className: "w-[78px]", },
    },
    {
      accessorKey: "customer_name_snapshot",
      header: () => "Cliente",
      cell: ({ row }) => (
        <PrimaryCell title={row.original.customer_name_snapshot ?? "Consumidor final"} className="max-w-[160px]" />
      ),
      meta: { className: "w-[170px]", },
    },
    {
      accessorKey: "payment_method",
      header: () => "Pago",
      cell: ({ row }) => <span className="text-sm">{row.original.movement_kind==="ADJUSTMENT"?"Sin medio atribuido":PAYMENT_LABEL[row.original.payment_method]}</span>,
      meta: { className: "w-[132px]", },
    },
    {
      accessorKey: "receipt_kind",
      header: () => "Comprobante",
      cell: ({ row }) => (
        <div className="min-w-0 text-sm">
          <p>{row.original.receipt_kind==="REMITO_DEVOLUCION"?"Remito devolución":row.original.receipt_kind==="PENDIENTE"?"Sin asignar":RECEIPT_LABEL[row.original.receipt_kind]}</p>
          {row.original.receipt_reference && row.original.receipt_reference!==RECEIPT_LABEL[row.original.receipt_kind] ? <p className="break-words font-mono text-xs text-muted-foreground">{row.original.receipt_reference}</p> : null}
        </div>
      ),
      meta: { className: "w-[150px]", },
    },
    {
      id: "movement_kind", header: () => "Tipo",
      cell: ({row}) => row.original.movement_kind === "ADJUSTMENT" ? <StatusBadge tone="info">Devolución</StatusBadge> : <span>Venta</span>,
    },
    {
      accessorKey: "status", header: () => "Estado",
      cell: ({row}) => <StatusBadge tone={row.original.status === "ANULADA" ? "muted" : row.original.status === "PENDIENTE_COMPROBANTE" ? "warning" : "success"}>{STATUS_LABEL[row.original.status]}</StatusBadge>,
    },
    {
      id: "closure_situation",
      header: () => "Situación",
      cell: ({ row }) => {
        const closureSituation = getClosureSituationWithClosure(row.original, effectiveClosure);
        return (
          <span className={closureSituation.label==="En caja cerrada"?"text-success text-xs":closureSituation.label==="Anulada"?"text-muted-foreground text-xs":"text-warning text-xs"}>{closureSituation.label}</span>
        );
      },
      meta: { className: "w-[132px]", },
    },
    {
      accessorKey: "display_amount",
      header: () => <div className="text-right">Importe</div>,
      cell: ({ row }) => (
        <MoneyCell
          value={Number(row.original.display_amount)}
          className={row.original.display_amount < 0 ? "text-right text-destructive" : "text-right"}
        />
      ),
      meta: { className: "w-[132px]", },
    },
    {
      id: "actions",
      header: () => <div className="text-right">Acciones</div>,
      cell: ({ row }) => {
        const sale = row.original;
        const canDraft = canShowCreateBillingDraftAction({
          billingEnabled,
          canCreate: canCreateBillingDraft,
          sale,
          billedSourceIds,
        });
        const canCancel = sale.movement_kind === "SALE" && sale.status !== "ANULADA" && canCancelSale(sale);
        return (
        <RowActions>
          <RowActionButton label="Ver detalle" tone="view" onClick={() => onOpenDetail(sale)}>
            <NotebookText className="h-4 w-4" />
          </RowActionButton>
          {!readOnly && (canDraft || canCancel) ? (
            <Dialog>
              <DialogTrigger asChild>
                <Button type="button" size="icon" variant="ghost" className="h-10 w-10 rounded-lg" aria-label="Más acciones" title="Más acciones">
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DialogTrigger>
              <DialogContent aria-describedby={undefined} className="sm:max-w-sm">
                <DialogHeader>
                  <DialogTitle>Acciones del movimiento</DialogTitle>
                </DialogHeader>
                <DialogActionGrid>
          {canDraft ? (
            <>
              <DialogClose asChild><Button
                type="button"
                variant="ghost"
                aria-label="Crear borrador Factura B"
                title="Crear borrador Factura B"
                onClick={() => onCreateBillingDraft(row.original)}
                disabled={createBillingDraftPending}
              >
                <ReceiptText className="h-4 w-4" />
                <span>Crear borrador Factura B</span>
              </Button></DialogClose>
              {(() => {
                const readiness = getInvoiceAReadiness(sale);
                return (
                  <DialogClose asChild><Button
                    type="button"
                    variant="ghost"
                    aria-label="Crear borrador Factura A"
                    title={readiness.allowed ? "Crear borrador Factura A" : `Factura A bloqueada: ${readiness.reasons[0] ?? "cliente no elegible"}`}
                    onClick={() => onCreateInvoiceADraft(sale)}
                    disabled={createBillingDraftPending || !readiness.allowed}
                  >
                    <FileText className="h-4 w-4" />
                    <span>Crear borrador Factura A</span>
                  </Button></DialogClose>
                );
              })()}
            </>
          ) : null}
          {canCancel ? (
            <DialogClose asChild><Button
              type="button"
              variant="ghost"
              className="text-destructive"
              onClick={() => onCancelSale(sale.id)}
              disabled={cancelPending || !canCancelSale(sale)}
            >
              <Ban className="h-4 w-4" />
              <span>Anular venta</span>
            </Button></DialogClose>
          ) : null}
                </DialogActionGrid>
              </DialogContent>
            </Dialog>
          ) : null}
        </RowActions>
        );
      },
      meta: { className: "w-[96px]", },
    },
  ], [
    readOnly,
    billedSourceIds,
    billingEnabled,
    cancelPending,
    canCancelSale,
    canCreateBillingDraft,
    createBillingDraftPending,
    effectiveClosure,
    onCancelSale,
    onCreateBillingDraft,
    onCreateInvoiceADraft,
    getInvoiceAReadiness,
    onOpenDetail,
  ]);

  return (
    <Card className="min-w-0 border-border/70 shadow-none">
      <CardHeader className="gap-2 pb-3">
        <CardTitle>Movimientos del día</CardTitle>
        <p className="text-xs text-muted-foreground">{totalItems} visibles de {dayCount} movimientos · Importe neto visible (sin anuladas): <strong className="tabular-nums">{formatMoney(filteredNet)}</strong>. No depende de la página.</p>
      </CardHeader>
      <MovementFilterBar filters={filters} onChange={onFiltersChange} situation={situationFilter} onSituationChange={onSituationFilterChange}/>
      <CardContent className="p-0">
      {salesLoading || filteredSales.length > 0 ? (
        <div className="min-w-0">
          <DataTable tableId="cash-sales-list" pattern="list" mobile={{primary:"customer_name_snapshot",labels:{"sold_at":"Hora","display_amount":"Importe","payment_method":"Pago","receipt_kind":"Comprobante","closure_situation":"Situación","movement_kind":"Tipo","status":"Estado"}}}
            columns={columns}
            data={filteredSales}
            isLoading={salesLoading}
            loadingMessage="Cargando ventas..."
            emptyMessage="Todavia no hay ventas registradas para esta fecha."
            className="table-auto"
          />
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-border/70 bg-[hsl(var(--panel))]/32 p-8 text-center">
          <p className="text-base font-semibold text-foreground">{dayCount ? "No hay movimientos con estos filtros" : "Sin movimientos cargados"}</p>
        </div>
      )}
      {filteredSales.length > 0 ? (
        <div>
          <DataTablePagination
            page={page}
            totalPages={totalPages}
            totalItems={totalItems}
            rangeStart={totalItems === 0 ? 0 : (page - 1) * pageSize + 1}
            rangeEnd={totalItems === 0 ? 0 : Math.min(page * pageSize, totalItems)}
            pageSize={pageSize}
            pageSizeOptions={pageSizeOptions}
            onPageChange={onPageChange}
            onPageSizeChange={onPageSizeChange}
            itemLabel="movimientos"
          />
        </div>
      ) : null}
      </CardContent>
    </Card>
  );
}
