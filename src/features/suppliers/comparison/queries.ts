import { fetchAllPages, fetchAllPagesByChunks } from "@/lib/supabase-pagination";
import { supabase } from "@/integrations/supabase/client";
import { normalizeComparisonSearch, type SupplierComparisonOffer } from "@/features/suppliers/comparison/domain";
import type { ContentUnit, TaxTreatment } from "@/lib/importers/catalogImporter";

export interface SupplierComparisonVersionOption {
  id: string;
  supplierId: string;
  supplierName: string;
  listName: string;
  importedAt: string;
  vatRate?: number | null;
  catalogId?: string;
}

export async function fetchSupplierComparisonVersions(companyId: string): Promise<SupplierComparisonVersionOption[]> {
  const [suppliers, catalogs, versions] = await Promise.all([
    fetchAllPages(() => supabase.from("suppliers").select("id, name, vat_rate").eq("company_id", companyId).eq("is_active", true).order("id")),
    fetchAllPages(() => supabase.from("supplier_catalogs").select("id, supplier_id, title").eq("company_id", companyId).eq("status", "ACTIVE").order("id")),
    fetchAllPages(() => supabase.from("supplier_catalog_versions").select("id, catalog_id, supplier_id, title, imported_at").eq("company_id", companyId).order("imported_at", { ascending: false }).order("id")),
  ]);
  const supplierById = new Map(((suppliers ?? []) as unknown as Array<{id:string;name:string;vat_rate?:number|null}>).map((supplier) => [supplier.id, supplier]));
  const catalogById = new Map((catalogs ?? []).map((catalog) => [catalog.id, catalog]));
  return (versions ?? []).flatMap((version) => {
    const catalog = catalogById.get(version.catalog_id);
    const supplier = supplierById.get(version.supplier_id);
    const supplierName = supplier?.name;
    if (!catalog || !supplierName || catalog.supplier_id !== version.supplier_id) return [];
    return [{
      id: version.id,
      supplierId: version.supplier_id,
      supplierName,
      listName: version.title?.trim() || catalog.title,
      importedAt: version.imported_at,
      vatRate: supplier?.vat_rate ?? null,
      catalogId: version.catalog_id,
    }];
  });
}

export async function fetchSupplierComparisonOffers(
  companyId: string,
  selectedVersions: SupplierComparisonVersionOption[],
  search: string,
): Promise<SupplierComparisonOffer[]> {
  const normalizedSearch = normalizeComparisonSearch(search);
  if (selectedVersions.length === 0 || normalizedSearch.length < 2) return [];
  const versionById = new Map(selectedVersions.map((version) => [version.id, version]));
  const versionIds = selectedVersions.map((version) => version.id);
  const terms = normalizedSearch.split(" ").filter((term) => term.length >= 2).slice(0, 6);
  const patterns = [...new Set([normalizedSearch, ...terms])];
  const orFilter = patterns.flatMap((term) => [
    `raw_description.ilike.%${term}%`,
    `normalized_description.ilike.%${term}%`,
    `supplier_code.ilike.%${term}%`,
    `product_name.ilike.%${term}%`,
  ]).join(",");
  // Rank the complete server-filtered result, not the first 300 rows.
  // Chunk IDs to keep GET URLs bounded, and order by stable unique ID for pagination.
  const rows = await fetchAllPagesByChunks(versionIds, ids => supabase
    .from("supplier_catalog_lines")
    .select("id, supplier_catalog_version_id, supplier_code, raw_description, normalized_description, product_name, matched_item_id, cost, currency, tax_treatment, presentation_raw, content_unit, content_value")
    .eq("company_id", companyId)
    .in("supplier_catalog_version_id", ids)
    .or(orFilter)
    .order("id"), 50);
  return rows.flatMap((row) => {
    const version = versionById.get(row.supplier_catalog_version_id);
    if (!version || (row.currency !== "ARS" && row.currency !== "USD") || !Number.isFinite(Number(row.cost)) || Number(row.cost) <= 0) return [];
    return [{
      id: row.id,
      versionId: row.supplier_catalog_version_id,
      supplierId: version.supplierId,
      supplierName: version.supplierName,
      listName: version.listName,
      description: row.raw_description,
      normalizedDescription: row.normalized_description,
      supplierCode: row.supplier_code,
      matchedItemId: row.matched_item_id,
      cost: Number(row.cost),
      vatRate: version.vatRate,
      presentation: row.presentation_raw,
      importedContentValue: row.content_value,
      importedContentUnit: row.content_unit as ContentUnit | null,
      currency: row.currency,
      taxTreatment: (["INCLUDED", "EXCLUDED", "UNKNOWN"].includes(row.tax_treatment)
        ? row.tax_treatment
        : "UNKNOWN") as TaxTreatment,
    } satisfies SupplierComparisonOffer];
  });
}

