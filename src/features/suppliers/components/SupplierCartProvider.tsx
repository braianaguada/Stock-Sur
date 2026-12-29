import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { getNavigationRisk } from "@/hooks/use-navigation-risk";
import { comparisonSessionScope,clearOtherComparisonSessions } from "../comparison/comparison-session";
import { getEffectiveIdentityKey } from "@/contexts/auth-query-lifecycle";
import { EntityDialog } from "@/components/common/EntityDialog";
import { DataState } from "@/components/common/DataState";
import { useSupplierCart, SupplierCartContext } from "../hooks/useSupplierCart";
import { putCartEntry, validQuantity } from "../cart";
import { cartSessionKey, clearOtherCartSessions, EMPTY_CART, readCartSession, writeCartSession, type CartSessionState } from "../cart-session";
import { Button } from "@/components/ui/button";
import { ShoppingCart } from "lucide-react";

const CartWorkspace = lazy(() => import("./SupplierCartWorkspace").then(module => ({ default: module.SupplierCartWorkspace })));

export function SupplierCartProvider({ children }: { children: ReactNode }) {
  const { currentCompany, loading, switchingCompany, roles, companyPermissionCodes, user, actorUser, impersonationMeta, isImpersonating } = useAuth();
  const allowed = Boolean(!isImpersonating && user && currentCompany?.status === "ACTIVE" && !loading && !switchingCompany &&
    (roles.includes("superadmin") || roles.includes("admin") || companyPermissionCodes.includes("suppliers.edit")));
  const companyId = allowed ? currentCompany!.id : null;
  const identity = getEffectiveIdentityKey({ actorUserId: actorUser?.id ?? null, effectiveUserId: user?.id ?? null, impersonationId: impersonationMeta?.impersonationId ?? null });
  const scope = companyId ? cartSessionKey(identity, companyId) : undefined;
  const compareScope=user&&currentCompany?comparisonSessionScope(identity,currentCompany.id):null;
  useEffect(()=>{
    // On an ordinary F5, wait for auth hydration before deleting prior stored data.
    // Once authenticated, only the validated current company + effective identity survives.
    if (loading || switchingCompany) return;
    try { clearOtherCartSessions(sessionStorage,scope);clearOtherComparisonSessions(sessionStorage,compareScope); } catch { /* storage unavailable; draft write remains guarded */ }
  },[scope,compareScope,loading,switchingCompany]);
  return <CartSession key={scope ?? "inactive"} companyId={companyId} scope={scope}>{children}</CartSession>;
}

function CartSession({ companyId, scope, children }: { companyId: string | null; scope?: string; children: ReactNode }) {
  const navigate = useNavigate();
  const location=useLocation();
  const [state,setState] = useState<CartSessionState>(() => {
    try { return scope ? readCartSession(sessionStorage,scope) : EMPTY_CART; } catch { return EMPTY_CART; }
  });
  const current=useRef(state);
  const update=(fn:(old:CartSessionState)=>CartSessionState, requirePersistence=false)=>{
    const next=fn(current.current);
    let persisted=false;
    try { persisted=Boolean(scope && writeCartSession(sessionStorage,scope,next)); } catch { /* disabled browser storage */ }
    if (requirePersistence && !persisted) return false;
    current.current=next;setState(next);return persisted;
  };
  const {entries,blockedSupplierIds}=state;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const remove = (id: string) => update(old=>({...old,entries:old.entries.filter(row=>row.id!==id)}));
  const workspace=companyId?<Suspense fallback={<DataState variant="loading" title="Cargando carrito"/>}>
    <CartWorkspace companyId={companyId} entries={entries} onBusy={setBusy} blockedSupplierIds={blockedSupplierIds}
      onStartWrite={id=>update(old=>({...old,blockedSupplierIds:[...new Set([...old.blockedSupplierIds,id])]}),true)}
      onViewOrder={orderId=>{setOpen(false);navigate(orderId?`/purchase-orders?order=${encodeURIComponent(orderId)}`:"/purchase-orders");}}
      onUpdate={(id,quantity)=>{if(validQuantity(quantity))update(old=>({...old,entries:old.entries.map(row=>row.id===id?{...row,quantity}:row)}));}}
      onRemove={remove} onCreated={supplierId=>update(old=>({...old,entries:old.entries.filter(row=>row.supplierId!==supplierId),blockedSupplierIds:old.blockedSupplierIds.filter(id=>id!==supplierId)}))}/>
  </Suspense>:null;
  const routeCart=location.pathname==="/suppliers" && new URLSearchParams(location.search).get("view")==="cart";
  return <SupplierCartContext.Provider value={companyId ? {
    companyId, entries,
    add: (offer, quantity) => { if (!busy) update(old=>({...old,entries:putCartEntry(old.entries,offer,quantity)})); },
    remove: id => { if (!busy) remove(id); },
    clear: () => { if (!busy) update(old=>({...old,entries:[]})); },
    open: () => {if(busy||getNavigationRisk()==="busy")return;if(location.pathname==="/suppliers"&&getNavigationRisk()!=="dirty"){setOpen(false);navigate("/suppliers?view=cart");}else setOpen(true);},
    workspace, busy,
  } : null}>
    {children}
    {companyId && open && !routeCart ? <EntityDialog open={open} onOpenChange={value=>{if(!busy)setOpen(value);}} busy={busy} title="Carrito de compras" mobileFullScreen contentClassName="max-w-6xl">{workspace}</EntityDialog>:null}
  </SupplierCartContext.Provider>;
}

export function SupplierCartTrigger() {
  const cart = useSupplierCart();
  if (!cart) return null;
  return <Button type="button" variant="outline" size="icon" className="relative h-11 w-11 shrink-0 rounded-md lg:h-9 lg:w-9" aria-label={`Carrito de compras (${cart.entries.length})`} title="Carrito de compras y dólar BNA" onClick={cart.open}>
    <ShoppingCart className="h-4 w-4" aria-hidden="true" />
    {cart.entries.length ? <span className="absolute -right-1 -top-1 rounded-md bg-primary px-1 text-xs font-semibold text-primary-foreground tabular-nums">{cart.entries.length}</span> : null}
  </Button>;
}
