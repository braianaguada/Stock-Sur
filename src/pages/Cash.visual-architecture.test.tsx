import { render, screen, within, fireEvent } from "@testing-library/react";
import type { ReactNode } from "react";
import userEvent from "@testing-library/user-event";
import { beforeEach, vi } from "vitest";
import CashPage from "./Cash";
import { MemoryRouter, useLocation } from "react-router-dom";
import { todayBusinessDateInputValue } from "@/lib/formatters";
import type { CashSummary, RemitoOption } from "@/features/cash/types";

let withoutClosure=false;
const openCashMock=vi.fn();
const mutation = { isPending: false, mutate: vi.fn() };
const auth = { user: {id:"fixture-user"}, roles: ["admin"], currentCompany: {id:"company-1"}, companyPermissionCodes: [] as string[] };
const returnDoc: RemitoOption = {id:"return-fixture",doc_type:"REMITO_DEVOLUCION",customer_id:"customer",customer_name:"Cliente devolución",point_of_sale:7,document_number:34,issue_date:"2026-05-15",created_at:"2026-05-15T12:00:00Z",status:"EMITIDO",total:500,origin_document_id:"origin-doc",source_document_number_snapshot:"0007-00000021",technician_id:null,external_invoice_number:null,external_invoice_status:null};

const summary: CashSummary = {
  efectivoRemito: 1000,
  efectivoFacturable: 500,
  serviciosRemito: 0,
  point: 200,
  transferencia: 100,
  cuentaCorriente: 300,
  total: 2100,
  pendientes: 0,
  gastosTotal: 0,
  gastosEfectivo: 0,
  gastosNoEfectivo: 50,
  efectivoAntesGastos: 1500,
  efectivoNetoEsperado: 1500,
};

vi.mock("@/components/AppLayout", () => ({
  AppLayout: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => auth,
}));

