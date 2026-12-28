import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useImportsFlow } from "./useImportsFlow";

const mocks = vi.hoisted(() => ({
  writes: [] as { table: string; rows: unknown }[],
  readFile: vi.fn(),
  failedOnce: false,
}));
vi.mock("@/lib/importParser", () => ({ parseImportFile: mocks.readFile }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => {
      const query = {
        select: vi.fn(() => query), eq: vi.fn(() => query), order: vi.fn(() => query),
        then: (resolve: (value: unknown) => void) => resolve(table === "price_lists"
          ? { data: [{ id: "list-1", name: "Lista Uno" }], error: null }
          : { count: 1, error: null }),
        range: vi.fn(async () => ({ data: [], error: null })),
        upsert: vi.fn(async (rows: unknown) => {
          mocks.writes.push({ table, rows });
          if (table === "price_list_lines" && !mocks.failedOnce) {
            mocks.failedOnce = true;
            return { error: { message: "respuesta de red perdida" } };
          }
          return { error: null };
        }),
      };
      return query;
    }
  },
}));

describe("import retry uses same attempt IDs", () => {
  beforeEach(() => {
    mocks.writes.length = 0;
    mocks.failedOnce = false;
    mocks.readFile.mockResolvedValue({ headers: ["nombre", "precio"], rows: [{ nombre: "Caño", precio: "100" }, { nombre: "inválido", precio: "" }] });
  });
  it("retries the exact saved version and rows after an unknown commit", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useImportsFlow({ currentCompanyId: "company-1", toast: vi.fn() }), { wrapper });
    await waitFor(() => expect(result.current.priceLists.length).toBe(1));
    act(() => result.current.setSelectedPriceListId("list-1"));
    await act(() => result.current.handleFileUpload(new File(["x"], "lista.csv")));
    act(() => result.current.setMapping({ description: "nombre", price: "precio", supplier_code: "__none__" }));
    act(() => result.current.goPreview());
    expect(result.current.validRows.length).toBe(1);
    expect(result.current.issues.length).toBe(1);
    act(() => result.current.importMutation.mutate());
    await waitFor(() => expect(result.current.importMutation.isError).toBe(true));
    expect(result.current.hasStartedWrite).toBe(true);
    act(() => result.current.importMutation.mutate());
    await waitFor(() => expect(result.current.step).toBe("done"));
    expect(mocks.writes).toHaveLength(4);
    expect(mocks.writes[0]).toEqual(mocks.writes[2]);
    expect(mocks.writes[1]).toEqual(mocks.writes[3]);
    expect(result.current.result).toEqual({ total: 1, matched: 0 });
  });
});
