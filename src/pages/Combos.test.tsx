import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import CombosPage from "./Combos";

const { invalidateQueries, toast, rpc, access, catalogState } = vi.hoisted(() => ({
  invalidateQueries: vi.fn(async () => undefined),
  toast: vi.fn(),
  rpc: vi.fn(async (_name: string, _payload: unknown) => ({ data: "combo-1" as unknown, error: null as unknown })),
  access: { codes: ["stock.view", "stock.edit"] as string[] },
  catalogState: { error: false, fetching: false, version: "2026-12-30T20:00:00Z" },
}));

const mockCombos = [
  {
    id: "combo-1",
    company_id: "company-1",
    name: "Combo demo",
    description: "Descripcion demo",
    is_active: true,
    created_at: "",
    updated_at: "2026-12-30T20:00:00Z",
    created_by: null,
  },
];

const mockItems = [
  {
    id: "item-1",
    sku: "SKU-1",
    name: "Producto A",
    unit: "un",
    brand: "Marca",
    model: "Modelo",
    attributes: "Rojo",
    category: "Categoria",
    is_active: true,
  },
  { id: "item-2", sku: "SKU-2", name: "Producto B", unit: "m", brand: null, model: null, attributes: null, category: null, is_active: false },
];

const mockLines = [
  {
    id: "line-1",
    combo_id: "combo-1",
    item_id: "item-1",
    quantity: 2,
    line_order: 1,
    notes: "nota inicial",
    created_at: "",
  },
  { id: "line-2", combo_id: "combo-1", item_id: "item-2", quantity: 3, line_order: 2, notes: "nota histórica", created_at: "" },
];

vi.mock("@/components/AppLayout", () => ({
  AppLayout: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ currentCompany: { id: "company-1" }, user: { id: "user-1" }, roles: [], companyPermissionCodes: access.codes, loading: false, switchingCompany: false }),
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast }),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => {
      if (table === "product_combos") {
        return {
          select: () => ({
            eq: () => ({
              order: () => ({
                order: async () => ({ data: mockCombos, error: null }),
              }),
            }),
          }),
          update: () => ({
            eq: async () => ({ error: null }),
          }),
        };
      }

      if (table === "items") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: async () => ({ data: mockItems, error: null }),
              }),
            }),
          }),
        };
      }

      if (table === "product_combo_lines") {
        return {
          select: () => ({
            in: () => ({
              order: async () => ({ data: mockLines, error: null }),
            }),
          }),
        };
      }

      throw new Error(`Unexpected table ${table}`);
    },
    rpc,
  },
}));

vi.mock("@tanstack/react-query", async () => {
  const actual = await vi.importActual<typeof import("@tanstack/react-query")>("@tanstack/react-query");
  return {
    ...actual,
    useQuery: ({ queryKey, enabled = true }: { queryKey: unknown[]; enabled?: boolean }) => {
      if (!enabled) return { data: [], isLoading: false };
      const key = queryKey[0];
      if (key === "product-combos") return { data: { combos: mockCombos.map(combo => ({ ...combo, updated_at: catalogState.version })), lines: mockLines }, isLoading: false, isFetching: catalogState.fetching, isError: catalogState.error, refetch: vi.fn() };
      if (key === "combos" && queryKey[1] === "items") return { data: mockItems, isLoading: false };
      if (key === "combos" && queryKey[1] === "lines") return { data: mockLines, isLoading: false };
      return { data: [], isLoading: false };
    },
    useMutation: (options: {
      mutationFn: (cancelIfMissing?: boolean) => Promise<string | null>;
      onSuccess?: (value: string | null) => void | Promise<void>;
      onError?: (error: unknown) => void;
      onSettled?: () => void;
    }) => ({
      mutate: async (cancelIfMissing?: boolean) => {
        try {
          const value = await options.mutationFn(cancelIfMissing);
          await options.onSuccess?.(value);
        } catch (error) {
          options.onError?.(error);
        } finally { options.onSettled?.(); }
      },
      isPending: false,
    }),
    useQueryClient: () => ({
      invalidateQueries,
    }),
  };
});

