import { render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import CustomerAccountPage from "./CustomerAccount";

const ledger=vi.hoisted(()=>({uncertain:false}));

vi.mock("@/components/AppLayout", () => ({
  AppLayout: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ currentCompany: { id: "company-1" }, companyPermissionCodes: [] }),
}));

vi.mock("@/features/customer-account/hooks/useCustomerAccountCustomers", () => ({
  useCustomerAccountCustomers: () => ({ data: [], isLoading: false, isError: false }),
}));

vi.mock("@/features/customer-account/hooks/useCustomerAccountStatement", () => ({
  useCustomerAccountStatement: () => ({
    data: {
      summary: {
        balance: 1850,
        overdueDebt: 700,
        notDueDebt: 1150,
        periodPayments: 500,
        movementsCount: 1,
        unallocatedAdjustments: ledger.uncertain?120:0,
        uncertainDebt: ledger.uncertain?2350:0,
      },
      rows: [
        {
          id: "entry-1",
          business_date: "2026-07-14",
          due_date: "2026-08-13",
          due_kind: "confirmed",
          allocation_uncertain: ledger.uncertain,
          outstanding:2350,
          entry_type:"DEBIT",
          customer_name: "Cliente Norte",
          origin_label: "Documento",
          reference: "REMITO 0001-00000012",
          description: "Venta en cuenta corriente",
          debit: 2350,
          credit: 500,
          running_balance: 1850,
          status: "partial",
          document_id: null,
        },
      ],
    },
    isLoading: false,
    isError: false,
  }),
}));

describe("CustomerAccountPage visual architecture", () => {
  beforeEach(()=>{ledger.uncertain=false;});
  it("gives the account balance a single dominant hierarchy", () => {
    render(<CustomerAccountPage />, { wrapper: MemoryRouter });

    const balance = screen.getByText("Saldo total").closest("div");
    expect(balance).not.toBeNull();
    expect(within(balance!).getByText(/1\.850/)).toBeInTheDocument();
    expect(screen.getByText("Vencido confirmado")).toBeInTheDocument();
    expect(screen.getByText("A vencer confirmado")).toBeInTheDocument();
    expect(screen.getByText("Cobros del período")).toBeInTheDocument();
  });

  it("does not claim confirmed or zero due balances for a customer with unallocated adjustments",async()=>{
    ledger.uncertain=true;
    render(<MemoryRouter initialEntries={["/customer-account?customerId=customer-1"]}><CustomerAccountPage/></MemoryRouter>);
    expect(screen.getByText("Vencido por verificar")).toBeInTheDocument();
    expect(screen.getByText("A vencer por verificar")).toBeInTheDocument();
    expect(within(screen.getByText("Vencido por verificar").closest("div")!).getByText("—")).toBeInTheDocument();
    expect(screen.queryByText("Vencido confirmado")).not.toBeInTheDocument();
    expect(screen.getByText(/Ajustes por conciliar:.*120/)).toBeInTheDocument();
    expect(screen.getByText(/2\.350,00/,{selector:"strong"})).toBeInTheDocument();
    expect(screen.getByText("Por conciliar")).toBeInTheDocument();
    expect(screen.getByText("Provisional")).toBeInTheDocument();
    expect(within(screen.getByText("Saldo total").closest("div")!).getByText(/1\.850/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button",{name:"Revisar ajustes"}));
    expect(screen.getByRole("button",{name:"Quitar filtro: Ajuste / reversión"})).toBeInTheDocument();
  });
  it("shows verified subtotals for unaffected account portfolios separately from uncertainty",()=>{
    ledger.uncertain=true;
    render(<CustomerAccountPage/>,{wrapper:MemoryRouter});
    expect(screen.getByText("Vencido en cuentas verificadas")).toBeInTheDocument();
    expect(screen.getByText("Excluye las cuentas por conciliar")).toBeInTheDocument();
    expect(within(screen.getByText("Vencido en cuentas verificadas").closest("div")!).getByText(/700/)).toBeInTheDocument();
    expect(screen.getByText("A vencer en cuentas verificadas")).toBeInTheDocument();
    expect(screen.getByText(/Ajustes por conciliar:.*120/)).toBeInTheDocument();
  });
  it("uses the shared operational shell and keeps financial columns visible", () => {
    render(<CustomerAccountPage />, { wrapper: MemoryRouter });

    expect(screen.getByRole("heading", { name: "Movimientos de cuenta" })).toBeInTheDocument();
    expect(screen.getByText("1–1 de 1 movimiento")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Débito" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Crédito" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Saldo" })).toBeInTheDocument();
  });
});
