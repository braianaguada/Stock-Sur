import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AnalysisProducts } from "./AnalysisProducts";
import type { ComponentProps } from "react";

const mocked = vi.hoisted(() => ({ kind: "v3", error: null as Error | null, caps: true }));
vi.mock("../hooks/useDashboardAnalysis", () => ({
  useDashboardRanking: () => ({
    data: mocked.kind === "v3" ? { kind: "v3", data: { metricVersion: 3, rows: [{
      itemId: "11111111-1111-4111-8111-111111111111", name: "Compresor", sku: "A", unit: "un", quantity: 5, revenue: 500, knownCost: 200, knownGrossProfit: 200, knownCostLines: 1, lineCount: 2, cost: null, grossProfit: null, sharePct: 100,
    }], totals: { revenue: 500, knownCostLines: 1, lineCount: 2, knownGrossProfit: 200 }, totalRows: 13, availableUnits: ["un", "m", "Sin unidad"], availableCategories: ["A"], categories: [{ category: "A", revenue: 500 }], customers: [{ name: "Demo privado", revenue: 240 }], capabilities: { customers: mocked.caps, stock: mocked.caps } } } : mocked.kind === "unavailable" ? { kind: "unavailable" } : undefined,
    isLoading: false, error: mocked.error, refetch: vi.fn(),
  }),
  useDashboardProductDetail: () => ({ data: { kind: "v3", data: { metricVersion: 3, product: { itemId: "11111111-1111-4111-8111-111111111111", name: "Compresor", sku: "A", unit: "un", quantity: 5, revenue: 500, quantityIssued: 6, quantityReturned: 1, issuedRevenue: 600, returnedRevenue: 100, knownCost: 200, knownGrossProfit: 200, knownNetRevenue: 400, knownCostLines: 1, lineCount: 2 }, buckets: [], documents: [{ documentId: "doc-a", documentType: "REMITO_DEVOLUCION", number: 1, pointOfSale: 7, issueDate: "2026-12-28", quantity: -1, revenue: -100 }], capabilities: { documents: mocked.caps, stock: mocked.caps }, documentTotal: 1 } }, isLoading: false, error: null, refetch: vi.fn() }),
}));
const setup = (overrides: Partial<ComponentProps<typeof AnalysisProducts>> = {}) => {
  const props: ComponentProps<typeof AnalysisProducts> = {
    ctx: { companyId: "company-a", period: { from: "2026-12-01", to: "2026-12-29" }, allowed: true, scope: "user" },
    base: { timeseries: {}, products: { metricVersion: 2, totals: { revenue: 800 }, topItems: [{ name: "Producto v2", itemId: "b", sku: "B", unit: "m", quantity: 2, revenue: 400 }] } },
    options: { rank: "revenue", page: 1, unit: null, category: null }, setOptions: vi.fn(), select: vi.fn(), canViewCustomers: true, canViewDocuments: true, canViewStock: true,
    ...overrides,
  };
  render(<MemoryRouter><AnalysisProducts {...props} /></MemoryRouter>);
  return props;
};
describe("product ranking and detail", () => {
  beforeEach(() => { mocked.kind = "v3"; mocked.error = null; mocked.caps = true; });
  it("opens detail and requests true quantity ranking with a valid unit; real filtered paging", () => {
    const props = setup();
    expect(screen.getByText("Compresor")).toBeVisible();
    expect(screen.getByText("Parcial")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Por cantidad" }));
    expect(props.setOptions).toHaveBeenCalledWith({ rank: "quantity", unit: "un", category: null, page: 1 });
    fireEvent.click(screen.getByRole("button", { name: "Ver detalle de Compresor un" }));
    expect(props.select).toHaveBeenCalledWith({ id: "11111111-1111-4111-8111-111111111111", unit: "un", page: 1 });
    fireEvent.click(screen.getByRole("button", { name: "Siguiente" }));
    expect(props.setOptions).toHaveBeenCalledWith({ rank: "revenue", unit: null, category: null, page: 2 });
  });
  it("uses real v2 ranking only if RPC explicitly absent, and disables unsupported controls", () => {
    mocked.kind = "unavailable";
    setup();
    expect(screen.getByText("Producto v2")).toBeVisible();
    expect(screen.getByRole("button", { name: "Por cantidad" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Ver detalle de Producto v2 m" })).toBeDisabled();
    expect(screen.getByText(/consulta ampliada de productos aún no está disponible/)).toBeVisible();
  });
  it("does not use v2 as a silent fallback on ordinary request failure", () => {
    mocked.kind = "error"; mocked.error = new Error("503");
    setup();
    expect(screen.queryByText("Producto v2")).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("No se pudo cargar");
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeEnabled();
  });
  it("does not display customer concentration without both capability and access", () => {
    mocked.caps = false; setup();
    expect(screen.queryByText("Demo privado")).not.toBeInTheDocument();
    expect(screen.getByText("Requiere permiso de Clientes.")).toBeVisible();
  });
  it("keeps detail documents and signed returns accessible with permission", () => {
    const props = setup({ selected: { id: "11111111-1111-4111-8111-111111111111", unit: "un", page: 1 } });
    expect(screen.getByRole("heading", { name: "Compresor" })).toBeVisible();
    expect(screen.getByText("Devolución")).toBeVisible();
    expect(screen.getByRole("link", { name: "Ver documento" })).toHaveAttribute("href", "/documents?document_id=doc-a");
    fireEvent.click(screen.getByRole("button", { name: "Volver al ranking" }));
    expect(props.select).toHaveBeenCalledWith(undefined);
  });
  it("cash-only keeps ranking but disables product details", () => {
    const props = setup({ canViewStock: false });
    const detail = screen.getByRole("button", { name: "Ver detalle de Compresor un" });
    expect(detail).toBeDisabled();
    fireEvent.click(detail);
    expect(props.select).not.toHaveBeenCalled();
  });
  it("cash-only direct detail URL renders a no-permission return rather than details", () => {
    setup({ selected: { id: "11111111-1111-4111-8111-111111111111", unit: "un", page: 1 }, canViewStock: false });
    expect(screen.getByText("Detalle no disponible para tu permiso")).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Compresor" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Volver al ranking" })).toBeEnabled();
  });
  it("does not display document links with insufficient permission", () => {
    setup({ selected: { id: "11111111-1111-4111-8111-111111111111", unit: "un", page: 1 }, canViewDocuments: false });
    expect(screen.queryByRole("link", { name: "Ver documento" })).not.toBeInTheDocument();
  });
});
