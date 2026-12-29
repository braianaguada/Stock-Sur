/** Closed catalog: never derive telemetry fields from labels, user data, routes with IDs or search. */
export const UX_ROUTES = {
  "/": ["home", "Inicio"],
  "/items": ["items", "Ítems"],
  "/stock": ["stock", "Stock"],
  "/price-lists": ["prices", "Precios"],
  "/documents": ["documents", "Documentos"],
  "/services/documents": ["services", "Presupuestos de servicio"],
  "/cash": ["cash", "Caja"],
  "/cash-totals": ["cash-totals", "Totales"],
  "/settings": ["settings", "Configuración"],
  "/combos": ["combos", "Combos"],
  "/suppliers": ["suppliers", "Proveedores"],
  "/purchase-orders": ["purchases", "Órdenes de compra"],
  "/imports": ["imports", "Importaciones"],
  "/quotes": ["quotes", "Cotizaciones"],
  "/service-jobs": ["jobs", "Trabajos"],
  "/technicians": ["technicians", "Técnicos"],
  "/customers": ["customers", "Clientes"],
  "/customer-account": ["accounts", "Cuenta corriente"],
  "/settlements": ["settlements", "Rendiciones"],
  "/billing": ["billing", "Facturación"],
} as const;
export type UxRoute = typeof UX_ROUTES[keyof typeof UX_ROUTES][0];
export const UX_ROUTE_OPTIONS = Object.values(UX_ROUTES);
export const UX_ROUTE_LABELS = Object.fromEntries(UX_ROUTE_OPTIONS) as Record<UxRoute, string>;
export function uxRoute(pathname: string): UxRoute | null {
  return Object.prototype.hasOwnProperty.call(UX_ROUTES, pathname) ? UX_ROUTES[pathname as keyof typeof UX_ROUTES][0] : null;
}

export const UX_CONTROLS = {
  "items.new": ["items", "Nuevo ítem"],
  "items.save": ["items", "Guardar ítem"],
  "items.cost": ["items", "Guardar costo"],
  "items.price": ["items", "Guardar precio particular"],
  "items.stock": ["items", "Registrar entrada desde ficha"],
  "stock.new": ["stock", "Nuevo movimiento"],
  "stock.save": ["stock", "Guardar movimiento"],
  "prices.quick": ["prices", "Consulta rápida"],
  "prices.list": ["prices", "Ver lista"],
  "prices.cost": ["prices", "Actualizar costo"],
  "prices.override": ["prices", "Guardar precio particular"],
  "prices.recalculate": ["prices", "Recalcular precios"],
  "documents.new-budget": ["documents", "Nuevo presupuesto"],
  "documents.new-remito": ["documents", "Nuevo remito"],
  "documents.save": ["documents", "Guardar borrador"],
  "documents.submit": ["documents", "Emitir documento"],
  "services.new": ["services", "Nuevo presupuesto de servicio"],
  "services.save": ["services", "Guardar presupuesto de servicio"],
  "cash.new-sale": ["cash", "Nueva venta"],
  "cash.sale": ["cash", "Registrar venta"],
  "cash.new-expense": ["cash", "Registrar gasto"],
  "cash.expense": ["cash", "Guardar gasto"],
  "cash.close": ["cash", "Cerrar caja"],
  "settings.save": ["settings", "Guardar configuración"],
} as const;
export const UX_FLOW_CONTROLS = [
  "items.save", "stock.save", "prices.cost", "prices.override", "prices.recalculate",
  "documents.save", "services.save", "cash.sale", "cash.expense", "settings.save",
] as const;
export type UxFlow = (typeof UX_FLOW_CONTROLS)[number];
export type UxControl = keyof typeof UX_CONTROLS | `nav.${UxRoute}` | "nav.modules";
export type UxViewport = "compact" | "wide";
export type UxKind = "view" | "click" | "start" | "success" | "error";
export type UxEvent = {
  route: UxRoute; control: UxControl | "page"; kind: UxKind; viewport: UxViewport;
  cell: number; // 6 × 6 coarse normalized region; -1 if not a click.
};
export const UX_GRID_SIZE = 6;
export const UX_RETENTION_DAYS = 30;
export function uxNavigationControl(pathname: string): UxControl | undefined {
  const target = uxRoute(pathname);
  return target ? `nav.${target}` : undefined;
}
export function uxControlLabel(value: string): string {
  if (value === "nav.modules") return "Abrir módulos";
  if (value.startsWith("nav.") && Object.prototype.hasOwnProperty.call(UX_ROUTE_LABELS, value.slice(4))) {
    return `Ir a ${UX_ROUTE_LABELS[value.slice(4) as UxRoute]}`;
  }
  return Object.prototype.hasOwnProperty.call(UX_CONTROLS, value) ? UX_CONTROLS[value as keyof typeof UX_CONTROLS][1] : "Control";
}
export function validUxFlow(value: unknown): value is UxFlow {
  return typeof value === "string" && (UX_FLOW_CONTROLS as readonly string[]).includes(value);
}
export function matchesControl(route: UxRoute, control: string): control is UxControl {
  if (control === "nav.modules") return true;
  if (control.startsWith("nav.")) return Object.prototype.hasOwnProperty.call(UX_ROUTE_LABELS, control.slice(4));
  return Object.prototype.hasOwnProperty.call(UX_CONTROLS, control) && UX_CONTROLS[control as keyof typeof UX_CONTROLS][0] === route;
}
