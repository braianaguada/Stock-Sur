import { beforeEach, describe, expect, it } from "vitest";
import { manualOrderPendingKey, persistManualOrderPending, readManualOrderPending } from "./manual-pending";
import type { ManualPurchaseOrderInput } from "./api";
const id=(n:string)=>`30000000-0000-4000-8000-00000000000${n}`;
const input:ManualPurchaseOrderInput={companyId:id("1"),orderId:null,requestId:id("2"),supplierId:id("3"),form:{date:"2026-12-30",notes:"Fixture"},lines:[{description:"Manguera",code:"M-1",quantity:2,unit_cost:1200,currency:"ARS"}]};
const key=manualOrderPendingKey(input.companyId,id("4"),id("5"),null);
describe("Recuperación exacta OC manual",()=>{
 beforeEach(()=>sessionStorage.clear());
 it("preserva UUID y payload por empresa/actor/usuario/orden",()=>{
  persistManualOrderPending(key,input);expect(readManualOrderPending(key,input.companyId,null)).toEqual(input);
  expect(readManualOrderPending(manualOrderPendingKey(input.companyId,id("4"),id("6"),null),input.companyId,null)).toBeNull();
 });
 it("rechaza una operación de otro contexto y cantidades inválidas",()=>{
  persistManualOrderPending(key,input);expect(()=>readManualOrderPending(key,id("9"),null)).toThrow();
  sessionStorage.setItem(key,JSON.stringify({...input,lines:[{...input.lines[0],quantity:0}]}));expect(()=>readManualOrderPending(key,input.companyId,null)).toThrow();
 });
});
