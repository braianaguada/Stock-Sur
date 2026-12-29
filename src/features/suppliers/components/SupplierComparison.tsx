
import { useDeferredValue, useMemo, useState } from "react";
import { AlertTriangle, Check, ChevronDown, ChevronUp, ShoppingCart, X } from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { getEffectiveIdentityKey } from "@/contexts/auth-query-lifecycle";
import { CountBadge, StatusBadge } from "@/components/common/VisualSystem";
import { ClearableSearchInput } from "@/components/common/ClearableSearchInput";
import { DataState } from "@/components/common/DataState";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { isOneOf, isShortCatalogSearch } from "@/hooks/useScopedTablePreference";
import { SupplierOfferPrice } from "@/features/suppliers/components/SupplierOfferPrice";
import { COMPARISON_UNIT_LABELS, estimateComparablePurchase, groupComparisonSelectionBySupplier, normalizeComparisonSearch, suggestedEquivalence, validEquivalence, type EquivalenceMap, type OfferEquivalence, type ComparisonUnit, type RankedComparisonOffer, type SupplierComparisonGroup, type SupplierComparisonOffer } from "@/features/suppliers/comparison/domain";
import { comparisonSessionScope,useComparisonSessionState } from "../comparison/comparison-session";
import { useSupplierBnaRate } from "@/features/suppliers/hooks/useSupplierBnaRate";
import { useSupplierComparison } from "@/features/suppliers/comparison/useSupplierComparison";

type ExchangeReference = { rate: string; source: "manual" | "BNA"; date: string };
const isExchangeReference = (value: unknown): value is ExchangeReference => {
  if (!value || typeof value !== "object") return false;
  const ref = value as ExchangeReference;
  return typeof ref.rate === "string" && ref.rate.length <= 24 && ["manual", "BNA"].includes(ref.source) && typeof ref.date === "string" && ref.date.length <= 40;
};
const parseRate = (value: string) => {
  const rate = Number(value.replace(",", "."));
  return Number.isFinite(rate) && rate > 0 && rate <= 1e9 ? rate : null;
};
const EMPTY_REF: ExchangeReference = { rate: "", source: "manual", date: "" };
const isIds = (value: unknown): value is string[] => Array.isArray(value) && value.length <= 100 && value.every(id=>typeof id === "string" && id.length <= 80);
const isEquivalences = (value: unknown): value is EquivalenceMap =>
  !!value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length<=500 && Object.entries(value).every(([id,e])=>id.length<=80 && validEquivalence(e));

