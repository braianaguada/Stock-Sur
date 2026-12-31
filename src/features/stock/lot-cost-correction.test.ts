import { beforeEach,describe,expect,it,vi } from "vitest";
const {rpc}=vi.hoisted(()=>({rpc:vi.fn()}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc}}));
import { correctLotCost,recoverLotCostCorrection,validateLotCostCorrectionDraft,type LotCostCorrectionAttempt } from "./lot-cost-correction";
const attempt:LotCostCorrectionAttempt={id:"operation",companyId:"company",actorId:"actor",lotId:"lot",unitCostArs:0,costSource:"DOCUMENTED",reason:"Inventario",reference:"Remito original",expectedRevisionId:null,expectedRemainingQuantity:2.5};
const event={id:"operation",company_id:"company",actor_id:"actor",lot_id:"lot",revision:1,previous_revision_id:null,previous_unit_cost:null,unit_cost_ars:0,cost_source:"DOCUMENTED",reason:"Inventario",reference:"Remito original",balance_at_confirmation:2.5,created_at:"2026-12-29T12:00:00Z",replayed:false};
beforeEach(()=>rpc.mockReset());
describe("manual lot correction",()=>{
 it("requires explicit source, reason and evidence; zero is a valid real cost",()=>{
  expect(validateLotCostCorrectionDraft({cost:"0",costSource:"DOCUMENTED",reason:"x",reference:"y"})).toBeNull();
  expect(validateLotCostCorrectionDraft({cost:"",costSource:"DOCUMENTED",reason:"x",reference:"y"})).toMatch(/costo/);
  expect(validateLotCostCorrectionDraft({cost:"10",costSource:"",reason:"x",reference:"y"})).toMatch(/Elegí/);
  expect(validateLotCostCorrectionDraft({cost:"10",costSource:"ESTIMATED",reason:"x",reference:""})).toMatch(/evidencia/);
 });
 it("replays identical correction and expected balance; never registers stock or changes price",async()=>{
  rpc.mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce({data:{...event,replayed:true},error:null});
  await expect(correctLotCost(attempt)).rejects.toThrow("network");
  const recovered=recoverLotCostCorrection(JSON.stringify(attempt),{companyId:"company",actorId:"actor",lotId:"lot"});
  await expect(correctLotCost(recovered!)).resolves.toMatchObject({replayed:true,unit_cost_ars:0});
  expect(rpc.mock.calls[0]).toEqual(rpc.mock.calls[1]);
  expect(rpc).toHaveBeenCalledWith("correct_stock_lot_unit_cost",{p_company_id:"company",p_lot_id:"lot",p_unit_cost_ars:0,p_reason:"Inventario",p_reference:"Remito original",p_cost_source:"DOCUMENTED",p_expected_revision_id:null,p_expected_remaining_quantity:2.5,p_operation_id:"operation"});
 });
 it("rejects a conflicting response, foreign scope and malformed pending payload",async()=>{
  rpc.mockResolvedValueOnce({data:{...event,balance_at_confirmation:3},error:null});
  await expect(correctLotCost(attempt)).rejects.toThrow(/comprobar/);
  expect(()=>recoverLotCostCorrection(JSON.stringify(attempt),{companyId:"other",actorId:"actor",lotId:"lot"})).toThrow();
  expect(()=>recoverLotCostCorrection("not-json",{companyId:"company",actorId:"actor",lotId:"lot"})).toThrow();
 });
});
