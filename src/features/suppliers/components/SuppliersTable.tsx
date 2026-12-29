import { useMemo, type ReactNode } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Pencil, Power, RotateCcw } from "lucide-react";
import { RowActionButton, RowActions } from "@/components/common/RowActions";
import { CountBadge, PrimaryCell, StatusBadge } from "@/components/common/VisualSystem";
import { DataTable } from "@/components/data-table/DataTable";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/formatters";
import type { Supplier } from "@/features/suppliers/types";

export function SuppliersTable(props: {
  suppliers: Supplier[];
  footer?: ReactNode;
  isLoading: boolean;
  versions?:Map<string,{latestTitle:string;latestImportedAt:string;listCount:number}>;
  versionsAvailable?:boolean;
  orderCounts?:Map<string,number>;
  ordersAvailable?:boolean;
  canEdit?:boolean;
  errorMessage?: string;
  onRetry?: () => void;
  onOpenCatalog: (supplier: Supplier) => void;
  onOpenEdit: (supplier: Supplier) => void;
  onDelete: (supplier: Supplier) => void;
  onRestore: (supplierId: string) => void;
}) {
  const { footer, suppliers, isLoading, errorMessage, onRetry, onOpenCatalog, onOpenEdit, onDelete, onRestore,versions,versionsAvailable,orderCounts,ordersAvailable,canEdit=true } = props;

  const columns = useMemo<ColumnDef<Supplier, unknown>[]>(() => [
    {
      accessorKey: "name",
      header: () => "Proveedor",
      cell: ({ row }) => <PrimaryCell title={row.original.name} metadata={row.original.contact_name??row.original.legal_name??undefined}/>,
    },
    {id:"latest_list",header:"Última lista",cell:({row})=>{
      const metadata=versions?.get(row.original.id);
      return metadata?<PrimaryCell title={metadata.latestTitle} metadata={formatDateTime(metadata.latestImportedAt)}/>:<span className="text-sm text-muted-foreground">{versionsAvailable?"Sin lista publicada":"—"}</span>;
    }},
    {id:"catalogs",header:"Catálogos",cell:({row})=><span className="tabular-nums">{versionsAvailable?(versions?.get(row.original.id)?.listCount??0):"—"}</span>},
    {id:"orders",header:"Órdenes abiertas",cell:({row})=>ordersAvailable?<span className="tabular-nums">{orderCounts?.get(row.original.id)??0}</span>:<span className="text-muted-foreground">—</span>},
    {
      accessorKey: "is_active",
      header: () => "Estado",
      cell: ({ row }) => (
        <StatusBadge tone={row.original.is_active ? "success" : "muted"}>
          {row.original.is_active ? "Activo" : "Inactivo"}
        </StatusBadge>
      ),
    },
    {
      id: "actions",
      header: () => "Acciones",
      cell: ({ row }) => (
        <RowActions>
          <Button size="sm" variant="outline" aria-label="Catálogos" onClick={()=>onOpenCatalog(row.original)}>Abrir</Button>
          {canEdit&&<><RowActionButton label="Editar" tone="edit" onClick={() => onOpenEdit(row.original)}>
            <Pencil className="h-4 w-4" />
          </RowActionButton>
          {row.original.is_active ? (
            <RowActionButton label="Desactivar" tone="warning" onClick={() => onDelete(row.original)}>
              <Power className="h-4 w-4" />
            </RowActionButton>
          ) : (
            <RowActionButton label="Reactivar" tone="success" onClick={() => onRestore(row.original.id)}>
              <RotateCcw className="h-4 w-4" />
            </RowActionButton>
          )}</>}
        </RowActions>
      ),
      meta: {
        className: "w-[148px] text-right",
        cellClassName: "text-right",
      },
    },
  ], [onDelete, onOpenCatalog, onOpenEdit, onRestore,versions,versionsAvailable,orderCounts,ordersAvailable,canEdit]);

  return (
    <Card className="min-w-0 overflow-hidden border-0 bg-transparent shadow-none md:border md:border-border/70 md:bg-card">
      <CardHeader className="sr-only">
        <div className="space-y-1">
          <CardTitle>Directorio de proveedores</CardTitle>
        </div>
        <CountBadge>{suppliers.length} {suppliers.length === 1 ? "registro" : "registros"}</CountBadge>
      </CardHeader>
      <CardContent className="min-w-0 p-0">
        <DataTable tableId="suppliers-list" pattern="list" mobile={{primary:"name",labels:{"latest_list":"Última lista","catalogs":"Catálogos","orders":"Órdenes abiertas","is_active":"Estado"}}}
          columns={columns}
          data={suppliers}
          isLoading={isLoading}
          loadingMessage="Cargando proveedores..."
          errorMessage={errorMessage}
          onRetry={onRetry}
          emptyMessage="No hay proveedores que coincidan con los filtros."
        />
      </CardContent>
      {footer}
    </Card>
  );
}
