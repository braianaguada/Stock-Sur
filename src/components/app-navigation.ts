import { canManageBillingSettings, canManageUsers, canViewBilling, canViewSettings, canViewSettlements, type AppRole } from "@/lib/permissions";

export const appNavGroups = [
  { id: "commercial", title: "Comercial", domainClassName: "domain-commercial" },
  { id: "inventory", title: "Inventario", domainClassName: "domain-inventory" },
  { id: "cash", title: "Finanzas", domainClassName: "domain-cash" },
  { id: "purchases", title: "Compras", domainClassName: "domain-purchases" },
  { id: "services", title: "Servicios", domainClassName: "domain-services" },
  { id: "admin", title: "Administración", domainClassName: "domain-admin" },
] as const;

type AppNavGroupId = (typeof appNavGroups)[number]["id"];

type AppNavItem = {
  title: string;
  url: string;
  group: AppNavGroupId | null;
  requiresSettlements?: true;
  requiresBilling?: true;
  requiresSuperadmin?: true;
  requiresAdmin?: true;
  viewPermission?: string;
};

export const appNavItems: readonly AppNavItem[] = [
  { title: "Inicio", url: "/", group: null },
  { title: "Ítems", url: "/items", group: "inventory", viewPermission: "stock.view" },
  { title: "Combos", url: "/combos", group: "inventory", viewPermission: "stock.view" },
  { title: "Stock", url: "/stock", group: "inventory", viewPermission: "stock.view" },
  { title: "Proveedores", url: "/suppliers", group: "purchases", viewPermission: "suppliers.view" },
  { title: "Órdenes de compra", url: "/purchase-orders", group: "purchases", viewPermission: "suppliers.view" },
  { title: "Precios", url: "/price-lists", group: "inventory", viewPermission: "price_lists.view" },
  { title: "Documentos", url: "/documents", group: "commercial", viewPermission: "documents.view" },
  { title: "Servicios", url: "/services/documents", group: "services", viewPermission: "documents.view" },
  { title: "Trabajos", url: "/service-jobs", group: "services", viewPermission: "customers.view" },
  { title: "Técnicos", url: "/technicians", group: "services", viewPermission: "customers.view" },
  { title: "Totales", url: "/cash-totals", group: "cash", viewPermission: "cash.view" },
  { title: "Caja", url: "/cash", group: "cash", viewPermission: "cash.view" },
  { title: "Rendiciones", url: "/settlements", group: "cash", requiresSettlements: true },
  { title: "Facturación", url: "/billing", group: "commercial", requiresBilling: true },
  { title: "Clientes", url: "/customers", group: "commercial", viewPermission: "customers.view" },
  { title: "Estado de cuenta", url: "/customer-account", group: "commercial", viewPermission: "customers.view" },
  { title: "Usuarios", url: "/users", group: "admin", requiresSuperadmin: true },
  { title: "Configuración", url: "/settings", group: "admin", requiresAdmin: true },
];

/** Navigation visibility only; database RLS and feature-level permission checks remain authoritative. */
export function visibleAppNavItems({
  roles, companyPermissionCodes, billingEnabled, companyReady,
}: {
  roles: AppRole[];
  companyRoleCodes: string[];
  companyPermissionCodes: string[];
  billingEnabled: boolean;
  companyReady: boolean;
}) {
  // Effective permissions already incorporate per-user ALLOW/DENY overrides. A
  // company role named admin does not override an explicit DENY in the server.
  const context = { companyPermissionCodes };
  const isAdmin = roles.includes("superadmin") || roles.includes("admin");
  return appNavItems.filter((item) => {
    if (item.url === "/") return true;
    if (item.requiresSuperadmin) return canManageUsers(roles);
    if (!companyReady) return false;
    if (item.requiresAdmin) return canViewSettings(roles, context) || (billingEnabled && canManageBillingSettings(roles, context));
    if (item.requiresBilling) return billingEnabled && canViewBilling(roles, context);
    if (item.requiresSettlements) return canViewSettlements(roles, context);
    return !item.viewPermission || isAdmin || companyPermissionCodes.includes(item.viewPermission);
  });
}
