import { fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { AppLayout } from "@/components/AppLayout";
import { appNavGroups, appNavItems, visibleAppNavItems } from "@/components/app-navigation";
import { useNavigationRisk } from "@/hooks/use-navigation-risk";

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

vi.mock("@/features/notifications/useOperationalAlertDetails",()=>({useOperationalAlertDetails:()=>({data:[],isLoading:false,isError:false,isFetching:false,refetch:vi.fn()})}));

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

  it("keeps an edited workspace until explicit navigation confirmation", async () => {
    function Draft() { useNavigationRisk({dirty:true}); return <div>Borrador</div>; }
    renderLayout("/items", <Draft />);
    const desktop = screen.getByRole("navigation", { name: "Navegación de escritorio" });
    const item = within(desktop).getByRole("link", { name: "Ítems" });
    const target = within(desktop).getByRole("link", { name: "Técnicos" });
    fireEvent.click(target);
    const confirm = await screen.findByRole("alertdialog");
    expect(confirm).toHaveTextContent("¿Salir sin guardar?");
    expect(item).toHaveAttribute("aria-current","page");
    fireEvent.click(within(confirm).getByRole("button",{name:"Seguir editando"}));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(item).toHaveAttribute("aria-current","page");
    fireEvent.click(target);
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button",{name:"Salir sin guardar"}));
    await waitFor(() => expect(target).toHaveAttribute("aria-current","page"));
  });
  it("guards same-module links that would discard a query-selected editor", async () => {
    function Draft() { useNavigationRisk({dirty:true}); return <div>Borrador</div>; }
    renderLayout("/purchase-orders?order=fixture", <Draft />);
    const desktop = screen.getByRole("navigation", {name:"Navegación de escritorio"});
    fireEvent.click(within(desktop).getByRole("link",{name:"Órdenes de compra"}));
    expect(await screen.findByRole("alertdialog")).toHaveTextContent("¿Salir sin guardar?");
  });
  it("does not sign out without confirmation while an edit is active", async () => {
    function Draft() { useNavigationRisk({dirty:true}); return <div>Borrador</div>; }
    renderLayout("/items", <Draft />);
    fireEvent.click(screen.getByRole("button",{name:"Cerrar sesión"}));
    expect(authState.signOut).not.toHaveBeenCalled();
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button",{name:"Seguir editando"}));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(authState.signOut).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button",{name:"Cerrar sesión"}));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button",{name:"Salir sin guardar"}));
    expect(authState.signOut).toHaveBeenCalledOnce();
  });
  it("asks before switching companies and only switches when confirmed", async () => {
    function Draft() { useNavigationRisk({dirty:true}); return <div>Borrador</div>; }
    authState.switchCompany.mockResolvedValue(secondCompany);
    renderLayout("/items", <Draft />);
    const chooseCompany = async () => {
      fireEvent.keyDown(screen.getByRole("combobox", {name:"Empresa activa"}), {key:"ArrowDown"});
      fireEvent.click(await screen.findByRole("option", {name:secondCompany.name}));
      return screen.findByRole("alertdialog");
    };
    fireEvent.click(within(await chooseCompany()).getByRole("button",{name:"Seguir editando"}));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(authState.switchCompany).not.toHaveBeenCalled();
    fireEvent.click(within(await chooseCompany()).getByRole("button",{name:"Salir sin guardar"}));
    await waitFor(() => expect(authState.switchCompany).toHaveBeenCalledOnce());
    expect(authState.switchCompany).toHaveBeenCalledWith(secondCompany.id);
  });
  it("blocks shell navigation while a save is pending", () => {
    function Draft() { useNavigationRisk({dirty:true,busy:true}); return <div>Borrador</div>; }
    renderLayout("/items", <Draft />);
    const desktop = screen.getByRole("navigation", { name: "Navegación de escritorio" });
    fireEvent.click(within(desktop).getByRole("link", {name:"Técnicos"}));
    expect(within(desktop).getByRole("link", {name:"Ítems"})).toHaveAttribute("aria-current","page");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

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

  it("keeps one account menu and logout action reachable on mobile", async () => {
    renderLayout();
    fireEvent.click(screen.getByRole("button", { name: "Cuenta y sesión" }));
    const menu = await screen.findByRole("dialog", { name: "Mi cuenta" });
    expect(within(menu).getByText("admin@stocksur.test")).toBeInTheDocument();
    expect(within(menu).getByText("Empresa Demo")).toBeInTheDocument();
    fireEvent.click(within(menu).getByRole("button", { name: "Cerrar sesión" }));
    expect(authState.signOut).toHaveBeenCalledOnce();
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

  it("hides unpermitted modules in both navigation surfaces without hiding authorized ones", async () => {
    authState = {...authState, roles:["user"], companyPermissionCodes:["cash.view", "documents.view"]};
    renderLayout("/cash");
    const desktop = screen.getByRole("navigation", {name: "Navegación de escritorio"});
    expect(within(desktop).getByRole("link",{name:"Caja"})).toBeInTheDocument();
    expect(within(desktop).getByRole("link",{name:"Documentos"})).toBeInTheDocument();
    expect(within(desktop).queryByRole("link",{name:"Stock"})).not.toBeInTheDocument();
    expect(within(desktop).queryByRole("link",{name:"Proveedores"})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:/Abrir módulos/i}));
    const popup = await screen.findByRole("dialog");
    expect(within(popup).getByRole("link",{name:"Caja"})).toBeInTheDocument();
    expect(within(popup).queryByRole("link",{name:"Stock"})).not.toBeInTheDocument();
    expect(within(popup).queryByRole("link",{name:"Precios"})).not.toBeInTheDocument();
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

it("uses exact view permission families and hides old context during company selection", () => {
  const input={roles:["user"] as const,companyRoleCodes:[],companyPermissionCodes:["stock.view","customers.view"],billingEnabled:false,companyReady:true};
  const urls=(ready:boolean)=>visibleAppNavItems({...input,roles:[...input.roles],companyReady:ready}).map(item=>item.url);
  expect(urls(true)).toEqual(expect.arrayContaining(["/items","/stock","/combos","/customers","/technicians","/service-jobs","/customer-account"]));
  expect(urls(true)).not.toContain("/cash");
  expect(urls(false)).toEqual(["/"]);
  expect(visibleAppNavItems({...input,roles:[...input.roles],companyRoleCodes:["admin"]}).map(item=>item.url)).not.toContain("/cash");
});