vi.mock("@/contexts/company-brand-context", () => ({
  useCompanyBrand: () => ({
    settings: {
      app_name: "Stock Sur",
      auto_close_cash_enabled: false,
      auto_close_cash_time: null,
      document_footer: "",
      logo_url: null,
      document_tagline: "",
    },
  }),
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("@/features/cash/hooks/useCashMutations", () => ({
  useCashMutations: () => ({
    createSaleMutation: mutation,
    createExpenseMutation: mutation,
    attachReceiptMutation: mutation,
    cancelSaleMutation: mutation,
    cancelExpenseMutation: mutation,
    closeClosureMutation: mutation,
  }),
}));

vi.mock("@/features/cash/hooks/useCashData", () => ({
  openCashClosureForDate: (...args:unknown[])=>openCashMock(...args),
  useCashData: () => ({
    customers: [],
    remitos: [],
    closure: null,
    closureLoading: false,
    closureError: null,
    salesLoading: false,
    expenses: [{
      id: "expense-test", company_id: "company-1", business_date: "2026-05-15", spent_at: "2026-05-15T12:00:00Z",
      expense_kind: "CAJA", category: "OTROS", amount_total: 2500, description: "Envío ficticio", has_receipt: false,
      receipt_reference: null, notes: null, closure_id: null, created_by: "test", created_at: "2026-05-15T12:00:00Z",
      updated_at: "2026-05-15T12:00:00Z", cancelled_at: null, cancelled_by: null,
    }],
    expensesLoading: false,
    salesError: null,
    expensesError: null,
    remitosError: null,
    linkedDocument: null,
    linkedDocumentLines: [],
    linkedDocumentEvents: [],
    closuresHistory: [
      {
        id: "history-1",
        business_date: "2026-05-14",
        status: "CERRADO",
        expected_cash_remito_total: 1000,
        expected_cash_facturable_total: 500,
        expected_services_remito_total: 0,
        expected_cash_sales_total: 1500,
        expected_point_sales_total: 200,
        expected_transfer_sales_total: 100,
        expected_account_sales_total: 300,
        expected_account_expenses_total: 50,
        expected_cash_expenses_total: 25,
        expected_sales_total: 2100,
        expected_cash_to_render: 1475,
        counted_cash_total: null,
        counted_point_total: null,
        counted_transfer_total: null,
        cash_difference: null,
        point_difference: null,
        transfer_difference: null,
        notes: null,
        closed_at: "2026-05-14T22:00:00.000Z",
      },
    ],
    selectedClosureSales: [],
    selectedClosureSalesForPreview: [],
    selectedClosureMovementsForPreview: [],
    summary,
    pendingSales: [],
    effectiveClosure: withoutClosure ? null : {
      id: "closure-1",
      business_date: "2026-05-15",
      status: "ABIERTO",
      expected_cash_remito_total: 1000,
      expected_cash_facturable_total: 500,
      expected_services_remito_total: 0,
      expected_cash_sales_total: 1500,
      expected_point_sales_total: 200,
      expected_transfer_sales_total: 100,
      expected_account_sales_total: 300,
      expected_cash_expenses_total: 0,
      expected_account_expenses_total: 0,
      expected_sales_total: 2100,
      expected_cash_to_render: 1500,
      expected_non_cash_total: 600,
      counted_cash_total: null,
      counted_point_total: null,
      counted_transfer_total: null,
      cash_difference: null,
      point_difference: null,
      transfer_difference: null,
      notes: null,
      closed_at: null,
    },
    hasClosedClosureForDay: false,
    availableRemitos: [],
    availableFacturableRemitos: [],
    availableReturnRemitos: [returnDoc],
    unclosedSalesAfterClosure: [],
    filteredSales: [{ id: "sale-test", sold_at: "2026-05-15T12:00:00Z", business_date: "2026-05-15",
      amount_total: 100, display_amount: 100, movement_kind: "SALE", payment_method: "EFECTIVO_REMITO",
      receipt_kind: "REMITO", status: "REGISTRADA", document_id: null, closure_id: null, receipt_reference: null,
      customer_name_snapshot: "Cliente ficticio", notes: null }],
    selectedClosurePreview: null,
    usedReceiptReferences: new Set(),
    refreshCash: vi.fn(),
    retryCashData: vi.fn().mockResolvedValue([]),
  }),
}));

vi.mock("@/features/billing/hooks/useBillingData", () => ({
  useActiveBillingSourceIds: () => ({ billedSourceIds: new Set<string>() }),
  useBillingSettings: () => ({ billingEnabled: false, settings: null, isLoading: false }),
}));

vi.mock("@/features/billing/hooks/useBillingActions", () => ({
  useBillingActions: () => ({ createBillingDraftMutation: mutation }),
}));

describe("CashPage visual architecture", () => {
  beforeEach(() => { localStorage.clear(); mutation.mutate.mockClear(); auth.roles=["admin"]; auth.companyPermissionCodes=[]; withoutClosure=false;openCashMock.mockReset(); });

  it("never opens on render; opens only through the authorized explicit action", async () => {
    withoutClosure=true;
    openCashMock.mockResolvedValue({status:"ABIERTO"});
    const user=userEvent.setup();
    render(<MemoryRouter initialEntries={["/cash?date=2026-05-15"]}><CashPage/></MemoryRouter>);
    expect(openCashMock).not.toHaveBeenCalled();
    expect(screen.getByRole("button",{name:"Nueva venta"})).toBeDisabled();
    await user.click(screen.getByRole("button",{name:"Abrir caja"}));
    expect(openCashMock).toHaveBeenCalledExactlyOnceWith("company-1","2026-05-15");
    expect(mutation.mutate).not.toHaveBeenCalled();
  });
  it.each([["cash.view"],["cash.view","cash.close"]])("does not allow a non-operating role to open money operations: %s",(...permissions)=>{
    withoutClosure=true;auth.roles=["user"];auth.companyPermissionCodes=permissions;
    render(<MemoryRouter><CashPage/></MemoryRouter>);
    expect(screen.queryByRole("button",{name:"Abrir caja"})).not.toBeInTheDocument();
    expect(openCashMock).not.toHaveBeenCalled();
  });
  it("never shows open action on a read-only date",()=>{
    withoutClosure=true;
    render(<MemoryRouter initialEntries={["/cash?date=2026-05-15&view=1"]}><CashPage/></MemoryRouter>);
    expect(screen.queryByRole("button",{name:"Abrir caja"})).not.toBeInTheDocument();
    expect(openCashMock).not.toHaveBeenCalled();
  });

  it("requires explicit confirmation before closing Caja and records a manual count", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><CashPage /></MemoryRouter>);
    await user.click(screen.getByRole("tab", { name: "Cierre" }));
    await user.type(screen.getByLabelText("Efectivo contado"), "1490");
    await user.click(screen.getByRole("button", { name: "Cerrar caja" }));
    let dialog = screen.getByRole("alertdialog");
    expect(within(dialog).getByText(/efectivo contado/i)).toBeInTheDocument();
    expect(mutation.mutate).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Cancelar" }));
    expect(mutation.mutate).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Cerrar caja" }));
    dialog = screen.getByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Cerrar caja" }));
    expect(mutation.mutate).toHaveBeenCalledExactlyOnceWith({ countedCashTotal: 1490, countedPointTotal: null, countedTransferTotal: null });
  });

  it("closes movement actions before confirmation and cancels back to the same list", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><CashPage /></MemoryRouter>);
    await user.click(screen.getByRole("button", { name: "Más acciones" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Anular venta" }));
    expect(screen.queryByRole("dialog", { name: "Acciones del movimiento" })).not.toBeInTheDocument();
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(screen.getByText("Cliente ficticio")).toBeInTheDocument();
    expect(mutation.mutate).not.toHaveBeenCalled();
  });

  it("confirms expense annulment without mutating on cancel", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><CashPage /></MemoryRouter>);
    await user.click(screen.getByRole("tab", { name: "Gastos" }));
    await user.click(screen.getByRole("button", { name: "Anular gasto" }));
    const dialog = screen.getByRole("alertdialog");
    expect(within(dialog).getByText(/Envío ficticio/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Cancelar" }));
    expect(mutation.mutate).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Anular gasto" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Anular gasto" }));
    expect(mutation.mutate).toHaveBeenCalledExactlyOnceWith("expense-test");
  });

  it("keeps the day table visible and prompts before discarding an expense draft", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><CashPage /></MemoryRouter>);
    await user.click(screen.getByRole("tab", { name: "Gastos" }));
    await user.click(screen.getByRole("button", { name: "Registrar gasto" }));
    await user.type(screen.getByLabelText("Descripción"), "Detalle ficticio");
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancelar" }));
    const confirmation = screen.getByRole("alertdialog");
    await user.click(within(confirmation).getByRole("button", { name: "Seguir editando" }));
    expect(screen.getByLabelText("Descripción")).toHaveValue("Detalle ficticio");
    expect(mutation.mutate).not.toHaveBeenCalled();
  });
  it("keeps operative context and navigation anchored in the header", () => {
    render(<MemoryRouter><CashPage /></MemoryRouter>);

    expect(screen.getByRole("heading", { name: "Caja" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /nueva venta/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Historial" })).toBeInTheDocument();
    expect(screen.getByLabelText(/fecha operativa/i)).toBeInTheDocument();
  });

  it("keeps Historial in the primary tabs and Pendientes as a filter", () => {
    render(<MemoryRouter><CashPage /></MemoryRouter>);

    expect(screen.getByRole("tab", { name: "Movimientos" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Gastos" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Cierre" })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Pendientes" })).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Historial" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /revisar pendientes/i })).not.toBeInTheDocument();
    expect(screen.getAllByRole("tablist")).toHaveLength(1);
  });

  it("does not offer legacy return as sale; reviews a return by exact document link without mutation",async()=>{
    const user=userEvent.setup();
    render(<MemoryRouter><CashPage /></MemoryRouter>);
    await user.click(screen.getByRole("button",{name:"Nueva venta"}));
    screen.getByLabelText("Comprobante").focus();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("option",{name:"Remito"})).toBeInTheDocument();
    expect(screen.getByRole("option",{name:"Factura"})).toBeInTheDocument();
    expect(screen.queryByRole("option",{name:/devoluci/i})).not.toBeInTheDocument();
    await user.keyboard("{Escape}");
    await user.click(within(screen.getByRole("dialog")).getByRole("button",{name:"Cancelar"}));
    await user.click(screen.getByRole("button",{name:"Revisar devoluciones"}));
    const dialog=screen.getByRole("dialog",{name:"Revisar remitos de devolución"});
    expect(within(dialog).getByText(/no registra salida de efectivo físico/i)).toBeInTheDocument();
    expect(within(dialog).getByRole("link",{name:"Ver devolución"})).toHaveAttribute("href","/documents?document_id=return-fixture");
    await user.type(within(dialog).getByLabelText("Buscar devoluciones"),"no existe");
    expect(within(dialog).getByText("Sin devoluciones para revisar")).toBeInTheDocument();
    expect(mutation.mutate).not.toHaveBeenCalled();
  });

  it("hides return review without both cash permissions and document access",()=>{
    auth.roles=["user"];auth.companyPermissionCodes=["cash.create","documents.view"];
    const {rerender}=render(<MemoryRouter><CashPage /></MemoryRouter>);
    expect(screen.queryByRole("button",{name:"Revisar devoluciones"})).not.toBeInTheDocument();
    auth.companyPermissionCodes=["cash.view","documents.view"];rerender(<MemoryRouter><CashPage /></MemoryRouter>);
    expect(screen.queryByRole("button",{name:"Revisar devoluciones"})).not.toBeInTheDocument();
    auth.companyPermissionCodes=["cash.view","cash.create"];rerender(<MemoryRouter><CashPage /></MemoryRouter>);
    expect(screen.queryByRole("button",{name:"Revisar devoluciones"})).not.toBeInTheDocument();
  });
  it("does not show the new sale form inside Gastos", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><CashPage /></MemoryRouter>);

    expect(screen.queryByRole("button", { name: "Registrar venta" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", {name:"Nueva venta"}));
    expect(screen.getByRole("dialog",{name:"Registrar venta"})).toBeInTheDocument();
    await user.click(within(screen.getByRole("dialog")).getByRole("button",{name:"Cancelar"}));

    await user.click(screen.getByRole("tab", { name: "Gastos" }));

    expect(screen.getByRole("button", { name: "Registrar gasto" })).toBeInTheDocument();
    expect(screen.getByText("Gastos fuera de caja")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Registrar venta" })).not.toBeInTheDocument();
  });

  it("filters visible movement totals without changing the all-day summary and exposes contextual finance links", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><CashPage /></MemoryRouter>);
    expect(screen.getByText(/1 visibles de 1 movimientos/)).toBeInTheDocument();
    expect(screen.getByTitle(/2.100,00/)).toBeInTheDocument();
    await user.type(screen.getByLabelText("Buscar"),"no coincide");
    expect(screen.getByText(/0 visibles de 1 movimientos/)).toBeInTheDocument();
    expect(screen.getByTitle(/2.100,00/)).toBeInTheDocument();
    expect(screen.getByText("No hay movimientos con estos filtros")).toBeInTheDocument();
    expect(screen.getByRole("link",{name:/Totales:/})).toHaveAttribute("href","/cash-totals");
    expect(screen.getByRole("link",{name:/Rendiciones:/})).toHaveAttribute("href","/settlements");
    await user.click(screen.getByRole("button",{name:"Limpiar filtros"}));
    expect(screen.getByText("Cliente ficticio")).toBeInTheDocument();
  });

  it("opens the improved history view as a read-only tab", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><CashPage /></MemoryRouter>);

    await user.click(screen.getByRole("tab", { name: "Historial" }));

    expect(screen.getByText("Historial de cierres")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Panorama de la jornada" })).not.toBeInTheDocument();
    expect(screen.getByRole("tablist")).toBeInTheDocument();
    expect(screen.getByText("Total ventas")).toBeInTheDocument();
    expect(screen.getByText("Efectivo esperado")).toBeInTheDocument();
    expect(screen.getByRole("tab",{name:"Gastos"})).toBeInTheDocument();
    expect(screen.queryByRole("button",{name:"Nueva venta"})).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /ver resumen/i })).toBeInTheDocument();
  });
});

