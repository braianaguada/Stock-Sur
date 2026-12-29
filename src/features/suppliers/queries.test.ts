import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchSupplierCatalogLines, fetchSuppliers } from "./queries";
const state = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[], ranges: [] as number[] }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => {
      const query = {
        select: () => query, eq: () => query, order: () => query,
        range: async (from: number, to: number) => {
          state.ranges.push(from);
          return { data: state.rows.slice(from, to + 1), error: null };
        },
        limit: async (limit: number) => ({ data: state.rows.slice(0, limit), error: null }),
      };
      return query;
    },
  },
}));

describe("supplier data search", () => {
  beforeEach(() => {
    state.ranges.length = 0;
    state.rows = Array.from({length: 1100}, (_, i) => ({id: String(i), name: i === 1099 ? "Proveedor objetivo" : "Proveedor", product_name: i === 1099 ? "Filtro objetivo" : "Filtro", raw_description: "Filtro", supplier_code: null, cost: 200, currency: "ARS", tax_treatment: "UNKNOWN"}));
  });
  it("finds a supplier beyond the first server-sized page", async () => {
    expect(await fetchSuppliers({ companyId: "company-1", statusFilter: "active", search: "objetivo" })).toEqual([expect.objectContaining({ id: "1099" })]);
    expect(state.ranges).toEqual([0, 1000]);
  });
  it("loads the complete catalog and searches beyond the first page", async () => {
    expect(await fetchSupplierCatalogLines({ companyId: "company-1", versionId: "version-1", search: "objetivo" })).toEqual([expect.objectContaining({ id: "1099" })]);
    expect(await fetchSupplierCatalogLines({ companyId: "company-1", versionId: "version-1", search: "" })).toHaveLength(1100);
  });
});
