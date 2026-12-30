import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PurchaseOrderEditor from "./PurchaseOrderEditor";

const mocks = vi.hoisted(() => ({
  auth: { currentCompany: { id: "30000000-0000-4000-8000-000000000001" }, roles: ["superadmin"], companyPermissionCodes: [] as string[], user: {id:"30000000-0000-4000-8000-000000000005"}, actorUser: {id:"30000000-0000-4000-8000-000000000005"}, isImpersonating:false },
  save: vi.fn(), navigate: vi.fn(), toast: vi.fn(),
}));
vi.mock("react-router-dom", () => ({ useNavigate: () => mocks.navigate, useParams: () => ({}) }));
vi.mock("@/components/AppLayout", () => ({ AppLayout: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => mocks.auth }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: mocks.toast }) }));
vi.mock("@/features/purchase-orders/api", () => ({ saveManualPurchaseOrder: mocks.save, ManualPurchaseOrderError: class extends Error { constructor(message:string,public readonly definiteRejection:boolean){super(message);} } }));
vi.mock("@/features/purchase-orders/PurchaseOrderCollectorSelect", () => ({
  PurchaseOrderCollectorSelect: ({ value, onChange }: { value: string; onChange: (name: string) => void }) => <select aria-label="Retira" value={value} onChange={event => onChange(event.target.value)}><option value="">Sin técnico</option><option value="Carlos">Carlos</option></select>,
}));
vi.mock("@/features/purchase-orders/hooks", () => ({
  useSupplierPurchaseOrders: () => ({}), useSupplierPurchaseOrderLines: () => ({}),
  purchaseOrderKeys: { lines: (companyId: string, id: string) => ["supplier-purchase-order-lines", companyId, id] },
}));
vi.mock("@/features/items/components/ItemSupplierSelect", () => ({
  ItemSupplierSelect: ({ value, onChange }: { value: string; onChange: (id: string, name: string, address: string) => void }) => <select aria-label="Proveedor registrado" value={value} onChange={event => onChange(event.target.value, "Proveedor Uno", event.target.value ? "San Martin 123" : "")}><option value="">Seleccionar</option><option value="30000000-0000-4000-8000-000000000003">Proveedor Uno</option></select>,
}));

function setup() {
  const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const view = render(<QueryClientProvider client={queryClient}><PurchaseOrderEditor /></QueryClientProvider>);
  return { ...view, queryClient };
}