describe("Cash date links", () => {
  beforeEach(() => { localStorage.clear(); mutation.mutate.mockClear(); auth.roles=["admin"]; auth.companyPermissionCodes=[]; withoutClosure=false;openCashMock.mockReset(); });
  function Location() { return <output data-testid="cash-url">{useLocation().search}</output>; }
  it("opens a historical operative date and updates the URL when choosing another day", () => {
    render(<MemoryRouter initialEntries={["/cash?date=2026-05-15"]}><CashPage /><Location /></MemoryRouter>);
    const dateInput = screen.getByLabelText(/fecha operativa/i);
    expect(dateInput).toHaveValue("2026-05-15");
    fireEvent.change(dateInput, { target: { value: "2026-05-14" } });
    expect(screen.getByLabelText(/fecha operativa/i)).toHaveValue("2026-05-14");
    expect(screen.getByTestId("cash-url")).toHaveTextContent("?date=2026-05-14");
  });
  it("opens historical consultation with all write controls hidden even for an administrator", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter initialEntries={["/cash?date=2026-05-15&view=1"]}><CashPage /></MemoryRouter>);
    expect(screen.getByText("Solo consulta")).toBeInTheDocument();
    expect(screen.getByLabelText(/fecha operativa/i)).toHaveValue("2026-05-15");
    expect(screen.queryByRole("button", {name:"Nueva venta"})).not.toBeInTheDocument();
    expect(screen.queryByRole("button", {name:"Revisar devoluciones"})).not.toBeInTheDocument();
    expect(screen.queryByRole("button", {name:"Registrar venta"})).not.toBeInTheDocument();
    expect(screen.queryByRole("button", {name:"Más acciones"})).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", {name:"Cierre"})).not.toBeInTheDocument();
    await user.click(screen.getByRole("tab", {name:"Gastos"}));
    expect(screen.queryByRole("button", {name:"Registrar gasto"})).not.toBeInTheDocument();
    expect(screen.queryByRole("button", {name:"Anular gasto"})).not.toBeInTheDocument();
    expect(mutation.mutate).not.toHaveBeenCalled();
  });
  it("opens history directly after reload without showing operational controls",()=>{
    render(<MemoryRouter initialEntries={["/cash?date=2026-05-15&tab=history"]}><CashPage /></MemoryRouter>);
    expect(screen.getByRole("tab",{name:"Historial"})).toHaveAttribute("aria-selected","true");
    expect(screen.getByText("Historial de cierres")).toBeInTheDocument();
    expect(screen.queryByRole("button",{name:"Nueva venta"})).not.toBeInTheDocument();
    expect(mutation.mutate).not.toHaveBeenCalled();
  });
  it("rejects invalid calendar dates and falls back to today", () => {
    render(<MemoryRouter initialEntries={["/cash?date=2026-02-30"]}><CashPage /></MemoryRouter>);
    expect(screen.getByLabelText(/fecha operativa/i)).toHaveValue(todayBusinessDateInputValue());
  });
});
