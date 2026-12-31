import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SettlementsPage from "./Settlements";
import type { EditableIncomeLine, EditableExpenseLine } from "@/features/settlements/types";

const mocks = vi.hoisted(() => ({
  auth: {
    roles: ["user"],
    currentCompany: { id: "company-1", name: "Empresa Uno", slug: "empresa-uno", status: "ACTIVE" },
    companyRoleCodes: [],
    companyPermissionCodes: ["settlements.view", "settlements.edit", "settlements.submit", "settlements.receive", "settlements.cancel", "settlements.create"],
    user: { id: "user-1", email: "qa@example.com" },
  },
  fetchSettlements: vi.fn(),
  fetchSettlementDetail: vi.fn(),
  fetchSettlementLines: vi.fn(),
  transitionSettlement: vi.fn(),
  createSettlementDraft: vi.fn(),
  saveSettlementDraft: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("@/components/AppLayout", () => ({
  AppLayout: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock("@/components/common/CompanyAccessNotice", () => ({
  CompanyAccessNotice: ({ description }: { description: string }) => <div>{description}</div>,
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mocks.toast }),
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => mocks.auth,
}));

vi.mock("@/features/settlements/api", async (importActual) => ({
  ...(await importActual<typeof import("@/features/settlements/api")>()),
  fetchSettlements: mocks.fetchSettlements,
  fetchSettlementSnapshot: async () => ({ settlement: await mocks.fetchSettlementDetail(), ...(await mocks.fetchSettlementLines()), revision: "revision-1" }),
  fetchSettlementPreparerName: async () => "QA",
  transitionSettlement: mocks.transitionSettlement,
  createSettlementDraft: mocks.createSettlementDraft,
  saveSettlementDraft: mocks.saveSettlementDraft,
}));

vi.mock("@/features/suppliers/components/SupplierSelect", () => ({
  SupplierSelect: ({ value, onChange }: { value: string; onChange: (id: string, name: string) => void }) => <select aria-label="Proveedor asociado" value={value} onChange={event => onChange(event.target.value, event.target.value ? "Proveedor registrado" : "")}><option value="">Sin proveedor asociado</option><option value="supplier-1">Proveedor registrado</option></select>,
}));

function settlement(id: string, number: number, preparedByName: string) {
  return {
    id,
    company_id: "company-1",
    settlement_number: number,
    settlement_date: "2026-06-18",
    period_from: null,
    period_to: null,
    status: "DRAFT" as const,
    prepared_by_name: preparedByName,
    received_by_name: null,
    received_at: null,
    notes: null,
    created_at: "2026-06-18T10:00:00.000Z",
    updated_at: "2026-06-18T10:00:00.000Z",
    totals: {
      income_cash_total: 0,
      income_other_total: 0,
      income_total: 0,
      expense_cash_total: 0,
      expense_other_total: 0,
      expense_total: 0,
      settlement_total: 0,
    },
  };
}

function incomeLine(overrides: Partial<{
  id: string;
  line_date: string;
  work_order: string | null;
  receipt: string | null;
  quote: string | null;
  customer_name: string | null;
  concept: string;
  cash_amount: number;
  other_amount: number;
  income_type: string | null;
  display_order: number;
}> = {}) {
  return {
    id: overrides.id ?? "income-1",
    company_id: "company-1",
    settlement_id: "settlement-1",
    line_date: overrides.line_date ?? "2026-06-18",
    work_order: overrides.work_order ?? "OT-1",
    receipt: overrides.receipt ?? "R-1",
    quote: overrides.quote ?? "P-1",
    customer_name: overrides.customer_name ?? "Cliente",
    concept: overrides.concept ?? "Cobro",
    cash_amount: overrides.cash_amount ?? 100,
    other_amount: overrides.other_amount ?? 50,
    income_type: overrides.income_type ?? "Venta",
    display_order: overrides.display_order ?? 1,
  };
}

function expenseLine(overrides: Partial<{
  id: string;
  line_date: string;
  receipt: string | null;
  supplier_name: string | null;
  detail: string;
  purchase_order: string | null;
  cash_amount: number;
  other_amount: number;
  display_order: number;
}> = {}) {
  return {
    id: overrides.id ?? "expense-1",
    company_id: "company-1",
    settlement_id: "settlement-1",
    line_date: overrides.line_date ?? "2026-06-18",
    receipt: overrides.receipt ?? "F-1",
    supplier_name: overrides.supplier_name ?? "Proveedor",
    detail: overrides.detail ?? "Gasto",
    purchase_order: overrides.purchase_order ?? "OC-1",
    cash_amount: overrides.cash_amount ?? 20,
    other_amount: overrides.other_amount ?? 5,
    display_order: overrides.display_order ?? 1,
  };
}

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <SettlementsPage />
    </QueryClientProvider>,
  );
}

function amountText(amount: string) {
  return (_: string, element?: Element | null) =>
    element?.textContent?.replace(/\s|\u00a0/g, " ").trim() === `$ ${amount}`;
}

describe("SettlementsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.currentCompany = { id: "company-1", name: "Empresa Uno", slug: "empresa-uno", status: "ACTIVE" };
    mocks.auth.companyPermissionCodes = ["settlements.view", "settlements.edit", "settlements.submit", "settlements.receive", "settlements.cancel", "settlements.create"];
    mocks.fetchSettlements.mockResolvedValue({ rows: [settlement("settlement-1", 1, "Listado Uno")], total: 1 });
    mocks.fetchSettlementDetail.mockResolvedValue({ ...settlement("settlement-1", 1, "Header Uno"), totals: undefined });
    mocks.fetchSettlementLines.mockResolvedValue({ incomeLines: [], expenseLines: [] });
    mocks.saveSettlementDraft.mockImplementation(async (params) => ({
      settlement: { ...settlement("settlement-1", 1, "Header Uno"), ...params.headerForm },
      revision: "revision-2",
      incomeLines: params.incomeLines.map((line: EditableIncomeLine, index: number) => incomeLine({ ...line, id: line.id, cash_amount: Number(line.cash_amount), other_amount: Number(line.other_amount), display_order: index + 1 })),
      expenseLines: params.expenseLines.map((line: EditableExpenseLine, index: number) => expenseLine({ ...line, id: line.id, cash_amount: Number(line.cash_amount), other_amount: Number(line.other_amount), display_order: index + 1 })),
    }));
  });

  it("shows line totals as cash plus other amounts", async () => {
    mocks.fetchSettlementLines.mockResolvedValue({
      incomeLines: [incomeLine()],
      expenseLines: [expenseLine()],
    });

    renderPage();

    expect(await screen.findByRole("cell", { name: "Cliente" })).toBeInTheDocument();
    const incomeTotals = await screen.findAllByText(amountText("150,00"));
    expect(incomeTotals.length).toBeGreaterThan(0);
    expect(screen.getAllByText(amountText("25,00")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("1 filas").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Subtotal ingresos").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Subtotal egresos").length).toBeGreaterThan(0);
  });

  it("shows the active settlement, history and explicit workflow controls without creating automatically", async () => {
    renderPage();

    expect(await screen.findByRole("region", { name: "Ingresos" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Egresos" })).toBeInTheDocument();
    expect(screen.getByText("Historial de rendiciones")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Nueva rendición" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Presentar" })).toBeEnabled();
    expect(mocks.createSettlementDraft).not.toHaveBeenCalled();
  });

  it("presents separate income and expense tables with a clear add action for each one", async () => {
    renderPage();

    expect(await screen.findByRole("region", { name: "Ingresos" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Egresos" })).toBeInTheDocument();
    const addIncome = await screen.findByRole("button", { name: /Nuevo ingreso/i });
    const addExpense = screen.getByRole("button", { name: /Nuevo egreso/i });
    expect(addIncome).toBeEnabled();
    expect(addExpense).toBeEnabled();

    fireEvent.click(addIncome);
    expect(screen.getByRole("dialog", { name: "Nuevo ingreso" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    fireEvent.click(addExpense);
    expect(screen.getByRole("dialog", { name: "Nuevo egreso" })).toBeInTheDocument();
    expect(screen.queryByText("Agrega un ingreso por cada cobro o entrada de dinero.")).not.toBeInTheDocument();
    expect(screen.queryByText("Agrega un egreso por cada pago o salida de dinero.")).not.toBeInTheDocument();
  });

  it("opens print date selection from the operational toolbar", async () => {
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: /Imprimir/i }));

    expect(screen.getByRole("dialog", { name: "Imprimir rendición" })).toBeInTheDocument();
    expect(screen.getByLabelText("Período a imprimir")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Nota para la hoja impresa"), { target: { value: "Entregar originales" } });
    expect(screen.getByDisplayValue("Entregar originales")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Abrir impresi.n/i })).toBeInTheDocument();
  });

  it("hides edit controls without edit permission", async () => {
    mocks.auth.companyPermissionCodes = ["settlements.view"];

    renderPage();

    expect(await screen.findByRole("region", { name: "Ingresos" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Nuevo ingreso/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Nuevo egreso/i })).not.toBeInTheDocument();
  });

  it("shows the requested columns and filters rows and totals by date", async () => {
    mocks.fetchSettlementLines.mockResolvedValue({
      incomeLines: [
        incomeLine({ id: "income-1", line_date: "2026-06-18", customer_name: "Cliente visible", cash_amount: 100, other_amount: 20 }),
        incomeLine({ id: "income-2", line_date: "2026-06-10", customer_name: "Cliente oculto", cash_amount: 500, other_amount: 0 }),
      ],
      expenseLines: [expenseLine({ line_date: "2026-06-18", detail: "Egreso visible", cash_amount: 30, other_amount: 0 })],
    });

    renderPage();

    expect(await screen.findByRole("columnheader", { name: "Fecha de cobro" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "OT n.º" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Transferencia / tarjeta / cheque" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Factura n.º" })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Mostrar desde"), { target: { value: "2026-06-18" } });

    expect(screen.getByText("Cliente visible")).toBeInTheDocument();
    expect(screen.queryByText("Cliente oculto")).not.toBeInTheDocument();
    expect(screen.getByText("1 ingresos y 1 egresos visibles")).toBeInTheDocument();
    expect(screen.getAllByText(amountText("120,00")).length).toBeGreaterThan(0);
    expect(screen.getAllByText(amountText("90,00")).length).toBeGreaterThan(0);
  });

  it("paginates income and expense tables independently", async () => {
    mocks.fetchSettlementLines.mockResolvedValue({
      incomeLines: Array.from({ length: 12 }, (_, index) => incomeLine({
        id: `income-${index + 1}`,
        customer_name: `Cliente ${index + 1}`,
        display_order: index + 1,
      })),
      expenseLines: Array.from({ length: 12 }, (_, index) => expenseLine({
        id: `expense-${index + 1}`,
        detail: `Egreso ${index + 1}`,
        display_order: index + 1,
      })),
    });

    renderPage();

    expect(await screen.findByText("Cliente 1")).toBeInTheDocument();
    expect(screen.getByText("Cliente 10")).toBeInTheDocument();
    expect(screen.queryByText("Cliente 11")).not.toBeInTheDocument();
    expect(screen.getByText("1–10 de 12 ingresos")).toBeInTheDocument();
    expect(screen.getByText("1–10 de 12 egresos")).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: "Página siguiente" })[0]);

    expect(screen.getByText("Cliente 11")).toBeInTheDocument();
    expect(screen.queryByText("Cliente 1")).not.toBeInTheDocument();
    expect(screen.getByText("11–12 de 12 ingresos")).toBeInTheDocument();
    expect(screen.getByText("1–10 de 12 egresos")).toBeInTheDocument();
    expect(screen.getByText("Egreso 1")).toBeInTheDocument();
  });

  it("automatically saves a complete modal line and asks before deleting it", async () => {
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: /Nuevo ingreso/i }));
    fireEvent.change(screen.getByLabelText("Cliente ingreso"), { target: { value: "Cliente nuevo" } });
    fireEvent.change(screen.getByLabelText("Concepto pago ingreso"), { target: { value: "Cobro nuevo" } });
    fireEvent.change(screen.getByLabelText("Efectivo ingreso"), { target: { value: "125" } });
    fireEvent.click(screen.getByRole("button", { name: "Agregar ingreso" }));

    await waitFor(() => expect(mocks.saveSettlementDraft).toHaveBeenCalledWith(expect.objectContaining({
      settlementId: "settlement-1",
      incomeLines: [expect.objectContaining({ customer_name: "Cliente nuevo", concept: "Cobro nuevo", cash_amount: "125" })],
    })), { timeout: 2000 });

    fireEvent.click(screen.getByRole("button", { name: "Eliminar ingreso" }));
    expect(screen.getByRole("alertdialog", { name: "Eliminar fila" })).toBeInTheDocument();
    expect(screen.getByText("Cliente nuevo")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.getByText("Cliente nuevo")).toBeInTheDocument();
  });

  it("edits an existing draft line without duplicating its identity and cancels without changing it", async () => {
    mocks.fetchSettlementLines.mockResolvedValue({
      incomeLines: [incomeLine({ id: "income-edit", customer_name: "Cliente original", cash_amount: 100, other_amount: 20 })],
      expenseLines: [],
    });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Editar ingreso" }));
    expect(screen.getByLabelText("Cliente ingreso")).toHaveValue("Cliente original");
    fireEvent.change(screen.getByLabelText("Cliente ingreso"), { target: { value: "Cliente corregido" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.getByText("Cliente original")).toBeInTheDocument();
    expect(mocks.saveSettlementDraft).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Editar ingreso" }));
    fireEvent.change(screen.getByLabelText("Cliente ingreso"), { target: { value: "Cliente corregido" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    await waitFor(() => expect(mocks.saveSettlementDraft).toHaveBeenCalledWith(expect.objectContaining({
      incomeLines: [expect.objectContaining({ id: "income-edit", customer_name: "Cliente corregido", cash_amount: "100", other_amount: "20" })],
    })), { timeout: 2000 });
  });

  it("keeps the tables visible while an added line is being saved", async () => {
    let finishSave: (() => void) | undefined;
    mocks.saveSettlementDraft.mockImplementation((params) => new Promise((resolve) => {
      finishSave = () => resolve({
        settlement: settlement("settlement-1", 1, "Header Uno"), revision: "revision-2",
        incomeLines: params.incomeLines.map((line: EditableIncomeLine) => incomeLine({ ...line, cash_amount: Number(line.cash_amount), other_amount: Number(line.other_amount) })),
        expenseLines: [],
      });
    }));

    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: /Nuevo ingreso/i }));
    fireEvent.change(screen.getByLabelText("Cliente ingreso"), { target: { value: "Cliente sin parpadeo" } });
    fireEvent.change(screen.getByLabelText("Concepto pago ingreso"), { target: { value: "Cobro pendiente" } });
    fireEvent.change(screen.getByLabelText("Efectivo ingreso"), { target: { value: "80" } });
    fireEvent.click(screen.getByRole("button", { name: "Agregar ingreso" }));

    await waitFor(() => expect(mocks.saveSettlementDraft).toHaveBeenCalled());

    expect(screen.getByRole("region", { name: "Ingresos" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Egresos" })).toBeInTheDocument();
    expect(screen.getByText("Cliente sin parpadeo")).toBeInTheDocument();
    expect(screen.getByText("Guardando cambios...")).toBeInTheDocument();
    expect(screen.queryByText("Preparando ingresos y egresos...")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Nuevo ingreso/i })).toBeDisabled();

    finishSave?.();
    await waitFor(() => expect(screen.queryByText("Guardando cambios...")).not.toBeInTheDocument());
  });
  it("saves the registered supplier and resets selection for the next expense", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Nuevo egreso/i }));
    fireEvent.change(screen.getByLabelText("Proveedor asociado"), { target: { value: "supplier-1" } });
    fireEvent.change(screen.getByLabelText("Detalle egreso"), { target: { value: "Compra registrada" } });
    fireEvent.change(screen.getByLabelText("Efectivo egreso"), { target: { value: "125" } });
    fireEvent.click(screen.getByRole("button", { name: "Agregar egreso" }));
    await waitFor(() => expect(mocks.saveSettlementDraft).toHaveBeenCalledWith(expect.objectContaining({ expenseLines: [expect.objectContaining({ supplier_name: "Proveedor registrado" })] })), { timeout: 2000 });
    fireEvent.click(screen.getByRole("button", { name: /Nuevo egreso/i }));
    expect(screen.getByLabelText("Proveedor asociado")).toHaveValue("");
  });


  it("never creates a blank draft on entry, and creates only on an explicit click", async () => {
    mocks.fetchSettlements.mockResolvedValue({ rows: [], total: 0 });
    mocks.createSettlementDraft.mockResolvedValue(settlement("settlement-1", 1, "QA"));
    renderPage();
    const create = await screen.findByRole("button", { name: "Nueva rendición" });
    await waitFor(() => expect(create).toBeEnabled());
    expect(mocks.createSettlementDraft).not.toHaveBeenCalled();
    fireEvent.click(create);
    await waitFor(() => expect(mocks.createSettlementDraft).toHaveBeenCalledTimes(1));
  });

  it("rejects invalid currency locally and accepts grouped Argentine amounts", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Nuevo ingreso" }));
    fireEvent.change(screen.getByLabelText("Cliente ingreso"), { target: { value: "Cliente QA" } });
    fireEvent.change(screen.getByLabelText("Concepto pago ingreso"), { target: { value: "Cobro QA" } });
    fireEvent.change(screen.getByLabelText("Efectivo ingreso"), { target: { value: "abc" } });
    fireEvent.click(screen.getByRole("button", { name: "Agregar ingreso" }));
    expect(screen.getByRole("dialog", { name: "Nuevo ingreso" })).toBeInTheDocument();
    expect(mocks.saveSettlementDraft).not.toHaveBeenCalled();
    expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Importe inválido" }));
    fireEvent.change(screen.getByLabelText("Efectivo ingreso"), { target: { value: "1.234,56" } });
    fireEvent.click(screen.getByRole("button", { name: "Agregar ingreso" }));
    await waitFor(() => expect(mocks.saveSettlementDraft).toHaveBeenCalledWith(expect.objectContaining({
      revision: "revision-1", incomeLines: [expect.objectContaining({ cash_amount: "1234.56" })],
    })), { timeout: 2000 });
  });

  it("does not silently retry or discard a failed draft save", async () => {
    mocks.saveSettlementDraft.mockRejectedValue(new Error("La rendición cambió desde la última lectura"));
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Nuevo egreso" }));
    fireEvent.change(screen.getByLabelText("Detalle egreso"), { target: { value: "Egreso no confirmado" } });
    fireEvent.change(screen.getByLabelText("Efectivo egreso"), { target: { value: "90" } });
    fireEvent.click(screen.getByRole("button", { name: "Agregar egreso" }));
    expect(await screen.findByText(/Hay cambios sin confirmar/)).toBeInTheDocument();
    expect(screen.getByText("Egreso no confirmado")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Presentar" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Guardar borrador" })).toBeEnabled();
    await new Promise(resolve => setTimeout(resolve, 800));
    expect(mocks.saveSettlementDraft).toHaveBeenCalledTimes(1);
  });

});
