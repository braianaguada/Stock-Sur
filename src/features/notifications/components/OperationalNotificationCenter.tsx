import { useState } from "react";
import { AlertTriangle, Bell, CheckCircle2, Loader2, RefreshCw } from "lucide-react";
import { Link } from "react-router-dom";
import { StatusBadge } from "@/components/common/VisualSystem";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useAuth } from "@/contexts/AuthContext";
import { usableDashboardActions } from "@/features/index/dashboard-insights";
import { useDashboardStats } from "@/features/index/hooks/useDashboardStats";
import {
  buildOperationalNotifications,
  countOperationalPendings,
} from "@/features/notifications/operational-notifications";
import { ClearableSearchInput } from "@/components/common/ClearableSearchInput";
import { useOperationalAlertDetails, type AlertCase } from "../useOperationalAlertDetails";
import type { DashboardAction } from "@/features/index/dashboard-insights";
import { cn } from "@/lib/utils";

const DETAIL_ACTIONS: Record<string,Pick<DashboardAction,"label"|"tone"|"detail"|"href">> = {
  "stock-negative":{label:"Existencias negativas",tone:"danger",detail:"Revisar movimientos antes de ajustar.",href:"/stock?tab=current&alert=negative"},
  "stock-low":{label:"Stock bajo",tone:"warning",detail:"Existencia positiva por debajo de la regla del catálogo.",href:"/stock?tab=current&alert=low"},
  "missing-cost":{label:"Productos con stock sin costo base",tone:"warning",detail:"No valorizados en capital.",href:"/price-lists?tab=base"},
  "pending-prices":{label:"Precios por revisar",tone:"warning",detail:"Pares lista/producto pendientes de actualización.",href:"/price-lists?tab=lists"},
  "pending-receipts":{label:"Ventas sin comprobante",tone:"warning",detail:"Ventas registradas con comprobante pendiente.",href:"/cash"},
  "overdue-confirmed":{label:"Vencimientos confirmados",tone:"warning",detail:"Saldos impagos con fecha específica registrada en cuentas verificadas.",href:"/customer-account?status=overdue"},
  "account-reconciliation":{label:"Cuentas por conciliar",tone:"warning",detail:"Créditos de ajuste sin imputación inequívoca; sus vencimientos no se consideran confirmados.",href:"/customer-account?status=adjustment"},
};
export function OperationalNotificationCenter() {
  const [open, setOpen] = useState(false);
  const [search,setSearch]=useState("");
  const [selectedTone,setSelectedTone]=useState<DashboardAction["tone"]|"all">("all");
  const { currentCompany, roles, companyRoleCodes, companyPermissionCodes, loading } = useAuth();
  const { dashboard, error, isLoading, isFetching, refetch } = useDashboardStats({
    companyId: currentCompany?.id,
  });
  const details=useOperationalAlertDetails(currentCompany?.id);
  const previous = buildOperationalNotifications(usableDashboardActions(dashboard), {
    roles,
    companyRoleCodes,
    companyPermissionCodes,
  });
  const notifications:(DashboardAction & {cases?:AlertCase[]})[]=[
    ...(details.data??[]).filter(g=>DETAIL_ACTIONS[g.key]&&g.count>0).map(g=>({...DETAIL_ACTIONS[g.key],key:g.key,count:g.count,cases:g.cases})),
    ...previous.filter(g=>!DETAIL_ACTIONS[g.key]),
  ];
  const priority={danger:0,warning:1,info:2,default:3};notifications.sort((a,b)=>priority[a.tone]-priority[b.tone]||a.label.localeCompare(b.label));
  const pendingCount = countOperationalPendings(notifications);
  const countAvailable = !isLoading && !error && !details.isLoading && !details.isError && !!details.data;
  const fetching=isFetching||details.isFetching;
  const visible=notifications.filter(n=>(selectedTone==="all"||n.tone===selectedTone)&&[n.label,n.detail,...(n.cases??[]).map(c=>c.label+" "+c.detail)].some(t=>t.toLowerCase().includes(search.trim().toLowerCase())));
  const badge = pendingCount > 99 ? "99+" : String(pendingCount);

  if (!currentCompany || loading) return null;

  return (
    <Dialog open={open} onOpenChange={(next)=>{setOpen(next);if(!next){setSearch("");setSelectedTone("all");}}}>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="relative h-11 w-11 shrink-0 rounded-md bg-background/90 lg:h-9 lg:w-9"
          aria-label={!countAvailable ? "Alertas operativas: estado pendiente de verificar" : fetching ? "Alertas operativas: actualizando" : pendingCount > 0 ? `Alertas operativas: ${pendingCount} pendientes` : "Alertas operativas: sin pendientes visibles"}
        >
          <Bell className="h-4 w-4" />
          {countAvailable && pendingCount > 0 ? (
            <div className="absolute -right-2 -top-2">
              <StatusBadge tone="danger">{badge}</StatusBadge>
            </div>
          ) : null}
        </Button>
      </DialogTrigger>
      <DialogContent variant="form" className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Centro de alertas</DialogTitle>
          <DialogDescription>
            Pendientes accionables de {currentCompany.name}. Se muestran según tus permisos.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center justify-between gap-3 border-y py-3">
          <div>
            <p className="text-sm font-semibold">{countAvailable ? `${pendingCount} pendientes en ${notifications.length} categorías` : "Conteo por verificar"}</p>
          </div>
          <Button type="button" variant="ghost" size="sm" onClick={() => {void refetch();void details.refetch();}} disabled={fetching}>
            {fetching ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            Actualizar
          </Button>
        </div>

        {dashboard.capabilities.cash === undefined && countAvailable ? <p className="text-xs text-muted-foreground">Algunos contadores requieren el cálculo actualizado.</p> : null}
        {isLoading || details.isLoading ? (
          <div className="flex min-h-36 items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Revisando pendientes…
          </div>
        ) : error || details.isError || !details.data ? (
          <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
            No se pudieron actualizar las alertas. Podés reintentar sin perder ningún dato.
          </div>
        ) : notifications.length === 0 ? (
          <div className="flex min-h-40 flex-col items-center justify-center rounded-xl border border-dashed p-6 text-center">
            <CheckCircle2 className="mb-3 h-8 w-8 text-emerald-600" />
            <p className="font-semibold">No hay pendientes visibles</p>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex min-w-0 flex-wrap gap-2"><div className="min-w-0 basis-full sm:basis-0 sm:flex-1"><ClearableSearchInput aria-label="Buscar alertas" placeholder="Buscar pendientes…" value={search} onValueChange={setSearch} /></div>
              {(["all","danger","warning","info","default"] as const).map(t=><Button key={t} size="sm" variant={t===selectedTone?"secondary":"ghost"} onClick={()=>setSelectedTone(t)}>{t==="all"?"Todos":t==="danger"?"Críticas":t==="warning"?"Revisión":t==="info"?"Seguimiento":"Otros"}</Button>)}
            </div>
            {!visible.length&&<p className="text-sm text-muted-foreground">Sin coincidencias con los filtros.</p>}
            {visible.map((notification) => (
              <div
                key={notification.key}
                className={cn(
                  "block rounded-lg border border-border bg-card p-2.5",
                )}
              >
                <div className="flex items-start gap-3">
                  <AlertTriangle className={cn("mt-0.5 h-4 w-4 shrink-0",notification.tone==="danger"?"text-destructive":notification.tone==="warning"?"text-amber-700":"text-muted-foreground")} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-3">
                      <p className="font-semibold">{notification.label}</p>
                      <StatusBadge tone={notification.tone==="danger"?"danger":notification.tone==="warning"?"warning":"muted"}>{notification.count}</StatusBadge>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">{notification.detail}</p>
                    {notification.cases?.length ? <div className="mt-1.5 space-y-1">{notification.cases.filter(c=>!search||[notification.label,notification.detail,c.label,c.detail].join(" ").toLowerCase().includes(search.trim().toLowerCase())).map(c=><Link key={c.id} to={c.href} onClick={()=>setOpen(false)} className="flex flex-wrap items-center justify-between gap-1 rounded-md border border-current/10 bg-background/60 px-2 py-1.5 text-xs hover:underline"><span className="font-semibold">{c.label}</span><span>{c.detail} · Abrir →</span></Link>)}{notification.count>notification.cases.length&&<p className="text-xs">{notification.count-notification.cases.length} casos adicionales. <Link className="underline" to={notification.href} onClick={()=>setOpen(false)}>Ver sección</Link></p>}</div>:
                    <Link className="mt-2 inline-block text-xs font-semibold underline" to={notification.href} onClick={()=>setOpen(false)}>Abrir y resolver</Link>}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
