import { listSupplierOriginals } from "./original-files";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { searchIncludes } from "@/lib/search";
import { fetchAllPages } from "@/lib/supabase-pagination";
import { buildStockRows, type StockItemSource, type StockMovementSource } from "@/features/stock/stockRows";
import type {
  CatalogLine,
  Supplier,
  SupplierCatalog,
  SupplierCatalogVersion,
} from "@/features/suppliers/types";

const contentUnitSchema = z.enum(["UNIT", "MG", "G", "KG", "ML", "CC", "L", "M", "M2", "M3"]);
const semanticSchema = z.object({
  source: z.enum(["EXPLICIT_COLUMN", "PRODUCT_TEXT", "HEADER_CONTEXT", "NOT_DETECTED"]),
  confidence: z.number().finite(),
  evidence: z.array(z.string()),
  warnings: z.array(z.string()),
});
const catalogLineSchema = z.object({
  id: z.string(),
  supplier_code: z.string().nullable(),
  raw_description: z.string(),
  cost: z.number().finite(),
  currency: z.enum(["ARS", "USD"]),
  tax_treatment: z.enum(["INCLUDED", "EXCLUDED", "UNKNOWN"]).catch("UNKNOWN"),
  product_name: z.string().nullish(),
  additional_description: z.string().nullish(),
  presentation_raw: z.string().nullish(),
  package_quantity: z.number().finite().nullish(),
  content_value: z.number().finite().nullish(),
  content_unit: contentUnitSchema.nullish().catch(null),
  semantic_detection: semanticSchema.optional().catch(undefined),
  matched_item_id: z.string().nullish(),
});

function readCatalogLines(rows: unknown[]): CatalogLine[] {
  return rows.map(row => {
    const parsed = catalogLineSchema.safeParse(row);
    if (!parsed.success) throw new Error("El catálogo contiene una fila con precio, moneda o identidad inválidos. Revisá la versión importada.");
    const value = parsed.data;
    // Zod validates required fields at runtime. With the legacy non-strict
    // TypeScript configuration, inference treats those fields as optional.
    return {
      ...value,
      id: value.id!,
      supplier_code: value.supplier_code ?? null,
      raw_description: value.raw_description!,
      cost: value.cost!,
      currency: value.currency!,
      tax_treatment: value.tax_treatment!,
      semantic_detection: value.semantic_detection ? {
        source: value.semantic_detection.source!,
        confidence: value.semantic_detection.confidence!,
        evidence: value.semantic_detection.evidence!,
        warnings: value.semantic_detection.warnings!,
      } : undefined,
    };
  });
}

export async function fetchSuppliers(params: {
  companyId: string;
  statusFilter: "active" | "inactive" | "all";
  search: string;
}) {
  const rows = await fetchAllPages(() => {
    let query = supabase.from("suppliers").select("*").eq("company_id", params.companyId).order("name").order("id");
    if (params.statusFilter === "active") query = query.eq("is_active", true);
    if (params.statusFilter === "inactive") query = query.eq("is_active", false);
    return query;
  }) as Supplier[];
  if (!params.search) return rows;
  return rows.filter((supplier) =>
    searchIncludes(
      [supplier.name, supplier.legal_name, supplier.tax_id, supplier.contact_name, supplier.email, supplier.phone, supplier.whatsapp]
        .filter(Boolean)
        .join(" "),
      params.search,
    ),
  );
}

export async function fetchSupplierCatalogs(companyId: string, supplierId: string) {
  return await fetchAllPages(()=>supabase
    .from("supplier_catalogs")
    .select("id, title, created_at")
    .eq("company_id", companyId)
    .eq("supplier_id", supplierId)
    .order("created_at", { ascending: false }).order("id")) as SupplierCatalog[];
}

export async function fetchSupplierCatalogVersions(companyId: string, supplierId: string) {
  const versions = await fetchAllPages(()=>supabase
    .from("supplier_catalog_versions")
    .select("id, catalog_id, title, imported_at, supplier_document_id")
    .eq("company_id", companyId)
    .eq("supplier_id", supplierId)
    .order("imported_at", { ascending: false })
    .order("id", { ascending: false })) as Array<{
    id: string;
    catalog_id: string;
    title: string | null;
    imported_at: string;
    supplier_document_id: string;
  }>;

  if (versions.length === 0) return [];

  const manifest=await listSupplierOriginals(companyId,supplierId).catch(()=>null);
  const originals=new Map<string,number>((manifest??[]).map(row=>[row.supplier_document_id!,row.byte_size!]));
  const docs=await fetchAllPages(()=>supabase.from("supplier_documents").select("id, file_name, file_type").eq("company_id",companyId).eq("supplier_id",supplierId).order("id"));
  const docsById = new Map((docs ?? []).map((doc) => [doc.id, doc]));

  const countMap: Record<string, number> = {};
  // Exact count without downloading every catalog line or trusting the
  // server's default row cap. Restrict each request to the same tenant.
  for (let start = 0; start < versions.length; start += 8) {
    await Promise.all(versions.slice(start, start + 8).map(async version => {
      const { count, error } = await supabase.from("supplier_catalog_lines")
        .select("id", { count: "exact", head: true })
        .eq("company_id", companyId).eq("supplier_catalog_version_id", version.id);
      if (error) throw error;
      countMap[version.id] = count ?? 0;
    }));
  }



  return versions.map((version) => {
    const doc = docsById.get(version.supplier_document_id);
    return {
      ...version,
      file_name: doc?.file_name ?? "archivo",
      file_type: doc?.file_type ?? "-",
      line_count: countMap[version.id] ?? 0,
      original_status: manifest===null?"UNVERIFIED":originals.has(version.supplier_document_id)?"AVAILABLE":"MISSING",
      original_byte_size:originals.get(version.supplier_document_id),
    };
  }) as SupplierCatalogVersion[];
}

