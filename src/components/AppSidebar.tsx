import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Boxes, ChevronRight, CircleDollarSign, ClipboardList, FileText, Home, LayoutGrid, LogOut, Package, Search, Settings2, ShieldAlert, ShoppingCart, Tags, Truck, UsersRound, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { StockSurMark } from "@/components/StockSurMark";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/contexts/AuthContext";
import { useCompanyBrand } from "@/contexts/company-brand-context";
import { useToast } from "@/hooks/use-toast";
import { getErrorMessage } from "@/lib/errors";
import { canManageUsers, canViewBilling, canViewSettings, canViewSettlements } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { billingFeatureEnabled } from "@/lib/features";
import { appNavGroups, appNavItems } from "@/components/app-navigation";
import { uxNavigationControl } from "@/features/ux-analytics/catalog";
import { OperationalNotificationCenter } from "@/features/notifications/components/OperationalNotificationCenter";
import { GlobalQuickPriceConsultation } from "@/features/price-lists/components/GlobalQuickPriceConsultation";

const normalizeModuleSearch = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("es").trim();

const navIcons: Record<string, typeof Home> = {
  "/": Home, "/items": Package, "/combos": Boxes, "/stock": Boxes,
  "/suppliers": Truck, "/purchase-orders": ShoppingCart, "/price-lists": Tags,
  "/documents": FileText, "/services/documents": ClipboardList,
  "/service-jobs": Wrench, "/technicians": UsersRound, "/cash-totals": CircleDollarSign,
  "/cash": CircleDollarSign, "/settlements": ClipboardList, "/billing": FileText,
  "/customers": UsersRound, "/customer-account": ClipboardList, "/users": UsersRound,
  "/settings": Settings2,
};

