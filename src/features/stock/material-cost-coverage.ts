import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";

const coverageSchema = z.array(z.object({
  document_id: z.string(),
  known_cost: z.number().finite(),
  known_groups: z.number().int().nonnegative(),
  total_groups: z.number().int().positive(),
}).refine(row => row.known_groups <= row.total_groups));
export type MaterialCostCoverage = z.infer<typeof coverageSchema>[number];
export type CostCoverageSummary = { amount: number; complete: boolean; knownGroups: number; totalGroups: number; missingDocuments: number };

export async function loadMaterialCostCoverage(companyId: string, ids: string[], includeReturns = false) {
  const rows: MaterialCostCoverage[] = [];
  const unique = [...new Set(ids)].sort();
  for (let offset=0; offset<unique.length; offset+=40) {
    const chunk=unique.slice(offset,offset+40);
    const {data,error}=await supabase.rpc("get_document_material_cost_coverage",{p_company_id:companyId,p_document_ids:chunk,p_include_returns:includeReturns});
    if(error) throw error;
    const parsed=coverageSchema.parse(data);
    if(parsed.some(row=>!chunk.includes(row.document_id)) || new Set(parsed.map(row=>row.document_id)).size!==parsed.length) throw new Error("Respuesta de costos inconsistente.");
    rows.push(...parsed);
  }
  return rows;
}
export function summarizeMaterialCostCoverage(documents: Array<{id:string;sign?:1|-1}>, rows: MaterialCostCoverage[] | undefined): CostCoverageSummary {
  const byId = new Map((rows??[]).map(row=>[row.document_id,row]));
  return documents.reduce<CostCoverageSummary>((summary,doc)=>{
    const row=byId.get(doc.id);
    if(!row) return {...summary,complete:false,missingDocuments:summary.missingDocuments+1};
    return {amount:summary.amount+row.known_cost*(doc.sign??1),
      complete:summary.complete&&row.known_groups===row.total_groups,
      knownGroups:summary.knownGroups+row.known_groups,totalGroups:summary.totalGroups+row.total_groups,missingDocuments:summary.missingDocuments};
  },{amount:0,complete:true,knownGroups:0,totalGroups:0,missingDocuments:0});
}
export function materialCostLabel(summary:CostCoverageSummary) {
  if(!summary.complete && !summary.knownGroups && summary.amount===0) return "Sin costo confirmado";
  return summary.amount.toLocaleString("es-AR",{style:"currency",currency:"ARS"});
}
export function coverageLabel(summary:CostCoverageSummary) {
  if(summary.complete) return "Costo de partidas confirmadas";
  return "Cobertura parcial: "+summary.knownGroups+"/"+summary.totalGroups+" grupos completos"+(summary.missingDocuments ? " · "+summary.missingDocuments+" documentos sin verificar" : "");
}
