import { useState,useMemo } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllPages } from "@/lib/supabase-pagination";
import { EntityDialog } from "@/components/common/EntityDialog";
import { DataTable } from "@/components/data-table/DataTable";
import { DataTablePagination } from "@/components/data-table/DataTablePagination";
import { usePaginationSlice } from "@/hooks/use-pagination-slice";
import { Button } from "@/components/ui/button";
import { PrimaryCell,StatusBadge } from "@/components/common/VisualSystem";
import { ClearableSearchInput } from "@/components/common/ClearableSearchInput";
import { ApplyImportedCosts } from "./ApplyImportedCosts";
type Version={id:string;created_at:string;version_date:string;notes:string|null;import_file_name?:string|null;import_semantics?:string|null;import_currency?:string|null;import_row_count?:number|null;import_rejected_count?:number|null};
type Line={id:string;raw_description:string;supplier_code:string|null;price:number;currency:string;match_status:string};
export function ImportVersionHistory({companyId,listId,actorId,canApply}:{companyId:string;listId:string;actorId:string;canApply:boolean}){
 const [active,setActive]=useState<Version|null>(null),[search,setSearch]=useState(""),[page,setPage]=useState(1);
 const versions=useQuery({queryKey:["reviewed-import-history",companyId,listId],enabled:!!companyId&&!!listId,queryFn:async()=>await fetchAllPages(()=>supabase.from("price_list_versions").select("id,created_at,version_date,notes,import_file_name,import_semantics,import_currency,import_row_count,import_rejected_count").eq("company_id",companyId).eq("price_list_id",listId).order("created_at",{ascending:false}).order("id")) as unknown as Version[]});
 const lines=useQuery({queryKey:["reviewed-import-lines",companyId,active?.id],enabled:!!active,queryFn:()=>fetchAllPages(()=>supabase.from("price_list_lines").select("id,raw_description,supplier_code,price,currency,match_status").eq("company_id",companyId).eq("version_id",active!.id).order("id"))});
 const filtered=(lines.data??[]).filter(r=>[r.raw_description,r.supplier_code].join(" ").toLowerCase().includes(search.toLowerCase()));
 const pagination=usePaginationSlice({items:filtered,page,pageSize:50});
 const columns:ColumnDef<Line,unknown>[]=useMemo(()=>[
 {accessorKey:"raw_description",header:"Producto",cell:({row})=><PrimaryCell title={row.original.raw_description} metadata={row.original.supplier_code??"Sin código"}/>},
 {accessorKey:"price",header:"Importe archivado",cell:({row})=><span className="tabular-nums">{row.original.currency} {row.original.price.toLocaleString("es-AR",{minimumFractionDigits:2})}</span>},
 {accessorKey:"match_status",header:"Vínculo",cell:({row})=><StatusBadge tone={row.original.match_status==="MATCHED"?"success":"warning"}>{row.original.match_status==="MATCHED"?"Vinculada":"Pendiente"}</StatusBadge>},
 ],[]);
 return <div className="rounded-lg border p-3 space-y-2"><h3 className="font-medium">Versiones archivadas de esta lista</h3>{versions.isLoading?<p role="status">Consultando historial…</p>:versions.isError?<div role="alert">No se pudo cargar el historial. <Button variant="link" onClick={()=>void versions.refetch()}>Reintentar</Button></div>:!versions.data?.length?<p className="text-sm text-muted-foreground">No hay versiones guardadas.</p>:<div className="max-h-64 overflow-auto divide-y">{versions.data.map(v=><div key={v.id} className="flex flex-wrap justify-between items-center gap-2 py-2"><div><p className="font-medium">{v.import_file_name??v.notes??"Versión anterior"}</p><p className="text-xs text-muted-foreground">{v.version_date} · {v.import_row_count==null?"Importación anterior sin conteo confirmado":v.import_row_count+" filas · "+(v.import_currency??"moneda no declarada")}</p></div><Button variant="outline" onClick={()=>{setActive(v);setSearch("");setPage(1)}}>Ver versión</Button></div>)}</div>}
 <EntityDialog open={!!active} onOpenChange={open=>{if(!open)setActive(null)}} title="Versión archivada" description={active?.import_file_name??active?.notes??"Historial de lista"} contentClassName="max-w-6xl" mobileFullScreen footer={<Button variant="outline" onClick={()=>setActive(null)}>Cerrar</Button>}>
 <p className="mb-3 text-sm text-muted-foreground">Archivo de importación. Los importes aquí no son precios de venta ni costos operativos actuales.</p><ClearableSearchInput aria-label="Buscar en versión archivada" placeholder="Buscar producto o código…" value={search} onValueChange={v=>{setSearch(v);setPage(1)}}/>
 <DataTable tableId="import-archived-lines" pattern="import" mobile={{primary:"raw_description",labels:{price:"Importe",match_status:"Vínculo"}}} data={pagination.pagedItems} columns={columns} isLoading={lines.isLoading} errorMessage={lines.isError?"No se pudieron cargar las filas archivadas.":undefined} onRetry={()=>void lines.refetch()} emptyMessage="No hay filas guardadas para mostrar."/>
 <DataTablePagination {...pagination} onPageChange={setPage} itemLabel="filas"/>
 {active?.import_semantics==="NET_COST_PER_STOCK_UNIT"&&canApply&&<ApplyImportedCosts key={active.id} companyId={companyId} actorId={actorId} versionId={active.id}/>}
 </EntityDialog>
 </div>;
}
