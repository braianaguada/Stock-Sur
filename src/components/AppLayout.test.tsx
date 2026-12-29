import { fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { AppLayout } from "@/components/AppLayout";
import { appNavGroups, appNavItems } from "@/components/app-navigation";

const baseCompany = { id: "company-1", name: "Empresa Demo", slug: "empresa-demo", status: "ACTIVE" };
const secondCompany = { id: "company-2", name: "Empresa Asignada", slug: "empresa-asignada", status: "ACTIVE" };

let authState = {
  signOut: vi.fn(),
  user: { id: "user-1", email: "admin@stocksur.test" },
  roles: ["admin"],
  companies: [baseCompany, secondCompany],
  currentCompany: baseCompany,
  companyRoleCodes: [],
  companyPermissionCodes: [],
  loading: false,
  switchingCompany: false,
  switchCompany: vi.fn(),
};

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => authState,
}));

vi.mock("@/features/index/hooks/useDashboardStats", () => ({
  useDashboardStats: () => ({
    dashboard: { actions: [], capabilities: { cash: true, stock: true, customers: true } },
    error: null,
    isLoading: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
}));

vi.mock("@/contexts/company-brand-context", () => ({
  useCompanyBrand: () => ({
    settings: {
      app_name: "Empresa Demo",
      logo_url: null,
      primary_color: "#123456",
      secondary_color: "#654321",
      accent_color: "#abcdef",
    },
  }),
}));

describe("AppLayout", () => {
  beforeEach(() => {
    authState = {
      signOut: vi.fn(),
      user: { id: "user-1", email: "admin@stocksur.test" },
      roles: ["admin"],
      companies: [baseCompany, secondCompany],
      currentCompany: baseCompany,
      companyRoleCodes: [],
      companyPermissionCodes: [],
      loading: false,
      switchingCompany: false,
      switchCompany: vi.fn(),
    };
  });

  const renderLayout = (initialPath = "/items", children: ReactNode = <div>contenido demo</div>) => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });

    return render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter
          initialEntries={[initialPath]}
          future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
        >
          <AppLayout>{children}</AppLayout>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  };

  it("renders the branded shell with navigation, account actions and company selector", () => {
    renderLayout();

    expect(screen.getAllByText("Empresa Demo").length).toBeGreaterThan(0);
    expect(screen.getAllByRole("banner")).toHaveLength(1);
    const desktop = screen.getByRole("navigation", { name: "Navegación de escritorio" });
    expect(within(desktop).getByRole("link", { name: "Ítems" })).toHaveAttribute("aria-current", "page");
    expect(within(desktop).getByRole("link", { name: "Técnicos" })).toHaveAttribute("href", "/technicians");
    expect(screen.getByText("admin@stocksur.test")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Cerrar sesi/ })).toBeInTheDocument();
    expect(screen.getByRole("combobox")).toBeInTheDocument();
    expect(screen.getByText("contenido demo")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Alertas operativas: sin pendientes visibles" })).toBeInTheDocument();

    const navigation = screen.getByRole("navigation", { name: /Navegación principal/i });
    expect(navigation).not.toHaveClass("overflow-x-auto");
    expect(screen.getByText("contenido demo").parentElement).toHaveClass("px-4", "sm:px-6");

    fireEvent.click(screen.getByRole("button", { name: /Abrir módulos/i }));
    expect(screen.getByRole("link", { name: "Ítems" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Técnicos" })).toHaveAttribute("href", "/technicians");
    expect(screen.getByRole("link", { name: "Rendiciones" })).toHaveAttribute("href", "/settlements");
    expect(screen.getByRole("link", { name: /Configuraci/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Usuarios" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Comercial" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Inventario" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Finanzas" })).toBeInTheDocument();
  });

  it("opens module search with Ctrl+K, matches accents and keeps current permissions", async () => {
    renderLayout();
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const search = await screen.findByRole("textbox", { name: "Buscar módulos" });
    await waitFor(() => expect(search).toHaveFocus());
    fireEvent.change(search, { target: { value: "tecnicos" } });
    expect(within(screen.getByRole("dialog")).getByRole("link", { name: "Técnicos" })).toHaveAttribute("href", "/technicians");
    expect(within(screen.getByRole("dialog")).queryByRole("link", { name: "Usuarios" })).not.toBeInTheDocument();
    fireEvent.keyDown(search, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("restores the desktop module-search button focus on close", async () => {
    renderLayout();
    const button = screen.getByRole("button", { name: "Todos los módulos" });
    button.focus();
    fireEvent.click(button);
    const search = await screen.findByRole("textbox", { name: "Buscar módulos" });
    fireEvent.keyDown(search, { key: "Escape" });
    await waitFor(() => expect(button).toHaveFocus());
  });

  it("updates the active navigation state for the current route", () => {
    renderLayout("/cash");

    fireEvent.click(screen.getByRole("button", { name: /Módulo activo: Caja/i }));
    expect(screen.getByRole("link", { current: "page" })).toHaveAttribute("href", "/cash");
  });

  it("renders protected routes that are not listed as navigation modules", () => {
    renderLayout("/imports");

    expect(screen.getByText("contenido demo")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Abrir módulos$/i })).toBeInTheDocument();
  });

  it("shows a static company label instead of a selector when there is one company", () => {
    authState = {
      ...authState,
      companies: [baseCompany],
      currentCompany: baseCompany,
    };

    renderLayout();

    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.getAllByText("Empresa Demo").length).toBeGreaterThan(0);
  });

  it("blocks operational content when the user has no active company", () => {
    authState = {
      ...authState,
      companies: [],
      currentCompany: null,
    };

    renderLayout();

    expect(screen.getByText("Tu usuario no tiene acceso a ninguna empresa activa.")).toBeInTheDocument();
    expect(screen.queryByText("contenido demo")).not.toBeInTheDocument();
  });
});

describe("AppSidebar navigation configuration", () => {
  it("assigns every module to one declared group without duplicate routes", () => {
    const groupIds = new Set(appNavGroups.map((group) => group.id));
    const modules = appNavItems.filter((item) => item.url !== "/");

    expect(new Set(appNavItems.map((item) => item.url)).size).toBe(appNavItems.length);
    expect(modules.every((item) => item.group !== null && groupIds.has(item.group))).toBe(true);
    expect(appNavGroups.every((group) => modules.some((item) => item.group === group.id))).toBe(true);
  });
});