export function AppSidebar({ showOperations = true }: { showOperations?: boolean }) {
  const location = useLocation();
  const [modulesOpen, setModulesOpen] = useState(false);
  const [moduleSearch, setModuleSearch] = useState("");
  const moduleTriggerRef = useRef<HTMLElement | null>(null);
  const navigatingFromModuleRef = useRef(false);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const {
    signOut,
    user,
    actorUser,
    roles,
    companies,
    currentCompany,
    companyRoleCodes,
    companyPermissionCodes,
    switchCompany,
    switchingCompany,
    isImpersonating,
    impersonationMeta,
    stopImpersonation,
  } = useAuth();
  const { settings } = useCompanyBrand();

  const handleCompanyChange = async (companyId: string) => {
    if (!companyId || companyId === currentCompany?.id || switchingCompany) return;

    try {
      const nextCompany = await switchCompany(companyId);
      queryClient.clear();
      navigate("/", { replace: true });
      toast({
        title: "Empresa activa actualizada",
        description: `Ahora operas con ${nextCompany.name}.`,
      });
    } catch (error) {
      queryClient.clear();
      navigate("/", { replace: true });
      toast({
        title: "No se pudo cambiar de empresa",
        description: getErrorMessage(error),
        variant: "destructive",
      });
    }
  };

  const handleStopImpersonation = async () => {
    try {
      await stopImpersonation();
      toast({
        title: "Sesion restaurada",
        description: `Volviste a operar como ${actorUser?.email ?? "tu usuario real"}.`,
      });
    } catch (error) {
      toast({
        title: "No se pudo volver a tu sesion",
        description: getErrorMessage(error),
        variant: "destructive",
      });
    }
  };

  const visibleNavItems = appNavItems.filter((item) => {
    if (item.requiresSuperadmin) return canManageUsers(roles);
    if (item.requiresAdmin) return canViewSettings(roles, { companyRoleCodes, companyPermissionCodes });
    if (item.requiresBilling) {
      return billingFeatureEnabled && canViewBilling(roles, { companyRoleCodes, companyPermissionCodes });
    }
    if (item.requiresSettlements) {
      return canViewSettlements(roles, { companyRoleCodes, companyPermissionCodes });
    }
    return true;
  });

  const userInitial = (user?.email?.[0] ?? currentCompany?.name?.[0] ?? "S").toUpperCase();

  const isItemActive = (url: string) =>
    location.pathname === url || (url !== "/" && location.pathname.startsWith(`${url}/`));
  const activeItem = visibleNavItems.find((item) => isItemActive(item.url));
  const hasActiveModule = Boolean(activeItem && activeItem.url !== "/");
  const visibleGroups = appNavGroups.filter((group) => visibleNavItems.some((item) => item.group === group.id));

  const openModules = useCallback((trigger?: HTMLElement) => {
    navigatingFromModuleRef.current = false;
    moduleTriggerRef.current = trigger ?? null;
    setModuleSearch("");
    setModulesOpen(true);
  }, []);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      const target = event.target;
      const isEditable = target instanceof HTMLElement && (
        target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)
      );
      if (isEditable) return;

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        if (event.repeat || event.defaultPrevented) return;
        event.preventDefault();
        openModules(document.activeElement instanceof HTMLElement ? document.activeElement : undefined);
      }
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [openModules]);



  const normalizedModuleSearch = normalizeModuleSearch(moduleSearch);
  const hasModuleResults = visibleNavItems.some((item) => (
    item.group !== null && (!normalizedModuleSearch || normalizeModuleSearch(item.title).includes(normalizedModuleSearch))
  ));

  return (
    <>
      <aside className="app-sidebar fixed inset-y-0 left-0 z-40 hidden w-56 flex-col border-r lg:flex" aria-label="Accesos principales">
        <Link to="/" data-ux-control="nav.home" className="mx-4 mt-5 flex items-center gap-2.5 rounded-md px-2 py-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {settings.logo_url ? <img src={settings.logo_url} alt="" className="h-8 w-8 shrink-0 rounded-lg object-contain" /> : <StockSurMark className="h-8 w-8" />}
          <span className="min-w-0 truncate text-lg font-bold tracking-tight text-foreground" title={settings.app_name ?? "Stock Sur"}>{settings.app_name ?? "Stock Sur"}</span>
        </Link>
        <nav aria-label="Navegación de escritorio" className="min-h-0 flex-1 overflow-y-auto px-3 pt-4 pb-2">
          <div className="space-y-1">
            <p className="px-3 text-xs font-semibold text-muted-foreground">General</p>
            <Link to="/" data-ux-control="nav.home" aria-current={location.pathname === "/" ? "page" : undefined} className={cn("app-nav-link", location.pathname === "/" && "app-nav-link-active")}>
              <Home className="h-4 w-4 shrink-0" aria-hidden="true" /> Inicio
            </Link>
          </div>
          {visibleGroups.map((group) => (
            <section key={group.id} aria-labelledby={`sidebar-${group.id}`} className="mt-3 space-y-0.5">
              <h2 id={`sidebar-${group.id}`} className="px-3 text-xs font-semibold text-muted-foreground">{group.title}</h2>
              {visibleNavItems.filter((item) => item.group === group.id).map((item) => {
                const Icon = navIcons[item.url] ?? LayoutGrid;
                const active = isItemActive(item.url);
                return <Link key={item.url} to={item.url} data-ux-control={uxNavigationControl(item.url)} aria-current={active ? "page" : undefined} className={cn("app-nav-link", active && "app-nav-link-active")}>
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{item.title}</span>
                  {active ? <span className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden="true" /> : null}
                </Link>;
              })}
            </section>
          ))}
        </nav>
        <button type="button" onClick={(event) => openModules(event.currentTarget)} className="app-nav-link mx-3 mb-3 !w-auto border-t rounded-none pt-3" aria-label="Todos los módulos" title="Todos los módulos (Ctrl + K)">
          <LayoutGrid className="h-4 w-4" aria-hidden="true" />
          <span className="flex-1 whitespace-nowrap text-left">Todos los módulos</span>
        </button>
      </aside>
      <header className="app-topbar sticky top-0 z-30 border-b bg-card lg:pl-56">
        <div className="mx-auto max-w-[var(--content-max)] px-4 sm:px-6">
          {isImpersonating ? (
            <div role="status" className="my-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm">
              <div className="flex min-w-0 items-start gap-2">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="break-words font-semibold">Estás operando como {impersonationMeta?.targetEmail ?? user?.email ?? "usuario impersonado"}</p>
                  <p className="break-words text-xs text-muted-foreground">Sesión real: {actorUser?.email ?? impersonationMeta?.actorEmail ?? "superadmin"}</p>
                </div>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={() => void handleStopImpersonation()}>Volver a mi sesión</Button>
            </div>
          ) : null}
          <div className="flex min-h-[58px] flex-wrap items-center justify-between gap-x-3 gap-y-2 py-2">
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <div className="lg:hidden">
                {settings.logo_url ? <img src={settings.logo_url} alt={settings.app_name ?? "Stock Sur"} className="h-8 w-8 rounded-lg object-contain" /> : <StockSurMark className="h-8 w-8" />}
              </div>
              <div className="hidden min-w-0 items-center gap-2 text-sm lg:flex">
                <span className="truncate text-muted-foreground">{appNavGroups.find((group) => group.id === activeItem?.group)?.title ?? "General"}</span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="truncate font-semibold text-foreground">{activeItem?.title ?? "Operación"}</span>
              </div>
              <div className="min-w-0 lg:hidden">
                <p className="truncate text-sm font-semibold">{settings.app_name ?? "Stock Sur"}</p>
                <p className="truncate text-xs text-muted-foreground">{activeItem?.title ?? "Gestión comercial"}</p>
              </div>
            </div>
            <div className="order-last flex w-full min-w-0 flex-wrap items-center justify-end gap-1.5 sm:gap-2 lg:order-none lg:w-auto">
              {showOperations ? <GlobalQuickPriceConsultation placement="header" /> : null}
              {showOperations ? <OperationalNotificationCenter /> : null}
              {companies.length > 1 ? (
                <div className="w-[155px] min-w-0 max-w-full sm:w-[200px]">
                  <Select value={currentCompany?.id ?? undefined} onValueChange={(companyId) => void handleCompanyChange(companyId)} disabled={switchingCompany}>
                    <SelectTrigger aria-label="Empresa activa" className="h-9 min-w-0 rounded-lg bg-card px-3 text-sm shadow-none">
                      <SelectValue placeholder={switchingCompany ? "Cambiando empresa…" : "Empresa activa"} />
                    </SelectTrigger>
                    <SelectContent>{companies.map((company) => <SelectItem key={company.id} value={company.id}>{company.name}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              ) : currentCompany ? (
                <div className="max-w-[110px] truncate text-xs font-medium sm:max-w-[180px] sm:text-sm" title={currentCompany.name}>{currentCompany.name}</div>
              ) : (
                <span className="rounded-md border border-destructive/25 bg-destructive/10 px-2 py-1 text-xs font-medium text-destructive">Sin empresa activa</span>
              )}
              <div className="flex shrink-0 items-center gap-1.5 border-l pl-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-muted text-xs font-bold text-foreground" title={user?.email ?? "Usuario"} aria-hidden="true">{userInitial}</div>
                <p className="hidden max-w-[145px] truncate text-sm text-foreground xl:block" title={user?.email ?? undefined}>{user?.email ?? "Usuario"}</p>
                <Button type="button" variant="ghost" size="icon" onClick={signOut} aria-label="Cerrar sesión" title="Cerrar sesión" className="h-9 w-9 rounded-lg text-muted-foreground">
                  <LogOut className="h-4 w-4" />
                </Button>
              </div>
            </div>
            <nav aria-label="Navegación principal" className="flex items-center gap-1 lg:hidden">
              <Link to="/" data-ux-control="nav.home" aria-label="Inicio" aria-current={location.pathname === "/" ? "page" : undefined} className={cn("app-nav-link h-9 w-auto px-2.5", location.pathname === "/" && "app-nav-link-active")}><Home className="h-4 w-4" aria-hidden="true" /></Link>
              <Dialog open={modulesOpen} onOpenChange={(open) => { setModulesOpen(open); if (!open) setModuleSearch(""); }}>
                <DialogTrigger asChild>
                  <Button
                    data-ux-control="nav.modules"
                    type="button"
                    variant="outline"
                    onClick={() => {
                      navigatingFromModuleRef.current = false;
                      moduleTriggerRef.current = null;
                      setModuleSearch("");
                    }}
                    className={cn(
                      "h-9 min-w-0 justify-start gap-2 rounded-lg px-2.5 text-[13px] font-medium text-muted-foreground",
                      hasActiveModule && "bg-accent/55 text-foreground",
                    )}
                    aria-label={`Abrir módulos${hasActiveModule ? `. Módulo activo: ${activeItem?.title}` : ""}`}
                  >
                    <LayoutGrid className="h-4 w-4 shrink-0" />
                    <span className="hidden sm:inline">Módulos</span>

                  </Button>
                </DialogTrigger>
                <DialogContent
                  variant="command"
                  className="max-w-3xl rounded-xl p-4 sm:p-6"
                  onOpenAutoFocus={(event) => {
                    const field = document.querySelector<HTMLInputElement>('[data-module-search]');
                    if (field) { event.preventDefault(); field.focus(); }
                  }}
                  onCloseAutoFocus={(event) => {
                    if (navigatingFromModuleRef.current) {
                      event.preventDefault();
                      navigatingFromModuleRef.current = false;
                      moduleTriggerRef.current = null;
                      document.getElementById("contenido-principal")?.focus({ preventScroll: true });
                      return;
                    }
                    const trigger = moduleTriggerRef.current;
                    if (!trigger) return;
                    event.preventDefault();
                    moduleTriggerRef.current = null;
                    trigger.focus();
                  }}
                >
                  <DialogHeader>
                    <DialogTitle>Módulos operativos</DialogTitle>
                    <DialogDescription>Accesos agrupados según la tarea que necesitás realizar.</DialogDescription>
                  </DialogHeader>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                    <Input data-module-search value={moduleSearch} onChange={(event) => setModuleSearch(event.target.value)} className="h-11 rounded-xl pl-10" aria-label="Buscar módulos" placeholder="Buscar módulos (Ctrl + K)" />
                  </div>
                  <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                    {!hasModuleResults ? (
                      <div className="flex min-h-36 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border/70 px-5 text-center sm:col-span-2 lg:col-span-3">
                        <p className="text-sm text-muted-foreground">No encontramos módulos con ese nombre.</p>
                        {normalizedModuleSearch ? (
                          <Button type="button" variant="outline" size="sm" onClick={() => setModuleSearch("")}>
                            Limpiar búsqueda
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                    {appNavGroups.map((group) => {
                      const items = visibleNavItems.filter((item) => item.group === group.id && (!normalizedModuleSearch || normalizeModuleSearch(item.title).includes(normalizedModuleSearch)));
                      if (items.length === 0) return null;

                      return (
                        <section key={group.title} aria-labelledby={`nav-group-${group.title}`} className={cn("space-y-2", group.domainClassName)}>
                          <h3
                            id={`nav-group-${group.title}`}
                            className="flex items-center gap-2 border-b border-[hsl(var(--domain-accent))]/20 pb-2 text-xs font-semibold uppercase tracking-[0.14em] text-foreground"
                          >
                            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[hsl(var(--domain-accent))]" />
                            {group.title}
                          </h3>
                          <div className="grid gap-1">
                            {items.map((item) => {
                              const isActive = isItemActive(item.url);
                              return (
                                <Link
                                  key={item.url}
                                  to={item.url}
                                  data-ux-control={uxNavigationControl(item.url)}
                                  aria-current={isActive ? "page" : undefined}
                                  onClick={() => { navigatingFromModuleRef.current = true; setModulesOpen(false); }}
                                  className={cn(
                                    "flex min-h-10 items-center rounded-lg border border-transparent px-3 py-2 text-sm text-muted-foreground transition-colors hover:border-[hsl(var(--domain-accent))]/15 hover:bg-[hsl(var(--domain-accent))]/[.07] hover:text-foreground",
                                    isActive && "domain-selection font-semibold text-foreground",
                                  )}
                                >
                                  {item.title}
                                </Link>
                              );
                            })}
                          </div>
                        </section>
                      );
                    })}
                  </div>
                </DialogContent>
              </Dialog>
            </nav>
          </div>
        </div>
      </header>
    </>
  );
}
