import { useMemo,useRef,useState } from "react";
import { useMutation,useQueryClient } from "@tanstack/react-query";
import { Upload } from "lucide-react";
import { AppLayout } from "@/components/AppLayout";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card,CardContent,CardHeader,CardTitle } from "@/components/ui/card";
import { Select,SelectContent,SelectItem,SelectTrigger,SelectValue } from "@/components/ui/select";
import { ClearableSearchInput } from "@/components/common/ClearableSearchInput";
import { CompanyAccessNotice } from "@/components/common/CompanyAccessNotice";
import { MetricCard,MetricGrid } from "@/components/common/VisualSystem";
import { ConfirmDeleteDialog } from "@/components/common/ConfirmDeleteDialog";
import { FilterToolbar,PageContainer,PageHeader } from "@/components/ui/page";
import { LegacyCatalogTable,type LegacyCatalogTableRow } from "@/features/imports/components/LegacyCatalogTable";
import { clearImportAttempt,getImportReceipt,prepareImportAttempt,readImportAttempt,reviewedImportRpc } from "@/features/imports/reviewedImportApi";
import { normalizeSaleUnit } from "@/lib/stock-quantity";
import { cleanText } from "@/lib/clean";
import { getErrorMessage } from "@/lib/errors";
import { useNavigationRisk } from "@/hooks/use-navigation-risk";

