import { useCompanyBrand } from "@/contexts/company-brand-context";
import { roundPrice } from "@/features/pricing/rounding";
import { calculateGrossMargin } from "@/features/price-lists/margin";
import { useMemo,useState } from "react";
import { useMutation,useQuery,useQueryClient } from "@tanstack/react-query";
import { Card,CardContent,CardHeader,CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ClearableSearchInput } from "@/components/common/ClearableSearchInput";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDeleteDialog } from "@/components/common/ConfirmDeleteDialog";
import { StatusBadge } from "@/components/common/VisualSystem";
import { getErrorMessage } from "@/lib/errors";
import { useNavigationRisk } from "@/hooks/use-navigation-risk";
import { clearImportAttempt,getImportReceipt,prepareImportAttempt,readImportAttempt,reviewedImportRpc,type CostRow } from "../reviewedImportApi";
type Result={applied:number;version_id:string;operation_id:string};
const money=(n:number)=>n.toLocaleString("es-AR",{style:"currency",currency:"ARS"});
export function ApplyImportedCosts({companyId,actorId,versionId}:{companyId:string;actorId:string;versionId:string}){
 const scope=useMemo(()=>({companyId,actorId,kind:"APPLY_COSTS" as const,partition:versionId}),[companyId,actorId,versionId]);
 const qc=useQueryClient();
 const {settings}=useCompanyBrand();
 const rounding={enabled:settings.price_rounding_enabled,increment:settings.price_rounding_increment};
 const [search,setSearch]=useState(""),[page,setPage]=useState(1);
 const [active,setActive]=useState(false),[selected,setSelected]=useState<Set<string>>(new Set()),[confirm,setConfirm]=useState(false);
 const [pending,setPending]=useState(()=>Boolean(readImportAttempt(scope))),[result,setResult]=useState<Result|null>(null),[absent,setAbsent]=useState(false);
 const costs=useQuery({queryKey:["review-import-costs",companyId,versionId],enabled:active,queryFn:()=>reviewedImportRpc<CostRow[]>("review_import_costs",{p_company_id:companyId,p_version_id:versionId})});
 const rows=costs.data??[],chosen=rows.filter(r=>selected.has(r.line_id)&&r.current_cost!==r.new_cost);
 const visible=rows.filter(r=>r.name.toLowerCase().includes(search.toLowerCase())),pages=Math.max(1,Math.ceil(visible.length/30)),currentPage=Math.min(page,pages);
 const consult=useMutation({mutationFn:()=>getImportReceipt<Result>(scope),onSuccess:r=>{setResult(r);setAbsent(!r);if(r)setConfirm(false);}});
 const apply=useMutation({
  mutationFn:async()=>{const selection=chosen.map(r=>({line_id:r.line_id,expected_cost:r.current_cost,expected_updated_at:r.updated_at,expected_new_cost:r.new_cost,protected_prices:r.protected_prices,affected_lists:r.affected_lists,prices:r.prices}));const payload={version_id:versionId,selection};
    const id=await prepareImportAttempt(scope,payload);setPending(true);return reviewedImportRpc<Result>("apply_reviewed_import_costs",{p_company_id:companyId,p_operation_id:id,p_version_id:versionId,p_selection:selection});},
  onSuccess:r=>{setResult(r);setConfirm(false);setSelected(new Set());void qc.invalidateQueries();},
 });
 useNavigationRisk({dirty:chosen.length>0||pending&&!result,busy:apply.isPending,protectReload:true});
 return <Card className="min-w-0"><CardHeader><CardTitle>Aplicar costos base (opcional)</CardTitle><p className="text-sm text-muted-foreground">Es una operación separada. Solo costo neto ARS por unidad de stock. No cambia existencias; los precios particulares quedan protegidos.</p></CardHeader><CardContent className="space-y-3">
 {result?<p role="status" className="text-success">{result.applied} costos confirmados; las listas se recalcularon según su configuración. Stock intacto.</p>:pending?<div className="space-y-2" role="status"><p>Hay un intento de aplicación pendiente de confirmar. Consultá antes de volver a enviar.</p><Button variant="outline" disabled={consult.isPending} onClick={()=>consult.mutate()}>Consultar intento</Button>{consult.isError&&<p className="text-destructive">{getErrorMessage(consult.error)}</p>}{absent&&<><p>No hay comprobante confirmado. Podés revisar la selección nuevamente; el servidor evita duplicados.</p><Button variant="outline" onClick={()=>{clearImportAttempt(scope);setPending(false);setAbsent(false);setActive(true);void costs.refetch();}}>Volver a revisar</Button></>}</div>:!active?<Button variant="outline" onClick={()=>setActive(true)}>Revisar costos vinculados</Button>:costs.isLoading?<p role="status">Consultando costos y fórmulas…</p>:costs.isError?<div role="alert">No se pudo revisar costos. <Button variant="outline" onClick={()=>void costs.refetch()}>Reintentar</Button></div>:<>
 <p className="text-sm">Seleccioná explícitamente los costos a cambiar. Solo se incluyen ítems activos con vínculo único y costo positivo.</p>
 <ClearableSearchInput aria-label="Buscar costos vinculados" placeholder="Buscar ítem…" value={search} onValueChange={v=>{setSearch(v);setPage(1)}}/>
 {visible.length===0&&<p>No hay costos elegibles con este filtro.</p>}{visible.slice((currentPage-1)*30,currentPage*30).map(r=><div key={r.line_id} className="rounded-lg border p-3 space-y-2">
 <label className="flex items-start gap-3"><Checkbox checked={selected.has(r.line_id)} disabled={r.current_cost===r.new_cost||apply.isPending} onCheckedChange={checked=>setSelected(previous=>{const next=new Set(previous);if(checked===true)next.add(r.line_id);else next.delete(r.line_id);return next;})}/><span className="flex-1 min-w-0"><strong>{r.name}</strong><span className="block text-sm">{money(r.current_cost)} → {money(r.new_cost)} / {r.unit}</span></span><StatusBadge tone={r.protected_prices?"warning":"muted"}>{r.protected_prices} particulares</StatusBadge></label>
 <details className="text-sm"><summary className="cursor-pointer font-medium">Ver precios operativos y fórmula de {r.affected_lists} listas</summary>{r.prices.map(p=><div key={p.list_id} className="flex flex-wrap justify-between gap-2 border-t py-2"><span>{p.list_name}<span className="block text-xs text-muted-foreground">{p.manual?"Particular protegido":`Flete ${p.freight}% · Ganancia ${p.margin}% · IVA ${p.tax}%`}</span></span><span className="tabular-nums">{money(p.manual?p.current:roundPrice(p.current,rounding))} → {money(p.manual?p.projected:roundPrice(p.projected,rounding))}<span className="block text-xs text-muted-foreground">Margen nuevo: {calculateGrossMargin({baseCost:r.new_cost,grossPrice:p.manual?p.projected:roundPrice(p.projected,rounding),freightPct:p.freight,taxPct:p.tax})?.toLocaleString("es-AR",{maximumFractionDigits:1}) ?? "Sin dato"}{r.new_cost>0&&(p.manual?p.projected:roundPrice(p.projected,rounding))>0?"%":""}</span></span></div>)}</details>
 </div>)}
 <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs">{visible.length} costos · Página {currentPage} de {pages}</span><div className="flex gap-1"><Button variant="outline" disabled={currentPage===1} onClick={()=>setPage(currentPage-1)}>Anterior</Button><Button variant="outline" disabled={currentPage===pages} onClick={()=>setPage(currentPage+1)}>Siguiente</Button></div></div>
 {apply.isError&&<p role="alert" className="text-destructive">{getErrorMessage(apply.error)}</p>}
 <Button disabled={!chosen.length||apply.isPending||costs.isFetching} onClick={()=>setConfirm(true)}>Aplicar {chosen.length} costos seleccionados</Button>
 </>}
 <ConfirmDeleteDialog open={confirm} onOpenChange={setConfirm} title="¿Aplicar costos base?" description={`Se actualizarán ${chosen.length} costos, con historial y recálculo de listas. Los particulares y stock no se modificarán.`} confirmLabel="Aplicar costos" tone="neutral" waitForResult isPending={apply.isPending} onConfirm={()=>apply.mutate()}/>
 </CardContent></Card>;
}
