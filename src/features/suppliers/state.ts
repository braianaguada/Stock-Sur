import type {
  CatalogLine,
  NormalizeDiagnostics,
  OrderLine,
  ParsePdfProgress,
  Supplier,
  SupplierCatalogVersion,
  SupplierFormState,
} from "@/features/suppliers/types";
import { formatDateTime } from "@/lib/formatters";

export function createEmptySupplierForm(): SupplierFormState {
  return {
    name: "",
    legal_name: "",
    tax_id: "",
    contact_name: "",
    email: "",
    phone: "",
    whatsapp: "",
    address: "",
    notes: "",
    vat_rate: "21",
    freight_rate: "0",
  };
}

export function buildSupplierFormState(supplier: Supplier): SupplierFormState {
  return {
    name: supplier.name,
    legal_name: supplier.legal_name ?? "",
    tax_id: supplier.tax_id ?? "",
    contact_name: supplier.contact_name ?? "",
    email: supplier.email ?? "",
    phone: supplier.phone ?? "",
    whatsapp: supplier.whatsapp ?? "",
    address: supplier.address ?? "",
    notes: supplier.notes ?? "",
    vat_rate: supplier.vat_rate == null ? undefined : String(supplier.vat_rate),
    freight_rate: supplier.freight_rate == null ? undefined : String(supplier.freight_rate),
  };
}

export function createCatalogDialogState() {
  return {
    catalogSearch: "",
    activeVersionId: null as string | null,
    orderItems: {} as Record<string, OrderLine>,
    lineQuantities: {} as Record<string, number>,
    lastDiagnostics: null as NormalizeDiagnostics | null,
    pdfProgress: null as ParsePdfProgress | null,
    selectedCatalogId: "new",
    selectedFile: null as File | null,
    catalogUiTab: "catalogo" as const,
  };
}

export function buildSupplierOrderMessage(params: {
  selectedSupplier: Supplier | null;
  orderLines: OrderLine[];
  activeVersion: SupplierCatalogVersion | null;
  catalogTitleById: Map<string, string>;
}) {
  const { selectedSupplier, orderLines, activeVersion, catalogTitleById } = params;
  if (!selectedSupplier || orderLines.length === 0) return "";

  const versionDate = activeVersion ? formatDateTime(activeVersion.imported_at) : "Sin version";
  const catalogName = activeVersion
    ? catalogTitleById.get(activeVersion.catalog_id) ?? activeVersion.title ?? "Listado"
    : "Sin listado";
  const rows = orderLines.map((line) =>
    `${line.supplier_code ?? "S/COD"} - ${line.raw_description} x ${line.quantity} - ${line.currency} ${line.cost.toLocaleString("es-AR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`,
  );

  return [
    `Proveedor: ${selectedSupplier.name}`,
    `Listado/Version usada: ${catalogName} (${versionDate})`,
    "Items:",
    ...rows,
  ].join("\n");
}

export function groupSupplierVersionsByCatalog(catalogVersions: SupplierCatalogVersion[]) {
  return catalogVersions.reduce<Record<string, SupplierCatalogVersion[]>>((grouped, version) => {
    if (!grouped[version.catalog_id]) grouped[version.catalog_id] = [];
    grouped[version.catalog_id].push(version);
    return grouped;
  }, {});
}

export function selectSupplierCatalogVersionId(
  catalogVersions: SupplierCatalogVersion[],
  currentVersionId: string | null,
) {
  if (currentVersionId && catalogVersions.some((version) => version.id === currentVersionId)) {
    return currentVersionId;
  }

  return catalogVersions.reduce<SupplierCatalogVersion | null>((latest, version) => {
    if (!latest) return version;

    const importedAtComparison = version.imported_at.localeCompare(latest.imported_at);
    if (importedAtComparison > 0) return version;
    if (importedAtComparison < 0) return latest;
    return version.id.localeCompare(latest.id) > 0 ? version : latest;
  }, null)?.id ?? null;
}

export function addCatalogLineToOrder(
  orderItems: Record<string, OrderLine>,
  lineQuantities: Record<string, number>,
  line: CatalogLine,
  explicitQuantity?: number,
) {
  const quantityToAdd = Math.max(1, Math.trunc(explicitQuantity ?? lineQuantities[line.id] ?? 1));
  const current = orderItems[line.id];
  const quantity = current ? current.quantity + quantityToAdd : quantityToAdd;

  return {
    ...orderItems,
    [line.id]: { ...line, quantity },
  };
}

export function normalizeSupplierQuantityInput(value: string) {
  const quantity = Number(value);
  if (!Number.isFinite(quantity)) return null;
  return Math.max(1, Math.trunc(quantity));
}

export function updateOrderItemQuantity(
  orderItems: Record<string, OrderLine>,
  lineId: string,
  quantity: number,
) {
  if (!orderItems[lineId]) return orderItems;

  return {
    ...orderItems,
    [lineId]: { ...orderItems[lineId], quantity },
  };
}

export function removeOrderItemFromState(orderItems: Record<string, OrderLine>, lineId: string) {
  const { [lineId]: _, ...rest } = orderItems;
  return rest;
}
