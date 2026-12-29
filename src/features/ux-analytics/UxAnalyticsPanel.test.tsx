import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { UxAnalyticsPanel } from "./UxAnalyticsPanel";
import { readUxSummary, writeUxState } from "./api";

vi.mock("./context", () => ({
  useUxAnalytics: () => ({ state: { available: true, enabled: true, generation: 1 }, error: false, loading: false, refresh: vi.fn(), choose: vi.fn() }),
}));
vi.mock("./api", () => ({ readUxSummary: vi.fn(), writeUxState: vi.fn() }));

describe("UxAnalyticsPanel canonical tables", () => {
  it("preserves all aggregate counts in shared tables without enabling or sending data", async () => {
    vi.mocked(readUxSummary).mockResolvedValue([
      { control: "items.search", cell: 0, kind: "click", count: 7 },
      { control: "items.save", cell: -1, kind: "start", count: 4 },
      { control: "items.save", cell: -1, kind: "success", count: 3 },
      { control: "items.save", cell: -1, kind: "error", count: 1 },
    ]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><UxAnalyticsPanel companyId="synthetic-company" /></QueryClientProvider>);
    const tables = await screen.findAllByRole("table");
    const controls = tables.find(table => table.getAttribute("data-table-id") === "ux-controls")!;
    const mutations = tables.find(table => table.getAttribute("data-table-id") === "ux-mutations")!;
    expect(controls).toBeDefined();
    expect(mutations).toBeDefined();
    expect(controls).toHaveAttribute("data-table-pattern", "ledger");
    expect(mutations).toHaveAttribute("data-table-pattern", "ledger");
    expect(within(controls).getByRole("cell", { name: "7" })).toBeInTheDocument();
    for (const count of ["4", "3", "1"]) expect(within(mutations).getByRole("cell", { name: count })).toBeInTheDocument();
    expect(writeUxState).not.toHaveBeenCalled();
  });
});