describe("CombosPage", () => {
  beforeEach(() => {
    invalidateQueries.mockClear();
    rpc.mockReset();
    rpc.mockImplementation(async () => ({ data: "combo-1", error: null }));
    localStorage.clear();
    toast.mockClear();
    access.codes = ["stock.view", "stock.edit"];
    catalogState.error = false;
    catalogState.fetching = false;
    catalogState.version = "2026-12-30T20:00:00Z";
  });

  it("updates the selected combo summary immediately while editing", async () => {
    render(<CombosPage />);

    expect(await screen.findByText("Producto A x 2")).toBeInTheDocument();

    const quantityInput = screen.getByDisplayValue("2");
    fireEvent.change(quantityInput, { target: { value: "5" } });

    expect(screen.getByText("Producto A x 5")).toBeInTheDocument();
  });

  it("invalidates combos and combo lines after saving", async () => {
    render(<CombosPage />);

    const save = await screen.findByRole("button", { name: "Guardar combo" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);

    await waitFor(() => {
      expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["product-combos"] });
      expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["combos", "lines"] });
      expect(rpc).toHaveBeenCalledWith("upsert_product_combo_with_lines_v2", expect.objectContaining({
        p_description: "Descripcion demo", p_expected_updated_at: catalogState.version, p_expected_line_ids: ["line-1", "line-2"],
        p_lines: [{ item_id: "item-1", quantity: 2, line_order: 1, notes: "nota inicial" }, { item_id: "item-2", quantity: 3, line_order: 2, notes: "nota histórica" }],
      }));
    });
  });

  it("renders independent accessible controls for selecting and activating a combo", async () => {
    const { container } = render(<CombosPage />);

    await screen.findByRole("button", { name: /Combo demo/ });

    expect(container.querySelector("button button")).toBeNull();
    expect(screen.getAllByRole("button", { name: "Desactivar" })).toHaveLength(2);
  });

  it("persists the exact new-combo attempt and resumes it after an uncertain response and F5", async () => {
    rpc.mockImplementationOnce(async () => ({ data: null, error: { message: "503 respuesta perdida" } }));
    const first = render(<CombosPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Nuevo combo" }));
    fireEvent.change(screen.getByLabelText("Nombre *"), { target: { value: "Nuevo kit" } });
    fireEvent.change(screen.getByLabelText("Descripción (opcional)"), { target: { value: "Con referencia" } });
    fireEvent.change(screen.getByLabelText("Buscar productos del combo"), { target: { value: "Producto A" } });
    fireEvent.click(await screen.findByRole("button", { name: "Agregar" }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar combo" }));
    await screen.findByRole("button", { name: "Verificar / reintentar" });
    const key = "stock-sur.combo-create.v1:company-1:user-1";
    const persisted = JSON.parse(localStorage.getItem(key)!);
    const firstArgs = rpc.mock.calls[0][1];
    expect(firstArgs).toEqual({ ...persisted.payload, p_cancel_if_missing: false });
    expect(screen.getByLabelText("Nombre *")).toBeDisabled();
    first.unmount();
    rpc.mockImplementationOnce(async () => ({ data: { state: "CREATED", comboId: "combo-1" }, error: null }));
    render(<CombosPage />);
    expect(await screen.findByDisplayValue("Nuevo kit")).toBeDisabled();
    expect(screen.getByDisplayValue("Con referencia")).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Verificar / reintentar" }));
    await waitFor(() => expect(localStorage.getItem(key)).toBeNull());
    expect(rpc.mock.calls[1]).toEqual(["create_product_combo_atomic_v3",firstArgs]);
  });
  it("verifies cancellation of a pending attempt and unlocks only after the server confirms", async () => {
    const key = "stock-sur.combo-create.v1:company-1:user-1";
    const payload = { p_company_id:"company-1",p_request_id:"11111111-1111-4111-8111-111111111111",p_name:"Pendiente",p_description:null,p_is_active:true,p_lines:[{item_id:"item-1",quantity:1,line_order:1,notes:null}] };
    localStorage.setItem(key,JSON.stringify({actorId:"user-1",payload}));
    rpc.mockImplementationOnce(async () => ({data:{state:"CANCELLED",comboId:null},error:null}));
    render(<CombosPage />);
    expect(await screen.findByDisplayValue("Pendiente")).toBeDisabled();
    fireEvent.click(screen.getByRole("button",{name:"Verificar y cancelar intento"}));
    await waitFor(()=>expect(screen.getByDisplayValue("Pendiente")).toBeEnabled());
    expect(rpc).toHaveBeenCalledWith("create_product_combo_atomic_v3",{...payload,p_cancel_if_missing:true});
    expect(localStorage.getItem(key)).toBeNull();
  });
  it("allows stock viewers to consult but not modify combos", async () => {
    access.codes = ["stock.view"];
    render(<CombosPage />);
    expect(await screen.findByRole("heading", { name: "Combos" })).toBeVisible();
    expect(await screen.findByDisplayValue("Descripcion demo")).toBeDisabled();
    expect(screen.getByDisplayValue("2")).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Nuevo combo" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Guardar combo" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Desactivar" })).not.toBeInTheDocument();
    expect(rpc).not.toHaveBeenCalled();
  });
  it("does not show the catalog to members without stock.view", () => {
    access.codes = ["documents.create"];
    render(<CombosPage />);
    expect(screen.getByText(/No tenés permiso/)).toBeVisible();
    expect(screen.queryByText("Combo demo")).not.toBeInTheDocument();
  });
  it("retains edits but blocks save when the server revision changes", async () => {
    const { rerender } = render(<CombosPage />);
    fireEvent.change(await screen.findByDisplayValue("2"), { target: { value: "7" } });
    catalogState.version = "2026-12-30T20:01:00Z";
    rerender(<CombosPage />);
    expect(await screen.findByText(/El combo fue modificado/)).toBeVisible();
    expect(screen.getByDisplayValue("7")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Guardar combo" })).toBeDisabled();
    expect(rpc).not.toHaveBeenCalled();
  });
  it("blocks saves while the authoritative catalog request is incomplete", async () => {
    const { rerender } = render(<CombosPage />);
    await screen.findByDisplayValue("2");
    catalogState.error = true;
    rerender(<CombosPage />);
    expect(screen.getByRole("button", { name: "Guardar combo" })).toBeDisabled();
    expect(screen.getByText(/versión del catálogo no se pudo confirmar/)).toBeVisible();
  });
  it("uses an in-app confirmation before discarding unsaved changes", async () => {
    const nativeConfirm = vi.spyOn(window, "confirm");
    render(<CombosPage />);

    fireEvent.change(await screen.findByDisplayValue("2"), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Nuevo combo" }));

    expect(await screen.findByRole("alertdialog")).toHaveTextContent("¿Descartar cambios sin guardar?");
    expect(nativeConfirm).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Seguir editando" }));
    expect(screen.getByDisplayValue("5")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Nuevo combo" }));
    fireEvent.click(screen.getByRole("button", { name: "Descartar cambios" }));

    await waitFor(() => expect(screen.getByPlaceholderText("Kit aire acondicionado 1/4 - 1/2")).toHaveValue(""));

    fireEvent.change(screen.getByPlaceholderText("Kit aire acondicionado 1/4 - 1/2"), { target: { value: "Combo local" } });
    fireEvent.click(screen.getByRole("button", { name: "Limpiar" }));
    expect(await screen.findByRole("alertdialog")).toHaveTextContent("Descartar cambios sin guardar");

    fireEvent.click(screen.getByRole("button", { name: "Descartar cambios" }));
    await waitFor(() => expect(screen.getByPlaceholderText("Kit aire acondicionado 1/4 - 1/2")).toHaveValue(""));
    nativeConfirm.mockRestore();
  });
});
