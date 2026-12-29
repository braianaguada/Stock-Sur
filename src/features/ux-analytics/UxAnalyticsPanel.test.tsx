import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UxAnalyticsPanel } from "./UxAnalyticsPanel";
import { canManageUxAnalytics, readUxSummary, writeUxState } from "./api";

const auth = vi.hoisted(() => ({
  roles: ["superadmin"] as string[], user: { id: "owner" }, actorUser: { id: "owner" },
  session: {}, currentCompany: { id: "synthetic-company", status: "ACTIVE" }, loading: false,
  switchingCompany: false, isImpersonating: false,
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("./context", () => ({
  useUxAnalytics: () => ({ state: { available: true, enabled: true, generation: 1 }, error: false, loading: false, refresh: vi.fn(), choose: vi.fn() }),
}));
vi.mock("./api", () => ({ canManageUxAnalytics: vi.fn(), readUxSummary: vi.fn(), writeUxState: vi.fn() }));

const mount = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><UxAnalyticsPanel companyId="synthetic-company" /></QueryClientProvider>);
};
beforeEach(() => {
  auth.roles = ["superadmin"];
  auth.isImpersonating = false;
  vi.resetAllMocks();
  vi.mocked(canManageUxAnalytics).mockResolvedValue(true);
  vi.mocked(readUxSummary).mockResolvedValue([]);
});
afterEach(cleanup);

describe("UxAnalyticsPanel canonical tables", () => {
  it.each(["admin", "user"])("does not fetch or expose the panel for %s", (role) => {
    auth.roles = [role]; mount();
    expect(screen.queryByText("Medición de experiencia · Privado")).not.toBeInTheDocument();
    expect(canManageUxAnalytics).not.toHaveBeenCalled();
    expect(readUxSummary).not.toHaveBeenCalled();
  });
  it("does not expose an impersonated superadmin", () => {
    auth.isImpersonating = true; mount();
    expect(canManageUxAnalytics).not.toHaveBeenCalled();
    expect(readUxSummary).not.toHaveBeenCalled();
  });
  it("denies a different superadmin and fails closed if the access RPC is missing", async () => {
    vi.mocked(canManageUxAnalytics).mockResolvedValue(false);
    const first = mount();
    await waitFor(() => expect(canManageUxAnalytics).toHaveBeenCalled());
    expect(screen.queryByText("Medición de experiencia · Privado")).not.toBeInTheDocument();
    expect(readUxSummary).not.toHaveBeenCalled();
    first.unmount();
    vi.mocked(canManageUxAnalytics).mockRejectedValue(new Error("RPC missing"));
    mount();
    await waitFor(() => expect(canManageUxAnalytics).toHaveBeenCalledTimes(2));
    expect(screen.queryByText("Medición de experiencia · Privado")).not.toBeInTheDocument();
    expect(readUxSummary).not.toHaveBeenCalled();
  });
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
