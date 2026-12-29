import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { useTechniciansPage } from "./useTechniciansPage";

const fixture = vi.hoisted(() => {
  const rows = Array.from({ length: 1001 }, (_, i) => ({
    id: String(i), name: i === 1000 ? "Ángel del Sur" : "Técnico " + i,
    phone: null, notes: null, is_active: i !== 1000,
  }));
  const range = vi.fn(async (from: number, to: number) => ({ data: rows.slice(from, to + 1), error: null }));
  const query = { select: vi.fn(), eq: vi.fn(), order: vi.fn(), range };
  query.select.mockReturnValue(query); query.eq.mockReturnValue(query); query.order.mockReturnValue(query);
  return { range, query };
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => fixture.query } }));
describe("technician roster filters", () => {
  it("finds an inactive technician beyond the first 1000 rows, with accent-insensitive search and no repeated fetch", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useTechniciansPage({ companyId: "company-fixture", userId: "user-fixture", toast: vi.fn() }),
      { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
    await waitFor(() => expect(result.current.technicians).toHaveLength(1000));
    act(() => { result.current.setStatusFilter("inactive"); result.current.setSearch("angel"); });
    await waitFor(() => expect(result.current.technicians.map(row => row.name)).toEqual(["Ángel del Sur"]));
    expect(fixture.range).toHaveBeenCalledTimes(2);
  });
});
