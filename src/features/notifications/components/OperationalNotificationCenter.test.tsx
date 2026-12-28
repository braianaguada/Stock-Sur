import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { EMPTY_DASHBOARD } from "@/features/index/dashboard-insights";
import { OperationalNotificationCenter } from "./OperationalNotificationCenter";

const state = vi.hoisted(() => ({ loading: false, error: false }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ currentCompany: { id: "fixture", name:"Demo" }, roles: ["user"], companyPermissionCodes: ["cash.view"], companyRoleCodes: [], loading: false }) }));
vi.mock("@/features/index/hooks/useDashboardStats", () => ({ useDashboardStats: () => ({ dashboard: EMPTY_DASHBOARD, isLoading: state.loading, isFetching: state.loading, error: state.error ? new Error("Offline") : null, refetch: vi.fn() }) }));
describe("Centro de alertas", () => {
  it.each(["loading", "error"] as const)("never states no pending actions during %s", async scenario => {
    state.loading = scenario === "loading"; state.error = scenario === "error";
    render(<MemoryRouter><OperationalNotificationCenter /></MemoryRouter>);
    const trigger = screen.getByRole("button", { name: "Alertas operativas: estado pendiente de verificar" });
    await userEvent.click(trigger);
    expect(screen.getByText("Conteo por verificar")).toBeVisible();
    expect(screen.queryByText("No hay pendientes visibles")).not.toBeInTheDocument();
  });
});