export async function fetchSupplierCatalogLines(params: {
  companyId: string;
  versionId: string;
  search: string;
}) {
  const createQuery = () => supabase
    .from("supplier_catalog_lines")
    .select("id, supplier_code, raw_description, product_name, additional_description, presentation_raw, package_quantity, content_value, content_unit, semantic_detection, cost, currency, tax_treatment, matched_item_id")
    .eq("company_id", params.companyId)
    .eq("supplier_catalog_version_id", params.versionId)
    .order("row_index", { ascending: true, nullsFirst: false }).order("id");

  // Paginate completely instead of silently hiding all rows after 250.
  const rows = readCatalogLines(await fetchAllPages(createQuery));
  if(!params.search) return rows;
  return rows.filter((line) =>
    searchIncludes([line.product_name, line.raw_description, line.presentation_raw, line.supplier_code].filter(Boolean).join(" "), params.search),
  );
}

export async function fetchSupplierReorderContext(params: {
  companyId: string;
  versionId: string;
}) {
  const [lines, items, movements] = await Promise.all([
    fetchAllPages(() =>
      supabase
        .from("supplier_catalog_lines")
        .select("id, supplier_code, raw_description, product_name, additional_description, presentation_raw, package_quantity, content_value, content_unit, semantic_detection, cost, currency, tax_treatment, matched_item_id")
        .eq("company_id", params.companyId)
        .eq("supplier_catalog_version_id", params.versionId)
        .order("row_index", { ascending: true, nullsFirst: false }),
    ),
    fetchAllPages(() =>
      supabase
        .from("items")
        .select("id, name, sku, unit, supplier, brand, model, attributes, category, demand_profile, demand_monthly_estimate")
        .eq("company_id", params.companyId)
        .eq("is_active", true),
    ),
    fetchAllPages(() =>
      supabase
        .from("stock_movements")
        .select("item_id, type, quantity, created_at, items(name, sku, unit, brand, model, attributes, demand_profile, demand_monthly_estimate)")
        .eq("company_id", params.companyId),
    ),
  ]);

  return {
    lines: readCatalogLines(lines),
    stockRows: buildStockRows(items as StockItemSource[], movements as StockMovementSource[]),
  };
}

/** Read live supplier pricing configuration; never infer missing VAT/freight. */
export async function fetchSupplierPricing(companyId: string, supplierId: string) {
  const { data, error } = await supabase.from("suppliers").select("*").eq("company_id", companyId).eq("id", supplierId).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return data as Supplier;
}

// Only metadata here; no per-product stock or costs in the directory.
export async function fetchSupplierDirectoryVersions(companyId: string) {
  const [sources,versions]=await Promise.all([
    fetchAllPages(()=>supabase.from("supplier_catalogs").select("id, supplier_id, title").eq("company_id",companyId).eq("status","ACTIVE").order("id")),
    fetchAllPages(()=>supabase.from("supplier_catalog_versions").select("id, supplier_id, catalog_id, title, imported_at").eq("company_id",companyId).order("imported_at",{ascending:false}).order("id",{ascending:false})),
  ]);
  const bySource=new Map(sources.map(source=>[source.id,source]));
  const bySupplier=new Map<string,{latestTitle:string;latestImportedAt:string;listCount:number}>();
  const seen=new Set<string>();
  for(const version of versions) {
    const source=bySource.get(version.catalog_id);
    if(!source || source.supplier_id!==version.supplier_id || seen.has(source.id)) continue;
    seen.add(source.id);
    const existing=bySupplier.get(version.supplier_id);
    if(existing)existing.listCount++;
    else bySupplier.set(version.supplier_id,{latestTitle:version.title?.trim()||source.title,latestImportedAt:version.imported_at,listCount:1});
  }
  return bySupplier;
}