type Row=LegacyCatalogTableRow&{row_index:number;marca:string};
type Review={row_index:number;state:"NEW"|"EXISTING"|"DUPLICATE"|"INVALID"};
type Result={selected:number;created:number;skipped:number;operation_id:string};
export default function LegacyCatalogImportPage(){
 const {currentCompany,user}=useAuth();
 return <AppLayout><LegacyWorkspace key={`${currentCompany?.id}:${user?.id}`}/></AppLayout>;
}
function LegacyWorkspace(){
 const {currentCompany,user,companyRoleCodes,companyPermissionCodes}=useAuth();const {toast}=useToast();const qc=useQueryClient();
 const allowed=Boolean(currentCompany&&user&&(companyRoleCodes.includes("admin")||companyPermissionCodes.includes("stock.edit")&&companyPermissionCodes.includes("stock.view")));
 const scope=useMemo(()=>({companyId:currentCompany?.id??"",actorId:user?.id??"",kind:"LEGACY_CATALOG" as const}),[currentCompany?.id,user?.id]);
 const fileRef=useRef<File|null>(null),fileSequence=useRef(0);
 const [rows,setRows]=useState<Row[]>([]),[review,setReview]=useState<Review[]>([]),[selected,setSelected]=useState<Set<string>>(new Set());
 const [fileName,setFileName]=useState(""),[sheet,setSheet]=useState(""),[sheets,setSheets]=useState<string[]>([]),[hidden,setHidden]=useState(0),[reading,setReading]=useState(false);
 const [search,setSearch]=useState(""),[filter,setFilter]=useState("ALL"),[rubro,setRubro]=useState("ALL"),[limit,setLimit]=useState(50);
 const [error,setError]=useState<string|null>(null),[confirm,setConfirm]=useState(false);
 const [pending,setPending]=useState(()=>Boolean(readImportAttempt(scope))),[result,setResult]=useState<Result|null>(null),[absent,setAbsent]=useState(false);
 const reviewReady=review.length===rows.length&&rows.length>0;
 const classify=new Map(review.map(r=>[r.row_index,r.state]));
 const display=rows.map(r=>({...r,state:classify.get(r.row_index)}));
 const visible=display.filter(r=>(filter==="ALL"||r.state===filter)&&(rubro==="ALL"||r.rubro===rubro)&&`${r.codigo} ${r.articulo} ${r.marca} ${r.row_index}`.toLowerCase().includes(search.trim().toLowerCase()));
 const payload=(subset:Row[])=>subset.map(r=>({row_index:r.row_index,code:r.codigo,name:r.articulo,unit:normalizeSaleUnit(r.medida)||null,category:r.rubro,brand:r.marca}));
 const read=async(file:File,requested?:string)=>{
  if(!allowed)return;const seq=++fileSequence.current;setReading(true);setError(null);fileRef.current=file;setFileName(file.name);setRows([]);setReview([]);setSelected(new Set());
  try{const {parseImportFile}=await import("@/lib/importParser");const parsed=await parseImportFile(file,requested);if(seq!==fileSequence.current)return;setSheets(parsed.visibleSheets);setSheet(parsed.sheet);setHidden(parsed.hiddenRows+parsed.emptyRows);
   const norm=(v:string)=>v.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[\s_]/g,"");
   const columns=new Map(parsed.headers.map(h=>[norm(h),h]));
   if(!["codigo","articulo","rubro"].every(h=>columns.has(h)))throw new Error("Faltan columnas: Código, Artículo y Rubro");
   setRows(parsed.rows.map((r,i)=>{const val=(h:string)=>cleanText(r[columns.get(h)??""]);return {id:String(parsed.rowNumbers[i]),row_index:parsed.rowNumbers[i],codigo:val("codigo"),articulo:val("articulo"),medida:val("medida"),rubro:val("rubro"),marca:val("marca")};}));setLimit(50);
  }catch(err){if(seq===fileSequence.current)setError(getErrorMessage(err));}finally{if(seq===fileSequence.current)setReading(false);}
 };
 const reviewMutation=useMutation({mutationFn:()=>reviewedImportRpc<Review[]>("review_legacy_catalog_import",{p_company_id:scope.companyId,p_rows:payload(rows)}),onSuccess:r=>{setReview(r);setSelected(new Set(r.filter(x=>x.state==="NEW").map(x=>String(x.row_index))));setError(null)},onError:e=>setError(getErrorMessage(e))});
 const consult=useMutation({mutationFn:()=>getImportReceipt<Result>(scope),onSuccess:r=>{setResult(r);setAbsent(!r);if(r)setConfirm(false)},onError:e=>setError(getErrorMessage(e))});
 const save=useMutation({mutationFn:async()=>{const chosen=rows.filter(r=>selected.has(r.id)&&classify.get(r.row_index)==="NEW");if(!chosen.length)throw new Error("Seleccioná altas nuevas");const pRows=payload(chosen),expected=review.filter(r=>chosen.some(c=>c.row_index===r.row_index));const id=await prepareImportAttempt(scope,pRows);setPending(true);return reviewedImportRpc<Result>("create_legacy_catalog_import",{p_company_id:scope.companyId,p_operation_id:id,p_rows:pRows,p_expected_review:expected})},onSuccess:r=>{setResult(r);setConfirm(false);toast({title:`${r.created} ítems creados`,description:"Sin costo ni movimientos de stock."});void qc.invalidateQueries();},onError:e=>setError(getErrorMessage(e))});
 const reset=()=>{clearImportAttempt(scope);setPending(false);setAbsent(false);setResult(null);setRows([]);setReview([]);setSelected(new Set());setFileName("");setError(null);};
 useNavigationRisk({dirty:!result&&(rows.length>0||pending),busy:save.isPending||reviewMutation.isPending,protectReload:true});
 const updateUnit=(id:string,unit:string)=>{setRows(r=>r.map(row=>row.id===id?{...row,medida:unit}:row));setReview([]);setSelected(new Set());};
 return <PageContainer archetype="workspace" className="page-shell"><PageHeader eyebrow="Inventario · importaciones" title="Alta de catálogo" description="Creá ítems nuevos y sus alias, sin tocar existencias ni precios."/>
 {!allowed&&<CompanyAccessNotice description="Seleccioná una empresa y solicitá permiso de edición de stock."/>}
 {allowed&&<>
 {pending&&!result&&!absent&&<Card><CardContent className="p-4 space-y-2"><p>Hay un intento pendiente. Consultá si las altas se confirmaron.</p><Button variant="outline" onClick={()=>consult.mutate()} disabled={consult.isPending}>Consultar intento</Button></CardContent></Card>}
 {pending&&!result&&absent&&<Card><CardContent className="p-4 space-y-2"><p>No hay comprobante confirmado. Repetir una carga idéntica no duplicará altas.</p><Button variant="outline" onClick={reset}>Preparar carga nuevamente</Button></CardContent></Card>}
 {result?<Card><CardContent className="p-5 space-y-2"><CardTitle>Altas confirmadas</CardTitle><p>{result.created} creadas · {result.skipped} omitidas · {result.selected} seleccionadas. No se registró stock.</p><Button variant="outline" onClick={reset}>Nueva carga</Button></CardContent></Card>:!pending&&<>
 <Card><CardHeader><CardTitle>Archivo fuente</CardTitle></CardHeader><CardContent className="space-y-3"><div className="rounded-lg border-2 border-dashed p-4 text-center" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();const file=e.dataTransfer.files[0];if(file&&!reading)void read(file)}}><Upload className="mx-auto mb-2 size-7 text-muted-foreground"/><p className="text-sm">Código, Artículo y Rubro. Medida y Marca opcionales; confirmá unidades faltantes.</p><Input aria-label="Archivo para alta de catálogo" type="file" accept=".csv,.tsv,.txt,.xlsx,.xls" className="mt-3 max-w-xs mx-auto" disabled={reading} onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)void read(file)}}/></div>{fileName&&<p>{fileName} · {hidden} filas ocultas/vacías omitidas</p>}{sheets.length>0&&<Select value={sheet} onValueChange={s=>{if(fileRef.current)void read(fileRef.current,s)}}><SelectTrigger aria-label="Hoja visible" className="max-w-xs"><SelectValue/></SelectTrigger><SelectContent>{sheets.map(s=><SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent></Select>}</CardContent></Card>
 {rows.length>0&&<>
 <MetricGrid>{[["Altas nuevas","NEW"],["Existentes","EXISTING"],["Duplicadas","DUPLICATE"],["Inválidas","INVALID"]].map(([label,state])=><MetricCard key={state} label={label} value={reviewReady?review.filter(r=>r.state===state).length:"—"} format="plain"/>)}</MetricGrid>
 <Card className="min-w-0"><CardHeader><CardTitle>Revisión y selección</CardTitle><p className="text-sm text-muted-foreground">La unidad desconocida queda inválida hasta que la corrijas; los códigos existentes o duplicados no se sobreescriben.</p></CardHeader>
 <FilterToolbar className="border-0"><div className="flex-1"><ClearableSearchInput aria-label="Buscar artículo" placeholder="Buscar producto, código o fila…" value={search} onValueChange={v=>{setSearch(v);setLimit(50)}}/></div><Select value={filter} onValueChange={v=>{setFilter(v);setLimit(50)}}><SelectTrigger aria-label="Estado de alta" className="w-full md:w-48"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="ALL">Todos los estados</SelectItem><SelectItem value="NEW">Altas nuevas</SelectItem><SelectItem value="EXISTING">Existentes</SelectItem><SelectItem value="DUPLICATE">Duplicadas</SelectItem><SelectItem value="INVALID">Inválidas</SelectItem></SelectContent></Select>
 <Select value={rubro} onValueChange={v=>{setRubro(v);setLimit(50)}}><SelectTrigger aria-label="Rubro" className="w-full md:w-48"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="ALL">Todos los rubros</SelectItem>{[...new Set(rows.map(r=>r.rubro).filter(Boolean))].sort().map(category=><SelectItem key={category} value={category}>{category}</SelectItem>)}</SelectContent></Select></FilterToolbar>
 <div className="flex flex-wrap gap-2 p-3"><Button variant="outline" disabled={reviewMutation.isPending||reading} onClick={()=>reviewMutation.mutate()}>{reviewMutation.isPending?"Verificando…":"Verificar altas"}</Button><Button variant="outline" disabled={!reviewReady} onClick={()=>setSelected(old=>new Set([...old,...visible.filter(r=>r.state==="NEW").map(r=>r.id)]))}>Seleccionar altas filtradas</Button><Button variant="ghost" onClick={()=>setSelected(new Set())}>Deseleccionar</Button></div>
 <LegacyCatalogTable rows={visible.slice(0,limit)} selectedIds={selected} onUnitChange={updateUnit} onSelectionChange={(id,checked)=>setSelected(old=>{const next=new Set(old);if(checked)next.add(id);else next.delete(id);return next})}/>
 <div className="flex flex-wrap items-center justify-between p-3 text-sm"><span>{Math.min(limit,visible.length)} de {visible.length} filas</span>{limit<visible.length&&<Button variant="outline" onClick={()=>setLimit(n=>n+50)}>Mostrar 50 más</Button>}</div>
 <div className="sticky bottom-0 flex flex-wrap justify-end gap-2 border-t bg-card p-3"><Button disabled={!reviewReady||!selected.size||save.isPending} onClick={()=>setConfirm(true)}>Crear {selected.size} ítems</Button></div></Card></>}
 </>}{error&&<p role="alert" className="text-destructive">{error}</p>}
 </>}
 <ConfirmDeleteDialog open={confirm} onOpenChange={setConfirm} title="Crear ítems y alias" description={`Se crearán ${selected.size} ítems nuevos. Sin entradas de stock ni actualización de costos/precios.`} confirmLabel="Crear ítems" tone="neutral" waitForResult isPending={save.isPending} onConfirm={()=>save.mutate()}/>
 </PageContainer>;
}
