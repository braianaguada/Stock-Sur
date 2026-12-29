import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { EMPTY_DASHBOARD } from "@/features/index/dashboard-insights";
import type { AlertGroup } from "../useOperationalAlertDetails";
import { OperationalNotificationCenter } from "./OperationalNotificationCenter";

const state = vi.hoisted(() => ({ loading: false, error: false, details:[] as AlertGroup[] }));
vi.mock("../useOperationalAlertDetails",()=>({useOperationalAlertDetails:()=>({data:state.details,isLoading:false,isError:false,isFetching:false,refetch:vi.fn()})}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ currentCompany: { id: "fixture", name:"Demo" }, roles: ["user"], companyPermissionCodes: ["cash.view"], companyRoleCodes: [], loading: false }) }));
vi.mock("@/features/index/hooks/useDashboardStats", () => ({ useDashboardStats: () => ({ dashboard: EMPTY_DASHBOARD, isLoading: state.loading, isFetching: state.loading, error: state.error ? new Error("Offline") : null, refetch: vi.fn() }) }));
describe("Centro de alertas", () => {
  it("links actionable server cases and distinguishes statuses",async()=>{
    state.loading=false;state.error=false;state.details=[{key:"pending-receipts",count:1,cases:[{id:"sale",label:"Venta histórica",detail:"2026-12-21",href:"/cash?date=2026-12-21&status=PENDIENTE_COMPROBANTE"}]}];
    render(<MemoryRouter><OperationalNotificationCenter/></MemoryRouter>);
    await userEvent.click(screen.getByRole("button",{name:"Alertas operativas: 1 pendientes"}));
    expect(screen.getByRole("link",{name:/Venta histórica/})).toHaveAttribute("href","/cash?date=2026-12-21&status=PENDIENTE_COMPROBANTE");
  });
  it("surfaces unallocated adjustments as reconciliation rather than confirmed overdue",async()=>{
    state.loading=false;state.error=false;state.details=[{key:"account-reconciliation",count:1,cases:[{id:"account-1",label:"Cliente Norte",detail:"$ 120 por conciliar",href:"/customer-account?customerId=account-1&status=adjustment"}]}];
    render(<MemoryRouter><OperationalNotificationCenter/></MemoryRouter>);
    await userEvent.click(screen.getByRole("button",{name:"Alertas operativas: 1 pendientes"}));
    expect(screen.getByText("Cuentas por conciliar")).toBeInTheDocument();
    expect(screen.queryByText("Vencimientos confirmados")).not.toBeInTheDocument();
    expect(screen.getByRole("link",{name:/Cliente Norte/})).toHaveAttribute("href","/customer-account?customerId=account-1&status=adjustment");
  });
  it.each(["loading", "error"] as const)("never states no pending actions during %s", async scenario => {
    state.loading = scenario === "loading"; state.error = scenario === "error";
    render(<MemoryRouter><OperationalNotificationCenter /></MemoryRouter>);
    const trigger = screen.getByRole("button", { name: "Alertas operativas: estado pendiente de verificar" });
    await userEvent.click(trigger);
    expect(screen.getByText("Conteo por verificar")).toBeVisible();
    expect(screen.queryByText("No hay pendientes visibles")).not.toBeInTheDocument();
  });
});
