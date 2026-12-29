import { useMemo,useState } from "react";
import { Download } from "lucide-react";
import type { ColumnDef } from "@tanstack/react-table";
import { DataTable } from "@/components/data-table/DataTable";
import { DataTablePagination } from "@/components/data-table/DataTablePagination";
import { ClearableSearchInput } from "@/components/common/ClearableSearchInput";
import { PrimaryCell,StatusBadge } from "@/components/common/VisualSystem";
import { FilterToolbar } from "@/components/ui/page";
import { Select,SelectContent,SelectItem,SelectTrigger,SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { usePaginationSlice } from "@/hooks/use-pagination-slice";
import { excludedReviewRow,type ReviewRow } from "../reviewedImportApi";
import type { ImportRowIssue } from "../utils";
const labels={DUPLICATE:"Código duplicado",CONFLICT:"Conflicto",UNCHANGED:"Sin cambio",UPDATED:"Actualizada",NEW:"Nueva",NO_HISTORY:"Sin historial"};
type DisplayRow=ReviewRow|{row_index:number;supplier_code:null;raw_description:string;price:null;previous_price:null;change:"INVALID";match:"INVALID";item_id:null;item_name:null;reason:string};
function csv(value:unknown){const text=String(value??"");return '"'+(/^[\s]*[=+\-@\t\r]/.test(text)?"'"+text:text).replace(/"/g,'""')+'"';}
function downloadImportIncidents(rows:DisplayRow[]){
 const data=[["Fila","Código","Producto","Anterior","Nuevo","Incidencia"],...rows.filter(r=>r.change==="INVALID"||excludedReviewRow(r as ReviewRow)||r.match==="PENDING").map(r=>[r.row_index,r.supplier_code,r.raw_description,r.previous_price,r.price,r.change==="INVALID"?r.reason:r.match==="PENDING"?"Sin vínculo":labels[r.change]])].map(row=>row.map(csv).join(";")).join("\r\n");
 const url=URL.createObjectURL(new Blob(["\uFEFF"+data],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="incidencias-importacion.csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export function ReviewedPriceRows({rows,issues,currency}:{rows:ReviewRow[];issues:ImportRowIssue[];currency:"ARS"|"USD"}){
 const [search,setSearch]=useState(""),[status,setStatus]=useState("ALL"),[change,setChange]=useState("ALL"),[page,setPage]=useState(1);
 const display=useMemo<DisplayRow[]>(()=>[...rows,...issues.map(issue=>({row_index:issue.row,supplier_code:null,raw_description:issue.description||"Sin descripción",price:null,previous_price:null,change:"INVALID" as const,match:"INVALID" as const,item_id:null,item_name:null,reason:issue.reason}))].sort((a,b)=>a.row_index-b.row_index),[rows,issues]);
 const filtered=useMemo(()=>display.filter(r=>(!search||`${r.row_index} ${r.supplier_code??""} ${r.raw_description} ${r.item_name??""}`.toLowerCase().includes(search.toLowerCase()))&&(status==="ALL"||r.match===status||status==="EXCLUDED"&&(r.change==="INVALID"||excludedReviewRow(r as ReviewRow)))&&(change==="ALL"||r.change===change)),[display,search,status,change]);
 const pagination=usePaginationSlice({items:filtered,page,pageSize:50});
 const money=(value:number|null)=>value===null?"—":`${currency} ${value.toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})}`;
 const cols:ColumnDef<DisplayRow,unknown>[]=useMemo(()=>[
 {accessorKey:"raw_description",header:"Producto / código",cell:({row:{original:r}})=><PrimaryCell title={r.raw_description} metadata={`${r.supplier_code||"Sin código"} · Fila ${r.row_index}`}/>},
 {accessorKey:"match",header:"Vínculo",cell:({row:{original:r}})=><div className="space-y-1"><StatusBadge tone={r.match==="MATCHED"?"success":r.match==="PENDING"?"warning":"danger"}>{r.match==="MATCHED"?"Único":r.match==="PENDING"?"Sin vínculo":r.match==="CONFLICT"?"Ambiguo":"Inválida"}</StatusBadge>{r.item_name&&<p className="text-xs text-muted-foreground break-words">{r.item_name}</p>}</div>},
 {accessorKey:"previous_price",header:"Versión anterior",cell:({row})=>money(row.original.previous_price)},
 {accessorKey:"price",header:"Archivo nuevo",cell:({row})=>money(row.original.price)},
 {id:"variation",header:"Variación",cell:({row:{original:r}})=>r.previous_price===null||r.previous_price===0||r.price===null?"—":`${((r.price-r.previous_price)/r.previous_price*100).toLocaleString("es-AR",{maximumFractionDigits:1,signDisplay:"exceptZero"})}%`},
 {accessorKey:"change",header:"Resultado",cell:({row:{original:r}})=>r.change==="INVALID"?<span className="text-destructive text-xs">{r.reason}</span>:<StatusBadge tone={excludedReviewRow(r as ReviewRow)?"danger":r.change==="UPDATED"||r.change==="NEW"?"info":"muted"}>{labels[r.change]}</StatusBadge>},
 ],[currency]); // eslint-disable-line react-hooks/exhaustive-deps
 return <><FilterToolbar className="border-0"><div className="min-w-0 flex-1"><ClearableSearchInput aria-label="Buscar filas de importación" placeholder="Buscar producto, código o fila…" value={search} onValueChange={v=>{setSearch(v);setPage(1)}}/></div>
 <div className="grid grid-cols-2 gap-2 md:flex"><Select value={status} onValueChange={v=>{setStatus(v);setPage(1)}}><SelectTrigger aria-label="Vínculo" className="w-full md:w-44"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="ALL">Vínculo: todos</SelectItem><SelectItem value="MATCHED">Únicos</SelectItem><SelectItem value="PENDING">Sin vínculo</SelectItem><SelectItem value="EXCLUDED">Excluidas</SelectItem></SelectContent></Select>
 <Select value={change} onValueChange={v=>{setChange(v);setPage(1)}}><SelectTrigger aria-label="Variación" className="w-full md:w-44"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="ALL">Variación: todas</SelectItem>{Object.entries(labels).map(([id,label])=><SelectItem key={id} value={id}>{label}</SelectItem>)}</SelectContent></Select></div>
 <Button variant="outline" onClick={()=>downloadImportIncidents(display)}><Download/> Exportar incidencias</Button></FilterToolbar>
 <DataTable tableId="import-reviewed-rows" pattern="import" mobile={{primary:"raw_description",labels:{match:"Vínculo",previous_price:"Anterior",price:"Nuevo",variation:"Variación",change:"Resultado"}}} columns={cols} data={pagination.pagedItems} getRowId={r=>String(r.row_index)} emptyMessage="No hay filas con estos filtros."/>
 <DataTablePagination {...pagination} onPageChange={setPage} itemLabel="filas"/>
 </>;
}
