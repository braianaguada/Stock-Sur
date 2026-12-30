import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_DASHBOARD } from "@/features/index/dashboard-insights";
import Dashboard from "./Index";

const state = vi.hoisted(() => ({ cash: true, currentCompany: { id: "fixture-company" }, fail: false, migrated: true, stock: false, costError: false }));
vi.mock("@/components/AppLayout", () => ({ AppLayout: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ currentCompany: state.currentCompany, companyPermissionCodes: ["cash.view", "stock.view"] }) }));
vi.mock("@/contexts/company-brand-context", () => ({ useCompanyBrand: () => ({ settings: { app_name: "Empresa ficticia" } }) }));
vi.mock("@/features/index/hooks/useDashboardAnalysis", () => ({ useDashboardRanking: () => ({ data: { kind: "unavailable" }, isLoading: false, error: null, refetch: vi.fn() }) }));
vi.mock("@/features/index/hooks/useDashboardAiSummary", () => ({ useDashboardAiSummary: () => ({ data: undefined, isPending: false, mutate: vi.fn() }) }));
vi.mock("@/features/stock/hooks/useStockPurchaseValuation",()=>({useStockPurchaseValuation:()=>({data:state.costError?undefined:{known_value:980000,known_items:1,unvalued_items:2,unreconciled_items:0,positive_items:3},isError:state.costError,isLoading:false,refetch:vi.fn()})}));
vi.mock("@/features/index/hooks/useDashboardStats", () => ({ useDashboardStats: () => ({
  dashboard: { ...EMPTY_DASHBOARD, capabilities: { stock: state.stock, cash: state.cash, customers: false }},
  isLoading: false, isFetching: false, hasData: true, dataUpdatedAt: Date.now(),
  error: null, refetch: vi.fn(),
  periodData: state.fail ? undefined : { timeseries: { metricVersion: state.migrated ? 2 : 1, canViewCash: state.cash, buckets: [
    { periodStart: "2026-12-28", sales: 291, salesCount: 2, collectedSales: 121, creditSales: 200, physicalCashExpected: 101, cashNet: 261, adjustments: -30 },
  ], paymentMethods: [{ method: "EFECTIVO_REMITO", total: 91, count: 1 }, { method: "CUENTA_CORRIENTE", total: 200, count: 1 }] }, products: { metricVersion: 2, totals: {}, topItems: [] } },
  isPeriodLoading: false, periodError: state.fail ? new Error("Unavailable") : null, isPeriodFetching: false,
}) }));

describe("Inicio, operaciones y análisis", () => {
  beforeEach(() => { state.cash = true; state.fail = false; state.migrated = true; state.stock=false; state.costError=false; });
  it("starts on operations and exposes the separately selected analysis workspace", async () => {
    render(<MemoryRouter><Dashboard /></MemoryRouter>);
    expect(screen.getByRole("heading", { name: "Inicio" })).toBeVisible();
    expect(screen.getByText("Ventas y ajustes")).toBeVisible();
    expect(screen.getByText("Efectivo esperado")).toBeVisible();
    expect(screen.getByRole("link", { name: "Caja diaria" })).toHaveAttribute("href", "/cash");
    expect(screen.queryByRole("heading", { name: "Resultado del período" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Análisis" }));
    expect(screen.getByRole("heading", { name: "Período del análisis" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Resultado del período" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Resultado de movimientos" })).toBeVisible();
  });
  it("separates acquisition cost and estimated replacement, including partial coverage",()=>{
    state.stock=true;render(<MemoryRouter><Dashboard /></MemoryRouter>);
    expect(screen.getByText("Capital real registrado")).toBeVisible();
    expect(screen.getByText(/980\.000/)).toBeVisible();
    expect(screen.getAllByText("Valor de reposición estimado").find(el=>!el.closest("details"))).toBeVisible();
    expect(screen.getByText(/2 ítems sin costo/)).toBeVisible();
  });
  it("does not print an acquisition cost when its query fails",()=>{
    state.stock=true;state.costError=true;render(<MemoryRouter><Dashboard /></MemoryRouter>);
    expect(screen.getByText("Capital real registrado")).toBeVisible();
    expect(screen.getByText("Sin verificar")).toBeVisible();
    expect(screen.queryByText(/980\.000/)).not.toBeInTheDocument();
  });
  it.each(["permission", "failure", "migration"] as const)("hides metrics if %s prevents a verified result", scenario => {
    if (scenario === "permission") state.cash = false;
    if (scenario === "failure") state.fail = true;
    if (scenario === "migration") state.migrated = false;
    render(<MemoryRouter><Dashboard /></MemoryRouter>);
    expect(screen.queryByText("Efectivo esperado")).not.toBeInTheDocument();
    expect(screen.queryByText("Ventas y ajustes")).not.toBeInTheDocument();
    if (scenario === "migration") expect(screen.getByText("Ventas antes de ajustes")).toBeVisible();
  });
});
