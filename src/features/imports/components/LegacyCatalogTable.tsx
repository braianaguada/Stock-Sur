import { useMemo } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { DataTable } from "@/components/data-table/DataTable";
import { SALE_UNIT_OPTIONS,normalizeSaleUnit } from "@/lib/stock-quantity";
import { Select,SelectTrigger,SelectValue,SelectContent,SelectItem } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { CategoryBadge, PrimaryCell,StatusBadge } from "@/components/common/VisualSystem";

export type LegacyCatalogTableRow = {
  id: string;
  codigo: string;
  articulo: string;
  medida: string;
  rubro: string;
  state?: "NEW"|"EXISTING"|"DUPLICATE"|"INVALID";
  row_index?: number;
};

type LegacyCatalogTableProps = {
  rows: LegacyCatalogTableRow[];
  selectedIds: Set<string>;
  onUnitChange?: (id:string,unit:string)=>void;
  onSelectionChange: (id: string, checked: boolean) => void;
};

export function LegacyCatalogTable({
  rows,
  selectedIds,
  onSelectionChange,onUnitChange,
}: LegacyCatalogTableProps) {
  const columns = useMemo<ColumnDef<LegacyCatalogTableRow, unknown>[]>(() => [
    {
      id: "selected",
      header: () => "Sel.",
      cell: ({ row }) => (
        <Checkbox
          aria-label={`Seleccionar fila ${row.original.row_index??row.original.id}`}
          disabled={Boolean(onUnitChange)&&row.original.state!=="NEW"}
          checked={selectedIds.has(row.original.id)}
          onCheckedChange={(checked) => onSelectionChange(row.original.id, checked === true)}
        />
      ),
      meta: {
        className: "w-[56px]",
      },
    },
    {
      accessorKey: "articulo",
      header: () => "Artículo",
      cell: ({ row }) => <PrimaryCell title={row.original.articulo} metadata={`Código ${row.original.codigo || "sin código"} · Fila ${row.original.row_index??row.original.id}`} />,
    },
    {
      accessorKey: "medida",
      header: () => "Medida",
      cell:({row})=>onUnitChange?<Select value={(SALE_UNIT_OPTIONS as readonly string[]).includes(normalizeSaleUnit(row.original.medida))?normalizeSaleUnit(row.original.medida):""} onValueChange={v=>onUnitChange(row.original.id,v)}><SelectTrigger aria-label={`Unidad de fila ${row.original.id}`}><SelectValue placeholder={row.original.medida||"Elegir unidad"}/></SelectTrigger><SelectContent>{SALE_UNIT_OPTIONS.map(u=><SelectItem key={u} value={u}>{u}</SelectItem>)}</SelectContent></Select>:row.original.medida,
    },
    {
      accessorKey: "rubro",
      header: () => "Rubro",
      cell: ({ row }) => row.original.rubro ? <CategoryBadge>{row.original.rubro}</CategoryBadge> : "-",
    },
    {accessorKey:"state",header:"Resultado",cell:({row})=><StatusBadge tone={row.original.state==="NEW"?"success":row.original.state==="INVALID"||row.original.state==="DUPLICATE"?"danger":"muted"}>{row.original.state?({NEW:"Alta nueva",EXISTING:"Existente",DUPLICATE:"Duplicado",INVALID:"Inválida"})[row.original.state]:"Por revisar"}</StatusBadge>},
  ], [onSelectionChange, selectedIds,onUnitChange]);

  return <DataTable tableId="legacy-catalog-preview" pattern="import" mobile={{primary:"articulo",labels:{selected:"Selección",medida:"Unidad",rubro:"Rubro",state:"Resultado"}}} columns={columns} data={rows} emptyMessage="Sin filas para mostrar" />;
}
