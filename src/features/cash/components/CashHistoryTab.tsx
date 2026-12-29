import { useMemo } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { DataTable } from "@/components/data-table/DataTable";
import { DataTablePagination } from "@/components/data-table/DataTablePagination";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatBusinessDate, formatDateTime } from "@/lib/formatters";
import { MoneyCell, StatusBadge } from "@/components/common/VisualSystem";
import type { CashClosureHistoryRow } from "../types";
import { HistoryFilterBar } from "./CashViewFilters";
import type { HistoryFilters } from "../lib/view-filters";

type CashHistoryTabProps = {
  closuresHistory: CashClosureHistoryRow[];
  totalItems: number;
  dayCount: number;
  filters: HistoryFilters;
  onFiltersChange: (value: HistoryFilters)=>void;
  onConsultDay: (date:string)=>void;
  onOpenSummary: (closureId: string) => void;
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  pageSize: number;
  pageSizeOptions: readonly number[];
  onPageSizeChange: (value:number)=>void;
};
export function CashHistoryTab({closuresHistory,totalItems,dayCount,filters,onFiltersChange,onConsultDay,onOpenSummary,page,totalPages,onPageChange,pageSize,pageSizeOptions,onPageSizeChange}:CashHistoryTabProps) {
  const columns = useMemo<ColumnDef<CashClosureHistoryRow,unknown>[]>(()=>[
    {accessorKey:"business_date",header:"Jornada",cell:({row})=><strong>{formatBusinessDate(row.original.business_date)}</strong>},
    {accessorKey:"status",header:"Estado",cell:({row})=><StatusBadge tone={row.original.status==="CERRADO"?"success":"warning"}>{row.original.status==="CERRADO"?"Cerrado":"Abierto"}</StatusBadge>},
    {accessorKey:"closed_at",header:"Fecha de corte",cell:({row})=>row.original.closed_at?formatDateTime(row.original.closed_at):"Sin cierre"},
    {accessorKey:"expected_sales_total",header:"Total ventas",cell:({row})=><MoneyCell value={Number(row.original.expected_sales_total)}/>},
    {accessorKey:"expected_cash_to_render",header:"Efectivo esperado",cell:({row})=><MoneyCell value={Number(row.original.expected_cash_to_render)}/>},
    {accessorKey:"counted_cash_total",header:"Contado",cell:({row})=>row.original.counted_cash_total==null?"Sin conteo":<MoneyCell value={Number(row.original.counted_cash_total)}/>},
    {accessorKey:"cash_difference",header:"Diferencia",cell:({row})=>row.original.cash_difference==null?"Sin dato":<MoneyCell value={Number(row.original.cash_difference)} className={Number(row.original.cash_difference)!==0?"text-destructive":""}/>},
    {id:"actions",header:"Acciones",cell:({row})=><div className="flex flex-wrap justify-end gap-2"><Button variant="outline" size="sm" onClick={()=>onOpenSummary(row.original.id)}>Ver resumen</Button><Button variant="ghost" size="sm" onClick={()=>onConsultDay(row.original.business_date)}>Consultar día</Button></div>},
  ],[onOpenSummary,onConsultDay]);
  return <Card className="min-w-0 shadow-none">
    <CardHeader className="pb-3"><CardTitle>Historial de cierres</CardTitle><p className="text-xs text-muted-foreground">{totalItems} visibles de {dayCount} registros. Los cierres guardados conservan su corte.</p></CardHeader>
    <HistoryFilterBar filters={filters} onChange={onFiltersChange}/>
    <CardContent className="p-0">
      <DataTable tableId="cash-closure-history" pattern="list" columns={columns} data={closuresHistory} mobile={{primary:"business_date",labels:{status:"Estado",closed_at:"Corte",expected_sales_total:"Ventas al cierre",expected_cash_to_render:"Esperado",counted_cash_total:"Contado",cash_difference:"Diferencia"}}} emptyMessage={dayCount?"No hay cierres con estos filtros.":"Todavía no hay cierres guardados."}/>
      {totalItems>0&&<DataTablePagination page={page} totalPages={totalPages} totalItems={totalItems} rangeStart={(page-1)*pageSize+1} rangeEnd={Math.min(page*pageSize,totalItems)} pageSize={pageSize} pageSizeOptions={pageSizeOptions} onPageChange={onPageChange} onPageSizeChange={onPageSizeChange} itemLabel="cierres"/>}
    </CardContent>
  </Card>;
}