export function SupplierComparison({
  companyId,
  onSelectOffer,
  onRemoveOffer,
  onClearSelection,
  selectedOffers = [],
  canAdd = true,
  onOpenCart,
}: {
  companyId: string | null;
  onSelectOffer: (offer: SupplierComparisonOffer, quantity?: number) => void;
  onRemoveOffer: (offerId: string) => void;
  onClearSelection: () => void;
  selectedOffers?: SupplierComparisonOffer[];
  canAdd?: boolean;
  onOpenCart?: () => void;
}) {
  const { user, actorUser, impersonationMeta, roles, companyPermissionCodes } = useAuth();
  const canViewStock=roles.includes("admin")||roles.includes("superadmin")||companyPermissionCodes.includes("stock.view");
  const identity = getEffectiveIdentityKey({actorUserId:actorUser?.id ?? null,effectiveUserId:user?.id ?? null,impersonationId:impersonationMeta?.impersonationId ?? null});
  const scope = user&&companyId ? comparisonSessionScope(identity,companyId) : null;
  // Dedicated comparison session stores only selected public-to-tenant list references,
  // explicit unit factors and search preferences. No supplier costs or customer data.
  const [versionIds,setVersionIds] = useComparisonSessionState<string[]>(scope,"comparison-versions",[],isIds);
  const [search,setSearch] = useComparisonSessionState<string>(scope,"catalog-search","",isShortCatalogSearch);
  const [equivalences,setEquivalences] = useComparisonSessionState<EquivalenceMap>(scope,"comparison-equivalence",{},isEquivalences);
  const [reference,setReference] = useComparisonSessionState<ExchangeReference>(scope,"comparison-fx",EMPTY_REF,isExchangeReference);
  const [currency,setCurrency] = useComparisonSessionState<"original"|"ARS"|"USD">(scope,"currency","ARS",isOneOf(["original","ARS","USD"] as const));
  const exchange = useSupplierBnaRate(companyId);
  const usdToArs = parseRate(reference.rate);
  const deferredSearch = useDeferredValue(search);
  const searchReady = normalizeComparisonSearch(deferredSearch).length >= 2;
  const { versionsQuery, offersQuery, groups } = useSupplierComparison(companyId, versionIds, deferredSearch, usdToArs,equivalences);
  const [groupLimit, setGroupLimit] = useState(20);
  const [listSearch, setListSearch] = useState("");
  const [versionsOpen, setVersionsOpen] = useState(() => versionIds.length===0);
  const [showComparableOnly,setShowComparableOnly] = useState(false);
  const [showConfiguration,setShowConfiguration]=useState(false);
  const selectedIds = useMemo(() => new Set(selectedOffers.map(offer=>offer.id)), [selectedOffers]);
  const visibleVersions = (versionsQuery.data ?? []).filter(version=>normalizeComparisonSearch(`${version.supplierName} ${version.listName}`).includes(normalizeComparisonSearch(listSearch)));
  const availableVersions = (versionsQuery.data ?? []).filter(v=>versionIds.includes(v.id));
  const toggleVersion = (id:string, checked:boolean) => {
    setVersionIds(current=>checked ? [...new Set([...current,id])].slice(0,100) : current.filter(value=>value!==id));
    setGroupLimit(20);
  };
  const showGroups = showComparableOnly
    ? groups.map(group=>({...group,offers:group.offers.filter(offer=>offer.rank!==null||offer.referenceRank!==null)})).filter(group=>group.offers.length>0)
    : groups;
  const saveEquivalence = (offerId:string, value:OfferEquivalence|null) => {
    setEquivalences(current=>{
      const next={...current};
      if (value && validEquivalence(value)) {
        if (Object.keys(next).length>=500 && !next[offerId]) delete next[Object.keys(next)[0]];
        next[offerId]=value;
      } else delete next[offerId];
      return next;
    });
  };
  return <section className="space-y-4" aria-label="Comparador de ofertas">
    <div className="rounded-lg border bg-card p-3"><ClearableSearchInput value={search} onValueChange={value=>{setSearch(value.slice(0,300));setGroupLimit(20);}} placeholder="Buscar producto, código o descripción…" aria-label="Buscar producto en las listas"/></div>
    <div className="space-y-3 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><h2 className="font-semibold">Listas incluidas</h2><p className="text-sm text-muted-foreground">Seleccioná versiones concretas. Compará solo productos y condiciones equivalentes.</p></div>
        <Button variant="outline" onClick={()=>setVersionsOpen(old=>!old)} aria-expanded={versionsOpen}>{versionsOpen?"Ocultar listas":"Elegir listas"} {versionsOpen?<ChevronUp className="ml-1 size-4"/>:<ChevronDown className="ml-1 size-4"/>}</Button>
      </div>
      {versionsQuery.isLoading ? <DataState variant="loading" title="Cargando listas"/> : versionsQuery.isError ? <DataState variant="error" title="No se pudieron cargar las listas" actionLabel="Reintentar" onAction={()=>void versionsQuery.refetch()}/> : <>
        <div className="flex flex-wrap gap-1.5">{availableVersions.map(version=><button key={version.id} type="button" onClick={()=>toggleVersion(version.id,false)} className="inline-flex min-h-8 max-w-full items-center gap-1 break-words rounded-md border bg-muted/30 px-2 text-xs" aria-label={`Quitar lista ${version.supplierName} ${version.listName}`}>{version.supplierName} · {version.listName}<X className="size-3 shrink-0"/></button>)}{availableVersions.length===0&&<span className="text-sm text-muted-foreground">Todavía no elegiste ninguna lista.</span>}</div>
        {versionIds.length>availableVersions.length && <p className="text-xs text-muted-foreground">Algunas versiones guardadas ya no están disponibles en esta empresa.</p>}
        {versionsOpen && <div className="space-y-3 border-t pt-3">
          <ClearableSearchInput value={listSearch} onValueChange={setListSearch} placeholder="Buscar proveedor o lista…" aria-label="Buscar listas"/>
          <div className="grid max-h-72 gap-2 overflow-auto sm:grid-cols-2 xl:grid-cols-3">
            {visibleVersions.map(version=><label key={version.id} className="flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm has-[[data-state=checked]]:border-primary/50 has-[[data-state=checked]]:bg-primary/5">
              <Checkbox checked={versionIds.includes(version.id)} onCheckedChange={checked=>toggleVersion(version.id,checked===true)} aria-label={`${version.supplierName} ${version.listName}`}/>
              <span className="min-w-0 break-words"><strong className="block">{version.supplierName}</strong>{version.listName}<span className="block text-xs text-muted-foreground">{new Date(version.importedAt).toLocaleDateString("es-AR")}</span></span>
            </label>)}
          </div>
          {visibleVersions.length===0 && <p className="text-sm text-muted-foreground">No hay listas disponibles para esa búsqueda.</p>}
        </div>}
      </>}
      {availableVersions.length>0&&<div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3"><div className="text-xs text-muted-foreground">{usdToArs!==null?String(usdToArs)+" ARS por USD · "+(reference.source==="BNA"?"BNA vendedor":"Manual")+" · "+reference.date:"Sin tipo de cambio de referencia"} · {currency==="ARS"?"Pesos netos":currency==="USD"?"Dólares netos":"Moneda original"}</div><Button size="sm" variant="outline" onClick={()=>setShowConfiguration(value=>!value)} aria-expanded={showConfiguration}>Moneda y filtros {showConfiguration?<ChevronUp className="ml-1 size-4"/>:<ChevronDown className="ml-1 size-4"/>}</Button></div>}
      {availableVersions.length>0 && showConfiguration && <div className="grid gap-3 border-t pt-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
        <div className="space-y-1.5"><Label htmlFor="supplier-comparison-fx">Referencia USD → ARS</Label><div className="flex gap-2"><Input id="supplier-comparison-fx" inputMode="decimal" value={reference.rate} onChange={event=>setReference({rate:event.target.value.slice(0,24),source:"manual",date:new Date().toISOString().slice(0,10)})} placeholder="Ej. 1450"/><Button variant="outline" size="sm" disabled={exchange.isFetching} onClick={async()=>{const result=await exchange.refetch();if(!result.error&&result.data)setReference({rate:String(result.data.rate),source:"BNA",date:result.data.rateDate});}}>{exchange.isFetching?"Consultando…":"Consultar BNA"}</Button></div>
        {usdToArs!==null && <p className="text-xs text-muted-foreground">{reference.source==="BNA"?"BNA vendedor":"Referencia manual"} · {reference.date}</p>}
        {exchange.isError && <p role="alert" className="text-xs text-destructive">No disponible. Podés informar una referencia manual.</p>}</div>
        <div className="space-y-1.5"><Label>Visualización de la equivalencia</Label><Select value={currency} onValueChange={(value:"original"|"ARS"|"USD")=>setCurrency(value)}><SelectTrigger aria-label="Moneda de comparación"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="ARS">Pesos netos</SelectItem><SelectItem value="USD">Dólares netos</SelectItem><SelectItem value="original">Moneda original neta</SelectItem></SelectContent></Select>
        <p className="text-xs text-muted-foreground">La referencia no cambia el precio original de compra.</p></div>
        <div className="flex items-center gap-2 self-center"><Checkbox id="compare-only-valid" checked={showComparableOnly} onCheckedChange={value=>{setShowComparableOnly(value===true);setGroupLimit(20);}}/><Label htmlFor="compare-only-valid">Solo ofertas comparables</Label></div>
      </div>}
    </div>

    <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
      <div className="min-w-0 space-y-3">
        {availableVersions.length===0 || !searchReady ? <DataState variant="empty" title="Elegí listas y buscá un producto" description="Usá al menos dos caracteres. Las equivalencias se revisan por oferta."/>: null}
        {offersQuery.isLoading && searchReady && <DataState variant="loading" title="Buscando ofertas"/>}
        {offersQuery.isError ? <DataState variant="error" title="No pudimos cargar las ofertas" actionLabel="Reintentar" onAction={()=>void offersQuery.refetch()}/> : offersQuery.isSuccess && searchReady && showGroups.length===0 ? <DataState variant="empty" title="No encontramos coincidencias" description={showComparableOnly?"Quitá el filtro para revisar equivalencias pendientes.":"Probá otro texto o elegí otras listas."}/> : null}
        {!offersQuery.isError && showGroups.slice(0,groupLimit).map(group=><ComparisonGroup key={group.id} group={group} canViewStock={canViewStock} currency={currency} fx={usdToArs} selectedIds={selectedIds} canAdd={canAdd} onSelectOffer={onSelectOffer} saveEquivalence={saveEquivalence}/>)}
        {showGroups.length>groupLimit&&<Button variant="outline" onClick={()=>setGroupLimit(count=>count+20)}>Ver más grupos ({showGroups.length-groupLimit} restantes)</Button>}
      </div>
      <aside className="min-w-0 space-y-3">
        <ComparisonTray offers={selectedOffers} onRemove={onRemoveOffer} onClear={onClearSelection} onOpenCart={onOpenCart}/>
        <div className="rounded-lg border bg-muted/20 p-4 text-sm"><h3 className="font-semibold">Comparación segura</h3><ul className="mt-2 list-disc space-y-2 pl-4 text-xs text-muted-foreground"><li>Confirmá el mismo producto y cuánto cubre el precio de cada proveedor. Una caja o rollo no equivale automáticamente a una unidad o metro.</li><li>La tasa de IVA viene de la configuración actual del proveedor. Sin base o tasa válida no hay ranking.</li><li>La referencia cambiaria no incluye flete ni descuentos no confirmados.</li><li>La cantidad del carrito sigue siendo la presentación original del proveedor; no se transforma en unidades base.</li></ul></div>
      </aside>
    </div>
  </section>;
}

function ComparisonTray({ offers,onRemove,onClear,onOpenCart }: {offers:SupplierComparisonOffer[];onRemove:(id:string)=>void;onClear:()=>void;onOpenCart?:()=>void}) {
  const groups=useMemo(()=>groupComparisonSelectionBySupplier(offers),[offers]);
  return <section className="rounded-lg border bg-card p-4"><h3 className="flex items-center gap-2 font-semibold"><ShoppingCart className="size-4"/>Carrito de compras</h3><p className="mt-1 text-sm text-muted-foreground">{offers.length} ofertas seleccionadas</p>
    {groups.map(group=><article key={group.supplierId} className="mt-3 border-t pt-3"><h4 className="text-sm font-medium">{group.supplierName}</h4>{group.offers.map(offer=><div key={offer.id} className="flex items-start gap-2 py-1.5 text-xs"><span className="min-w-0 flex-1 break-words">{offer.description}<span className="block text-muted-foreground">{offer.currency} {offer.cost.toLocaleString("es-AR")}</span></span><Button type="button" variant="ghost" size="icon" className="size-7 shrink-0" onClick={()=>onRemove(offer.id)} aria-label={`Quitar ${offer.description}`}><X className="size-4"/></Button></div>)}</article>)}
    {onOpenCart && <Button className="mt-3 w-full" onClick={onOpenCart}>Abrir carrito</Button>}
    {offers.length>0&&<Button className="mt-1 w-full" variant="ghost" onClick={onClear}>Vaciar carrito</Button>}
  </section>;
}

function taxLabel(treatment:SupplierComparisonOffer["taxTreatment"]) {
  return treatment==="INCLUDED"?"IVA incluido":treatment==="EXCLUDED"?"Más IVA":"IVA no informado";
}
function ComparisonGroup({group,canViewStock,currency,fx,selectedIds,canAdd,onSelectOffer,saveEquivalence}: {
  group:SupplierComparisonGroup;canViewStock:boolean; currency:"original"|"ARS"|"USD"; fx:number|null; selectedIds:Set<string>;canAdd:boolean;
  onSelectOffer:(offer:SupplierComparisonOffer,quantity?:number)=>void;saveEquivalence:(id:string,value:OfferEquivalence|null)=>void;
}) {
  const [expanded,setExpanded] = useState(false);
  const orderedOffers=currency==="original"?[...group.offers].sort((a,b)=>a.currency.localeCompare(b.currency)||(a.rank??Infinity)-(b.rank??Infinity)):group.offers;
  const visibleOffers=expanded?orderedOffers:orderedOffers.slice(0,6);
  const comparable=group.offers.filter(row=>row.rank!==null || row.referenceRank!==null).length;
  return <article className="overflow-hidden rounded-lg border bg-card">
    <header className="border-b bg-muted/20 px-4 py-3"><div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><h3 className="break-words font-semibold">{group.title}</h3><p className="mt-1 text-xs text-muted-foreground">{group.matchKind==="MATCHED_ITEM"?"Vínculo con el ítem interno":"Coincidencia de texto: verificar identidad física"}</p>{canViewStock&&group.offers[0].matchedItemId&&<Link className="mt-1 inline-block text-xs font-medium text-primary underline" to={`/stock?itemId=${encodeURIComponent(group.offers[0].matchedItemId)}`}>Ver costos reales de Stock</Link>}</div><CountBadge>{group.offers.length} ofertas</CountBadge></div>
      <div className="mt-2 flex flex-wrap gap-2"><StatusBadge tone={comparable?"success":"warning"}>{comparable?comparable+" comparables":"Revisión pendiente"}</StatusBadge>{!group.taxComparable&&<span className="text-xs text-muted-foreground">Alguna oferta no tiene información fiscal suficiente.</span>}</div>
    </header>
    <div data-table-id="supplier-comparison-offers" data-table-pattern="ledger" data-table-layout="comparison" role="list" className="divide-y" aria-label={`Ofertas para ${group.title}`}>
      <div className="hidden bg-muted/20 px-4 py-2 text-xs font-medium text-muted-foreground lg:grid lg:grid-cols-[minmax(0,1fr)_110px_130px_145px] lg:gap-3"><span>Proveedor / lista</span><span>Precio original</span><span>Equivalencia neta</span><span>Acción</span></div>
      {visibleOffers.map(offer=><ComparisonOfferRow key={offer.id} offer={offer} fx={fx} displayCurrency={currency} selected={selectedIds.has(offer.id)} canAdd={canAdd} onSelect={quantity=>onSelectOffer(offer,quantity)} onConfirm={value=>saveEquivalence(offer.id,value)}/>)}
    </div>
    <GroupPurchaseEstimate group={group} currency={currency} fx={fx}/>
    {group.offers.length>6&&<Button variant="ghost" className="w-full rounded-none" onClick={()=>setExpanded(value=>!value)}>{expanded?"Ver menos":`Ver ${group.offers.length-6} ofertas más`}</Button>}
  </article>;
}

function ComparisonOfferRow({offer,fx,displayCurrency,selected,canAdd,onSelect,onConfirm}:{
  offer:RankedComparisonOffer;fx:number|null;displayCurrency:"original"|"ARS"|"USD";selected:boolean;canAdd:boolean;onSelect:(quantity:number)=>void;onConfirm:(value:OfferEquivalence|null)=>void;
}) {
  const hint=offer.equivalence ?? suggestedEquivalence(offer);
  const [unit,setUnit]=useState<ComparisonUnit>(hint?.unit??"UNIT");
  const [factor,setFactor]=useState(String(hint?.quantityPerPrice??""));
  const [editing,setEditing]=useState(false);
  const [quantity,setQuantity]=useState("1");
  const review={UNIT:"Confirmar equivalencia",VAT:"Falta tasa de IVA",TAX:"Falta base fiscal",PRICE:"Precio inválido"} as const;
  let displayValue=offer.netPerUnit;
  let monetary=offer.currency;
  if (displayCurrency==="ARS" && offer.currency==="USD") {displayValue=offer.arsReference;monetary="ARS";}
  if (displayCurrency==="USD" && offer.currency==="ARS") {displayValue=fx&&offer.netPerUnit!==null?offer.netPerUnit/fx:null;monetary="USD";}
  const rank=displayCurrency==="original"||!fx?offer.rank:offer.referenceRank;
  const rankDifference=displayCurrency==="original"||!fx?offer.differencePercent:offer.referenceDifferencePercent;
  const parsedFactor=Number(factor.replace(",","."));
  const validFactor=validEquivalence({unit,quantityPerPrice:parsedFactor});
  const validQuantity=Number.isSafeInteger(Number(quantity))&&Number(quantity)>0&&Number(quantity)<=2147483647;
  return <div className="space-y-3 px-4 py-3" role="listitem">
    <div className="grid min-w-0 gap-2 lg:grid-cols-[minmax(0,1fr)_110px_130px_145px] lg:items-start lg:gap-3">
      <div className="min-w-0"><strong className="block break-words text-sm">{offer.supplierName}</strong><span className="block break-words text-xs text-muted-foreground">{offer.listName}{offer.supplierCode?` · Cód. ${offer.supplierCode}`:""}</span><span className="mt-1 block break-words text-xs">{offer.description}</span>{offer.presentation&&<span className="block text-xs text-muted-foreground">{offer.presentation}</span>}</div>
      <div className="text-xs"><span className="block text-muted-foreground lg:hidden">Precio original</span><SupplierOfferPrice value={offer.cost} currency={offer.currency} precision={6}/><span className="block text-xs text-muted-foreground">{taxLabel(offer.taxTreatment)}{offer.vatRate==null?"":` · ${offer.vatRate}% config.`}</span></div>
      <div className="space-y-1 text-xs">{offer.reviewReason?<StatusBadge tone="warning">{review[offer.reviewReason]}</StatusBadge>:<>{displayValue!==null && Number.isFinite(displayValue) ? <div><SupplierOfferPrice value={displayValue} currency={monetary} precision={4}/><span className="block text-muted-foreground">por {COMPARISON_UNIT_LABELS[offer.equivalence!.unit]} · neto</span></div>:<span className="text-muted-foreground">Sin referencia de cambio</span>}{rank===1?<StatusBadge tone="success">Menor neto {fx&&displayCurrency!=="original"?"":offer.currency+" "}por {COMPARISON_UNIT_LABELS[offer.equivalence!.unit]}</StatusBadge>:rankDifference!==null?<span className="block tabular-nums text-muted-foreground">+{rankDifference.toLocaleString("es-AR",{maximumFractionDigits:2})}% vs. menor</span>:<span className="block text-muted-foreground">Sin otra oferta equivalente</span>}</>}</div>
      <div className="grid min-w-0 gap-1.5">
        {canAdd&&<><Input aria-label={`Cantidad presentación de ${offer.supplierName} ${offer.description}`} inputMode="numeric" value={quantity} onChange={e=>setQuantity(e.target.value)} disabled={selected}/><Button variant={selected?"secondary":"outline"} disabled={selected||!validQuantity} onClick={()=>onSelect(Number(quantity))}>{selected?<><Check className="mr-1 size-4"/>En carrito</>:"Agregar"}</Button></>}
        <Button size="sm" variant="ghost" onClick={()=>setEditing(value=>!value)} aria-expanded={editing}>{offer.equivalence?"Editar unidad":"Revisar unidad"}</Button>
      </div>
    </div>
    {editing&&<div className="space-y-3 rounded-lg border bg-muted/10 p-3"><p className="text-xs text-muted-foreground">Confirmá que es el mismo producto y cuántas unidades base abarca el precio original. Los datos importados son solo una sugerencia; la presentación de pedido no cambia.</p>
      <div className="grid gap-2 sm:grid-cols-2"><div><Label>Unidad base común</Label><Select value={unit} onValueChange={(value:ComparisonUnit)=>setUnit(value)}><SelectTrigger aria-label={`Unidad de ${offer.supplierName}`}><SelectValue/></SelectTrigger><SelectContent>{Object.entries(COMPARISON_UNIT_LABELS).map(([value,label])=><SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></div><div><Label htmlFor={`factor-${offer.id}`}>Cantidad cubierta por ese precio</Label><Input id={`factor-${offer.id}`} value={factor} inputMode="decimal" onChange={event=>setFactor(event.target.value)} placeholder="Ej. 50 metros por rollo"/></div></div>
      <div className="flex flex-wrap gap-2"><Button size="sm" disabled={!validFactor} onClick={()=>{onConfirm({unit,quantityPerPrice:parsedFactor});setEditing(false);}}>Confirmar producto y equivalencia</Button>{offer.equivalence&&<Button size="sm" variant="outline" onClick={()=>{onConfirm(null);setEditing(false);}}>Quitar confirmación</Button>}<Button size="sm" variant="ghost" onClick={()=>setEditing(false)}>Cancelar</Button></div>
    </div>}
    {offer.reviewReason==="TAX"||offer.reviewReason==="VAT"?<p className="flex items-center gap-1 text-xs text-muted-foreground"><AlertTriangle className="size-3"/>Revisá la lista o configuración fiscal del proveedor antes de comparar.</p>:null}
  </div>;
}

function GroupPurchaseEstimate({group,currency,fx}:{group:SupplierComparisonGroup;currency:"original"|"ARS"|"USD";fx:number|null}) {
  const eligible=group.offers.filter(row=>row.netPerUnit!==null&&row.equivalence!==null);
  const units=[...new Set(eligible.map(row=>row.equivalence!.unit))];
  const [unit,setUnit]=useState<ComparisonUnit|null>(null);
  const [quantity,setQuantity]=useState("");
  const [originalCurrency,setOriginalCurrency]=useState<"ARS"|"USD">("ARS");
  const selectedUnit=unit&&units.includes(unit)?unit:units[0];
  if(!selectedUnit||eligible.length<2)return null;
  const target=Number(quantity.replace(",","."));
  const compareCurrency=currency==="original"?originalCurrency:currency;
  const estimate=estimateComparablePurchase(group.offers,selectedUnit,target,compareCurrency,currency==="original"?null:fx);
  const best=estimate[0],alternative=estimate[1];
  return <details className="border-t bg-muted/10 px-4 py-3"><summary className="cursor-pointer text-sm font-medium">Estimar gasto por cantidad necesaria</summary><div className="mt-3 space-y-3">
    <p className="text-xs text-muted-foreground">El sistema redondea hacia arriba las presentaciones de cada proveedor. No incluye IVA, flete ni descuentos no confirmados.</p>
    <div className="grid gap-2 sm:grid-cols-2"><div><Label>Unidad base</Label><Select value={selectedUnit} onValueChange={(value:ComparisonUnit)=>setUnit(value)}><SelectTrigger aria-label="Unidad de estimación"><SelectValue/></SelectTrigger><SelectContent>{units.map(value=><SelectItem key={value} value={value}>{COMPARISON_UNIT_LABELS[value]}</SelectItem>)}</SelectContent></Select></div><div><Label htmlFor={`estimate-${group.id}`}>Cantidad necesaria</Label><Input id={`estimate-${group.id}`} inputMode="decimal" placeholder="Ej. 400" value={quantity} onChange={event=>setQuantity(event.target.value)}/></div></div>
    {currency==="original"&&<Select value={originalCurrency} onValueChange={(value:"ARS"|"USD")=>setOriginalCurrency(value)}><SelectTrigger aria-label="Moneda de la estimación"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="ARS">ARS</SelectItem><SelectItem value="USD">USD</SelectItem></SelectContent></Select>}
    {best&&alternative?<div className="space-y-2"><div className="rounded-md border bg-card p-3"><div className="flex items-start justify-between gap-2"><div><strong className="block text-sm">{best.supplierName}</strong><small className="text-muted-foreground">{best.presentations} presentaciones · {best.covered.toLocaleString("es-AR",{maximumFractionDigits:3})} {COMPARISON_UNIT_LABELS[selectedUnit]}</small></div><SupplierOfferPrice value={best.outlay} currency={compareCurrency}/></div></div>
      <div className="rounded-md border bg-card p-3"><div className="flex items-start justify-between gap-2"><div><strong className="block text-sm">{alternative.supplierName}</strong><small className="text-muted-foreground">{alternative.presentations} presentaciones · {alternative.covered.toLocaleString("es-AR",{maximumFractionDigits:3})} {COMPARISON_UNIT_LABELS[selectedUnit]}</small></div><SupplierOfferPrice value={alternative.outlay} currency={compareCurrency}/></div></div>
      <p className="text-sm">Diferencia neta estimada: <SupplierOfferPrice value={alternative.outlay-best.outlay} currency={compareCurrency}/></p></div>
    :quantity.trim()?<p className="text-xs text-muted-foreground">No hay dos ofertas equivalentes con una cantidad y moneda válidas para estimar.</p>:null}
  </div></details>;
}
