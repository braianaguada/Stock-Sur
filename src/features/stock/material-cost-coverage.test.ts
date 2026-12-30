import { describe,it,expect,vi } from "vitest";
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc:vi.fn()}}));
import { summarizeMaterialCostCoverage, materialCostLabel, coverageLabel } from "./material-cost-coverage";
describe("real material cost coverage",()=>{
 it("subtracts a known return without revaluing an issued document",()=>{
  const result=summarizeMaterialCostCoverage([{id:"issue"},{id:"return",sign:-1}],[{document_id:"issue",known_cost:560000,known_groups:1,total_groups:1},{document_id:"return",known_cost:10000,known_groups:1,total_groups:1}]);
  expect(result).toMatchObject({amount:550000,complete:true});
 });
 it("preserves partial costs, and labels missing quantity instead of pretending zero",()=>{
  const result=summarizeMaterialCostCoverage([{id:"issue"},{id:"missing"}],[{document_id:"issue",known_cost:1000,known_groups:0,total_groups:1}]);
  expect(result).toMatchObject({amount:1000,complete:false,missingDocuments:1});
  expect(coverageLabel(result)).toContain("1 documentos sin verificar");
  expect(materialCostLabel(summarizeMaterialCostCoverage([{id:"missing"}],undefined))).toBe("Sin costo confirmado");
 });
 it("distinguishes zero cost explicitly known from unknown",()=>{
  const result=summarizeMaterialCostCoverage([{id:"zero"}],[{document_id:"zero",known_cost:0,known_groups:1,total_groups:1}]);
  expect(result.complete).toBe(true);expect(materialCostLabel(result)).not.toBe("Sin costo confirmado");
 });
});
