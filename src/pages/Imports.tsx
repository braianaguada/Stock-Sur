import { useEffect,useState } from "react";
import { AppLayout } from "@/components/AppLayout";
import { CompanyAccessNotice } from "@/components/common/CompanyAccessNotice";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Select,SelectContent,SelectItem,SelectTrigger,SelectValue } from "@/components/ui/select";
import { Card,CardContent,CardHeader,CardTitle,CardDescription } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/AuthContext";
import { ArrowLeft,Check,Upload } from "lucide-react";
import { ImportsPreviewTable } from "@/features/imports/components/ImportsPreviewTable";
import { excludedReviewRow } from "@/features/imports/reviewedImportApi";
import { ReviewedPriceRows } from "@/features/imports/components/ReviewedPriceRows";
import { ImportVersionHistory } from "@/features/imports/components/ImportVersionHistory";
import { ApplyImportedCosts } from "@/features/imports/components/ApplyImportedCosts";
import { useImportsFlow } from "@/features/imports/hooks/useImportsFlow";
import { StatusBadge,MetricCard,MetricGrid } from "@/components/common/VisualSystem";
import { PageContainer,PageHeader } from "@/components/ui/page";
import { getErrorMessage } from "@/lib/errors";
import { useNavigationRisk } from "@/hooks/use-navigation-risk";
import { ConfirmDeleteDialog } from "@/components/common/ConfirmDeleteDialog";
import { Link } from "react-router-dom";