describe("manual purchase order editor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    mocks.auth.user={id:"30000000-0000-4000-8000-000000000005"};
    mocks.auth.actorUser={id:"30000000-0000-4000-8000-000000000005"};
    mocks.auth.isImpersonating=false;
    mocks.auth.currentCompany = { id: "30000000-0000-4000-8000-000000000001" };
    mocks.auth.roles = ["superadmin"];
    mocks.auth.companyPermissionCodes = [];
    mocks.save.mockResolvedValue({ id: "30000000-0000-4000-8000-000000000004", order_number: 42 });
  });

  it("saves the selected registered supplier and entered lines before opening the order", async () => {
    setup();
    fireEvent.change(screen.getByLabelText("Proveedor registrado"), { target: { value: "30000000-0000-4000-8000-000000000003" } });
    expect(screen.getByLabelText("Domicilio del proveedor")).toHaveValue("San Martin 123");
    fireEvent.change(screen.getByLabelText("Retira"), { target: { value: "Carlos" } });
    fireEvent.change(screen.getByLabelText("Descripción 1"), { target: { value: "Caño de cobre 3/8" } });
    fireEvent.change(screen.getByLabelText("Cantidad"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("Costo unitario"), { target: { value: "125.50" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Guardar borrador" })[0]);
    await waitFor(() => expect(mocks.save).toHaveBeenCalledOnce());
    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ form: expect.objectContaining({ collected_by: "Carlos" }) }));
    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ companyId: "30000000-0000-4000-8000-000000000001", supplierId: "30000000-0000-4000-8000-000000000003", orderId: null, requestId: expect.any(String), lines: [expect.objectContaining({ description: "Caño de cobre 3/8", quantity: 2, unit_cost: 125.5, currency: "ARS" })] }));
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith("/purchase-orders?order=30000000-0000-4000-8000-000000000004"));
  });

  it("keeps each product independently editable and removable in the compact layout", () => {
    setup();
    fireEvent.change(screen.getByLabelText("Descripción 1"), { target: { value: "Primer producto" } });
    fireEvent.click(screen.getByRole("button", { name: "Agregar producto" }));
    const second = screen.getByRole("group", { name: "Producto 2" });
    fireEvent.change(within(second).getByLabelText("Descripción 2"), { target: { value: "Segundo producto" } });
    fireEvent.change(within(second).getByLabelText("Cantidad"), { target: { value: "3" } });
    fireEvent.change(within(second).getByLabelText("Moneda"), { target: { value: "USD" } });
    fireEvent.click(screen.getByRole("button", { name: "Quitar producto 1" }));
    const remaining = screen.getByRole("group", { name: "Producto 1" });
    expect(within(remaining).getByLabelText("Descripción 1")).toHaveValue("Segundo producto");
    expect(within(remaining).getByLabelText("Cantidad")).toHaveValue(3);
    expect(within(remaining).getByLabelText("Moneda")).toHaveValue("USD");
    expect(screen.queryByRole("group", { name: "Producto 2" })).toBeNull();
  });

  it("clears supplier and draft values when switching company", () => {
    const view = setup();
    fireEvent.change(screen.getByLabelText("Proveedor registrado"), { target: { value: "30000000-0000-4000-8000-000000000003" } });
    fireEvent.change(screen.getByLabelText("Descripción 1"), { target: { value: "Producto de empresa Uno" } });
    mocks.auth.currentCompany = { id: "30000000-0000-4000-8000-000000000002" };
    view.rerender(<QueryClientProvider client={view.queryClient}><PurchaseOrderEditor /></QueryClientProvider>);
    expect(screen.getByLabelText("Proveedor registrado")).toHaveValue("");
    expect(screen.getByLabelText("Descripción 1")).toHaveValue("");
    expect(screen.getAllByRole("button", { name: "Guardar borrador" })[0]).toBeDisabled();
  });

  it("prevents saving without the effective edit permission", () => {
    mocks.auth.roles = ["user"];
    setup();
    expect(screen.getByRole("alert")).toHaveTextContent("Necesitás permiso");
    expect(screen.getAllByRole("button", { name: "Guardar borrador" })[0]).toBeDisabled();
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("returns without confirmation when untouched; warns and preserves a changed draft", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Volver al listado" }));
    expect(mocks.navigate).toHaveBeenCalledWith("/purchase-orders");
    mocks.navigate.mockClear();
    fireEvent.change(screen.getByLabelText("Descripción 1"), { target: { value: "Borrador" } });
    fireEvent.click(screen.getByRole("button", { name: "Volver al listado" }));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Seguir editando" }));
    expect(screen.getByLabelText("Descripción 1")).toHaveValue("Borrador");
    expect(mocks.navigate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Volver al listado" }));
    fireEvent.click(screen.getByRole("button", { name: "Descartar y volver" }));
    expect(mocks.navigate).toHaveBeenCalledWith("/purchase-orders");
  });

  it("recovers exactly the same request and payload after remount following lost confirmation", async () => {
    mocks.save.mockRejectedValueOnce(new Error("Respuesta perdida"));
    const view=setup();
    fireEvent.change(screen.getByLabelText("Proveedor registrado"),{target:{value:"30000000-0000-4000-8000-000000000003"}});
    fireEvent.change(screen.getByLabelText("Descripción 1"),{target:{value:"Producto recuperable"}});
    fireEvent.change(screen.getByLabelText("Costo unitario"),{target:{value:"125"}});
    fireEvent.click(screen.getAllByRole("button",{name:"Guardar borrador"})[0]);
    await waitFor(()=>expect(screen.getByText(/No se pudo confirmar el guardado/)).toBeInTheDocument());
    expect(screen.getByLabelText("Descripción 1")).toBeDisabled();
    const sent=mocks.save.mock.calls[0][0];
    view.unmount();setup();
    expect(screen.getByLabelText("Descripción 1")).toHaveValue("Producto recuperable");
    expect(screen.getByLabelText("Descripción 1")).toBeDisabled();
    fireEvent.click(screen.getAllByRole("button",{name:"Reintentar misma orden"})[0]);
    await waitFor(()=>expect(mocks.save).toHaveBeenCalledTimes(2));
    expect(mocks.save.mock.calls[1][0]).toEqual(sent);
    await waitFor(()=>expect(mocks.navigate).toHaveBeenCalledWith("/purchase-orders?order=30000000-0000-4000-8000-000000000004"));
  });

  it("prevents manual writes while impersonating even if global role is admin", () => {
    mocks.auth.roles=["admin"];
    mocks.auth.isImpersonating=true;
    mocks.auth.actorUser={id:"30000000-0000-4000-8000-000000000006"};
    setup();
    expect(screen.getByRole("alert")).toHaveTextContent("Necesitás permiso");
    expect(screen.getAllByRole("button",{name:"Guardar borrador"})[0]).toBeDisabled();
    expect(mocks.save).not.toHaveBeenCalled();
  });
});
