export type WorkMaterialRow = {
  job_id: string|null; job_title: string; service_id: string|null; service_title: string;
  document_id: string; document_number: number | null; point_of_sale: number;
  document_status: string; technician_id: string; line_id: string | null; item_id: string | null;
  description: string | null; unit: string | null; draft_quantity?: number | null; delivered: number; returned: number;
  consumed: number; pending: number; unit_cost: number | null;
};
export function summarizeWorkMaterials(rows: WorkMaterialRow[]) {
  const issued = rows.filter(r => r.document_status === "EMITIDO" && r.line_id);
  const consumed = issued.filter(r => Number(r.consumed) > 0);
  return {
    withdrawals: new Set(issued.map(r => r.document_id)).size,
    drafts: new Set(rows.filter(r => r.document_status === "BORRADOR").map(r => r.document_id)).size,
    lines: issued.length,
    pendingLines: issued.filter(r => Number(r.pending) > 0).length,
    confirmedCost: consumed.some(r => r.unit_cost === null || !Number.isFinite(Number(r.unit_cost))) ? null
      : consumed.reduce((sum,r) => sum + Number(r.consumed) * Number(r.unit_cost), 0),
  };
}
export const formatMaterialQuantity = (value:number, unit:string|null) =>
  `${Number(value).toLocaleString("es-AR",{maximumFractionDigits:4})}${unit ? " "+unit : ""}`;

/** Supabase limits result sets. Iterate a deterministic document+line cursor;
 * display no subtotal until all pages succeeded. */
export type WorkPageCursor = {documentId: string; lineId: string|null};
const WORK_MATERIAL_PAGE_SIZE=500;
export async function fetchAllWorkMaterialRows(
  fetchPage:(after:WorkPageCursor|null,size:number)=>Promise<WorkMaterialRow[]>,
):Promise<WorkMaterialRow[]> {
  const result:WorkMaterialRow[]=[];
  const seen=new Set<string>();let after:WorkPageCursor|null=null;
  while(true){
    const page=await fetchPage(after,WORK_MATERIAL_PAGE_SIZE);
    for(const row of page){
      const key=`${row.document_id}:${row.line_id??""}`;
      if(seen.has(key))throw new Error("La información cambió durante la consulta; actualizá los materiales.");
      seen.add(key);result.push(row);
    }
    if(page.length<WORK_MATERIAL_PAGE_SIZE)return result;
    const last=page[page.length-1];after={documentId:last.document_id,lineId:last.line_id};
  }
}
