import { useMemo, type ReactNode } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { FolderOpen, Pencil, Power, RotateCcw } from "lucide-react";
import { RowActionButton, RowActions } from "@/components/common/RowActions";
import { CountBadge, PrimaryCell, StatusBadge } from "@/components/common/VisualSystem";
import { DataTable } from "@/components/data-table/DataTable";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { normalizeWhatsappNumber } from "@/lib/whatsapp";
import type { Supplier } from "@/features/suppliers/types";

export function SuppliersTable(props: {
  suppliers: Supplier[];
  footer?: ReactNode;
  isLoading: boolean;
  errorMessage?: string;
  onRetry?: () => void;
  onOpenCatalog: (supplier: Supplier) => void;
  onOpenEdit: (supplier: Supplier) => void;
  onDelete: (supplier: Supplier) => void;
  onRestore: (supplierId: string) => void;
}) {
  const { footer, suppliers, isLoading, errorMessage, onRetry, onOpenCatalog, onOpenEdit, onDelete, onRestore } = props;

  const columns = useMemo<ColumnDef<Supplier, unknown>[]>(() => [
    {
      accessorKey: "name",
      header: () => "Proveedor",
      cell: ({ row }) => <PrimaryCell title={row.original.name} />,
    },
    {
      accessorKey: "contact_name",
      header: () => "Contacto",
      cell: ({ row }) => row.original.contact_name ?? "-",
    },
    {
      accessorKey: "email",
      header: () => "Correo",
      cell: ({ row }) => row.original.email ?? "-",
    },
    {
      accessorKey: "whatsapp",
      header: () => "WhatsApp",
      cell: ({ row }) => row.original.whatsapp ? `+${normalizeWhatsappNumber(row.original.whatsapp)}` : "-",
    },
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
          <RowActionButton label="Catálogos" tone="view" onClick={() => onOpenCatalog(row.original)}>
            <FolderOpen className="h-4 w-4" />
          </RowActionButton>
          <RowActionButton label="Editar" tone="edit" onClick={() => onOpenEdit(row.original)}>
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
          )}
        </RowActions>
      ),
      meta: {
        className: "w-[148px] text-right",
        cellClassName: "text-right",
      },
    },
  ], [onDelete, onOpenCatalog, onOpenEdit, onRestore]);

  return (
    <Card className="min-w-0 overflow-hidden border-0 bg-transparent shadow-none md:border md:border-border/70 md:bg-card">
      <CardHeader className="sr-only">
        <div className="space-y-1">
          <CardTitle>Directorio de proveedores</CardTitle>
        </div>
        <CountBadge>{suppliers.length} {suppliers.length === 1 ? "registro" : "registros"}</CountBadge>
      </CardHeader>
      <CardContent className="min-w-0 p-0">
        <DataTable tableId="suppliers-list" pattern="list" mobile={{primary:"name",labels:{"contact_name":"Contacto","email":"Correo","whatsapp":"WhatsApp","is_active":"Estado"}}}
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