export default function ImportsPage(){
 const {currentCompany,user}=useAuth();
 return <AppLayout><ImportWorkspace key={`${currentCompany?.id??"none"}:${user?.id??"none"}`}/></AppLayout>;
}
function ImportWorkspace(){
 const {currentCompany,user,companyRoleCodes,companyPermissionCodes}=useAuth();const {toast}=useToast();
 const canCreate=companyRoleCodes.includes("admin")||companyPermissionCodes.includes("imports.create");
 const canApply=companyRoleCodes.includes("admin")||companyPermissionCodes.includes("price_lists.edit");
 const f=useImportsFlow({currentCompanyId:currentCompany?.id??null,actorId:user?.id??"",toast});
 const [confirm,setConfirm]=useState(false);
 const currentStep=["upload","map","preview","done"].indexOf(f.step);
 const reviewed=f.review?.rows??[],eligible=reviewed.filter(r=>!excludedReviewRow(r)).length;
 const excluded=reviewed.length-eligible+f.issues.length+f.emptyCount+f.hiddenRows;
 const linked=reviewed.filter(r=>!excludedReviewRow(r)&&r.match==="MATCHED").length;
 useNavigationRisk({dirty:f.step!=="done"&&(f.rawRows.length>0||Boolean(f.pendingId)),busy:f.importMutation.isPending||f.reviewing,protectReload:true});
 useEffect(()=>{if(f.result)setConfirm(false);},[f.result]);
 const map=(key:keyof typeof f.mapping,label:string,optional=false)=><div className="space-y-1"><Label htmlFor={`import-${key}`}>{label}</Label><Select value={f.mapping[key]} onValueChange={v=>f.setMapping({...f.mapping,[key]:v})}><SelectTrigger id={`import-${key}`}><SelectValue placeholder="Seleccionar columna"/></SelectTrigger><SelectContent>{optional&&<SelectItem value="__none__">No mapear</SelectItem>}{f.headers.map(h=><SelectItem key={h} value={h}>{h}</SelectItem>)}</SelectContent></Select></div>;
 return <PageContainer archetype="workspace" className="page-shell">
 <PageHeader eyebrow="Carga masiva" title={f.step==="preview"?"Revisar lista de precios":"Importaciones"} description="Archivá y compará listas sin modificar los costos ni el stock." variant="workspace" meta={["Archivo","Mapeo","Revisar cambios","Resultado"].map((label,i)=><StatusBadge key={label} tone={i<currentStep?"success":i===currentStep?"info":"muted"}>{i+1}. {label}</StatusBadge>)} actions={f.step==="upload"?<div className="flex flex-wrap gap-2"><Button variant="outline" asChild><Link to="/items/catalog/import-legacy">Alta de catálogo</Link></Button><Button variant="outline" asChild><Link to="/suppliers">Ofertas de proveedores</Link></Button></div>:undefined}/>
 {!currentCompany?<CompanyAccessNotice description="Seleccioná una empresa para importar y consultar versiones."/>:!canCreate?<CompanyAccessNotice description="Pedile a un administrador el permiso para crear importaciones."/>:null}
 {!canCreate&&currentCompany&&user&&companyPermissionCodes.includes("imports.view")&&<Card><CardHeader><CardTitle>Consultar archivo de listas</CardTitle></CardHeader><CardContent className="space-y-3"><Select value={f.selectedPriceListId} onValueChange={f.setSelectedPriceListId}><SelectTrigger aria-label="Lista de historial"><SelectValue placeholder="Elegir lista"/></SelectTrigger><SelectContent>{f.priceLists.map(l=><SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>)}</SelectContent></Select>{f.selectedPriceListId&&<ImportVersionHistory companyId={currentCompany.id} actorId={user.id} listId={f.selectedPriceListId} canApply={false}/>}</CardContent></Card>}
 {canCreate&&f.pendingId&&!f.result&&!f.allowSameRetry&&<Card className="border-warning/60"><CardContent className="space-y-3 p-4"><h2 className="font-semibold">Importación pendiente de confirmar</h2><p className="text-sm text-muted-foreground">Consultá el intento anterior. Si el servidor ya lo guardó, recuperás el resultado sin duplicar filas. No se guardan los datos del archivo en el navegador.</p><Button variant="outline" disabled={f.consult.isPending} onClick={()=>f.consult.mutate()}>{f.consult.isPending?"Consultando…":"Consultar intento"}</Button>{f.consult.isError&&<p role="alert" className="text-destructive">{getErrorMessage(f.consult.error)}</p>}</CardContent></Card>}
 {canCreate&&f.allowSameRetry&&!f.result&&<Card><CardContent className="space-y-2 p-4"><p>No hay versión confirmada para ese intento. Volvé a elegir el mismo archivo y configuración o liberá el intento revisado. Un nuevo envío idéntico no duplicará la versión.</p><Button variant="outline" onClick={f.reset}>Preparar una carga nueva</Button></CardContent></Card>}
 {canCreate&&(!f.pendingId||f.allowSameRetry||f.result)&&<>
 {f.step==="upload"&&<Card><CardHeader><CardTitle>Archivo y destino</CardTitle><CardDescription>Primero elegí dónde archivar la lista. El precio operativo no se modifica.</CardDescription></CardHeader><CardContent className="grid gap-4 lg:grid-cols-2">
 <div className="space-y-4"><div className="space-y-1"><Label htmlFor="import-price-list">Lista destino *</Label><Select value={f.selectedPriceListId} onValueChange={f.setSelectedPriceListId}><SelectTrigger id="import-price-list" disabled={f.priceListsQuery.isLoading||f.priceListsQuery.isError}><SelectValue placeholder="Elegir lista"/></SelectTrigger><SelectContent>{f.priceLists.map(l=><SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>)}</SelectContent></Select>
 {f.priceListsQuery.isError&&<p role="alert" className="text-destructive">No se pudieron cargar listas. <Button variant="link" onClick={()=>void f.priceListsQuery.refetch()}>Reintentar</Button></p>}</div>
 <div className="space-y-1"><Label htmlFor="import-notes">Notas (opcional)</Label><Input id="import-notes" value={f.notes} onChange={e=>f.setNotes(e.target.value)} placeholder="Ej. Lista diciembre"/></div>
 <div className="space-y-1"><Label>Moneda del archivo</Label><Select value={f.currency} onValueChange={v=>{f.setCurrency(v as "ARS"|"USD");f.setDeclared(false);if(v==="USD")f.setSemantics("ARCHIVE")}}><SelectTrigger aria-label="Moneda del archivo"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="ARS">ARS · pesos argentinos</SelectItem><SelectItem value="USD">USD · dólares</SelectItem></SelectContent></Select></div>
 <div className="space-y-1"><Label>Tipo de importe</Label><Select value={f.semantics} onValueChange={v=>{f.setSemantics(v as typeof f.semantics);f.setDeclared(false)}}><SelectTrigger aria-label="Tipo de importe"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="ARCHIVE">Archivo sin base IVA confirmada</SelectItem><SelectItem value="ARCHIVE_NET">Archivo de precio sin IVA</SelectItem><SelectItem value="ARCHIVE_GROSS">Archivo de precio con IVA</SelectItem>{f.currency==="ARS"&&<SelectItem value="NET_COST_PER_STOCK_UNIT">Costo neto ARS por unidad de stock</SelectItem>}</SelectContent></Select></div>
 <label className="flex items-start gap-3 text-sm"><Checkbox checked={f.declared} onCheckedChange={v=>f.setDeclared(v===true)}/> Confirmo la moneda y el significado del importe. No se aplicará automáticamente.</label>
 </div>
 <div className="flex min-h-52 flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed p-5 text-center" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();const file=e.dataTransfer.files[0];if(file&&f.selectedPriceListStillExists&&f.declared&&!f.isReading)void f.handleFileUpload(file)}}><Upload className="size-8 text-muted-foreground"/><p>Arrastrá o seleccioná CSV, TSV o Excel</p><Input aria-label="Archivo de importación" type="file" accept=".csv,.tsv,.txt,.xlsx,.xls" disabled={!f.selectedPriceListStillExists||!f.declared||f.isReading} onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)void f.handleFileUpload(file)}}/>{f.isReading&&<p role="status">Leyendo archivo…</p>}{f.fileError&&<p role="alert" className="text-destructive">{f.fileError}</p>}</div>
 {f.selectedPriceListId&&currentCompany&&user&&<div className="lg:col-span-2"><ImportVersionHistory key={f.selectedPriceListId} companyId={currentCompany.id} actorId={user.id} listId={f.selectedPriceListId} canApply={canApply}/></div>}
 </CardContent></Card>}
 {f.step==="map"&&<Card><CardHeader><CardTitle>Mapeo de columnas</CardTitle><CardDescription>{f.fileName} · {f.nonEmptyCount} filas visibles · {f.hiddenRows} ocultas · {f.hiddenSheets} hojas ocultas.</CardDescription></CardHeader><CardContent className="space-y-4">
 <div className="grid gap-3 md:grid-cols-4"><div className="space-y-1"><Label>Hoja visible</Label><Select value={f.sheet} onValueChange={f.chooseSheet}><SelectTrigger aria-label="Hoja visible" disabled={f.isReading}><SelectValue/></SelectTrigger><SelectContent>{f.sheets.map(s=><SelectItem value={s} key={s}>{s}</SelectItem>)}</SelectContent></Select></div>{map("supplier_code","Código de proveedor",true)}{map("description","Descripción *")}{map("price","Importe *")}</div>
 {f.fileError&&<p className="text-destructive" role="alert">{f.fileError}</p>}{f.validRows.length>0&&<details><summary className="cursor-pointer text-sm font-medium">Vista preliminar de columnas</summary><ImportsPreviewTable rows={f.validRows}/></details>}
 </CardContent><div className="sticky bottom-0 flex flex-wrap justify-end gap-2 border-t bg-card p-3"><Button variant="outline" onClick={()=>f.setStep("upload")}><ArrowLeft/> Volver</Button><Button disabled={f.isReading||!f.validRows.length} onClick={()=>void f.goPreview()}>Revisar cambios</Button></div></Card>}
 {f.step==="preview"&&<div className="space-y-3"><div className="rounded-lg border border-info/25 bg-info/5 p-3 text-sm"><strong>Destino:</strong> {f.priceLists.find(l=>l.id===f.selectedPriceListId)?.name} · {f.fileName} · Hoja {f.sheet} · {f.currency} · {({ARCHIVE:"Archivo sin base comparable",ARCHIVE_NET:"Precio sin IVA (archivo)",ARCHIVE_GROSS:"Precio con IVA (archivo)",NET_COST_PER_STOCK_UNIT:"Costo neto por unidad (solo archivo ahora)"})[f.semantics]}. No cambia precio de venta ni stock.</div>
 {f.reviewing?<Card><CardContent role="status" className="p-5">Comparando versión y verificando vínculos…</CardContent></Card>:f.reviewError?<Card><CardContent className="p-4" role="alert">{f.reviewError} <Button variant="outline" onClick={()=>void f.goPreview()}>Reintentar revisión</Button><Button variant="ghost" onClick={()=>f.setStep("map")}>Volver al mapeo</Button></CardContent></Card>:f.review&&<>
 <MetricGrid><MetricCard label="Filas del archivo" value={f.nonEmptyCount+f.hiddenRows+f.emptyCount} format="plain"/><MetricCard label="Vínculos únicos" value={linked} format="plain" tone="success" helper={`${reviewed.filter(r=>r.change==="UPDATED").length} actualizadas`}/><MetricCard label="Sin vínculo" value={eligible-linked} format="plain" tone="warning"/><MetricCard label="Excluidas" value={excluded} format="plain" tone="danger"/></MetricGrid>
 <Card className="min-w-0"><ReviewedPriceRows rows={reviewed} issues={f.issues} currency={f.currency}/></Card>
 <p className="rounded-lg border p-3 text-sm text-muted-foreground">Las filas ambiguas, duplicadas o inválidas quedan excluidas. Podés corregir el archivo o los alias del ítem y volver a revisar. Las filas sin vínculo se archivan pendientes, sin efecto operativo. {f.review.previous_version_id?"Comparación con la última versión registrada en la misma moneda y tipo.":"No hay historial comparable confirmado."}</p>
 {f.importMutation.isError&&<p role="alert" className="text-destructive">{getErrorMessage(f.importMutation.error)}</p>}
 <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-2 border rounded-lg bg-card p-2.5"><span className="text-xs font-medium sm:text-sm">{eligible} elegibles · {excluded} excluidas</span><div className="grid w-full grid-cols-[1fr_1.4fr] gap-2 sm:flex sm:w-auto"><Button variant="outline" disabled={f.importMutation.isPending||Boolean(f.pendingId&&!f.allowSameRetry)} onClick={()=>f.setStep("map")}><span className="sm:hidden">Volver</span><span className="hidden sm:inline">Volver al mapeo</span></Button><Button aria-label={`Archivar versión de ${eligible} filas`} disabled={!eligible||f.importMutation.isPending} onClick={()=>setConfirm(true)}><span className="sm:hidden">Archivar {eligible} filas</span><span className="hidden sm:inline">Archivar versión de {eligible} filas</span></Button></div></div></>}
 </div>}
 {f.step==="done"&&f.result&&<><Card><CardContent className="space-y-3 p-5"><Check className="size-8 text-success"/><h2 className="font-semibold text-xl">Versión archivada</h2><p>{f.result.total} filas confirmadas · {f.result.matched} vinculadas · {f.result.total-f.result.matched} sin vínculo · {f.result.rejected} excluidas.</p><p className="text-sm text-muted-foreground">Identificador: {f.result.version_id}. Los costos, precios particulares, existencias y documentos no se modificaron.</p><Button variant="outline" onClick={f.reset}>Nueva importación</Button></CardContent></Card>
 {f.result.semantics==="NET_COST_PER_STOCK_UNIT"&&canApply&&currentCompany&&user&&<ApplyImportedCosts companyId={currentCompany.id} actorId={user.id} versionId={f.result.version_id}/>}</>}
 </>}
 <ConfirmDeleteDialog open={confirm} onOpenChange={setConfirm} title="Confirmar archivo de versión" description={`Se archivarán ${eligible} filas; ${excluded} quedan excluidas. No modifica costos, precios operativos, stock ni Caja.`} confirmLabel="Archivar versión" tone="neutral" waitForResult isPending={f.importMutation.isPending} onConfirm={()=>f.importMutation.mutate()}/>
 </PageContainer>;
}
