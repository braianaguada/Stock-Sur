import { describe,expect,it,vi } from "vitest";
import { buildMovementPayload,exactMovementReadback,makeMovementAttempt,movementAttemptKey,persistMovementAttempt,readMovementAttempt,resolveMovementAttempt,type MovementIO,type MovementPayload } from "./movement-attempt";
import type { SearchableItem,StockMovementForm } from "./types";

const scope={companyId:"11111111-1111-4111-8111-111111111111",userId:"22222222-2222-4222-8222-222222222222"};
const selected:SearchableItem={id:"33333333-3333-4333-8333-333333333333",name:"QA",sku:"1001",unit:"m"};
const id="44444444-4444-4444-8444-444444444444",otherId="55555555-5555-4555-8555-555555555555";
const form:StockMovementForm={item_id:selected.id,type:"IN",adjustment_direction:"ADD",quantity:"2,5",reference:" QA referencia ",unit_cost_ars:"0",purchase_supplier:" QA proveedor "};
function storage(){
 const data=new Map<string,string>();
 return {getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>{data.set(k,v);},removeItem:(k:string)=>{data.delete(k);}};
}
const attempt=()=>makeMovementAttempt(scope,form,selected,id);
function fixture(){
 const stored=storage();let row:Record<string,unknown>|null=null;
 const insert=vi.fn(async(payload:MovementPayload)=>{row={...payload};return {error:null};});
 const read=vi.fn(async()=>({data:row,error:null}));
 const io:MovementIO={insert,read};
 return {stored,insert,read,io,setRow:(next:Record<string,unknown>|null)=>{row=next;}};
}
describe("idempotent stock movement attempt",()=>{
 it("keeps exact zero, reference and trimmed supplier, and signs adjustments only",()=>{
  expect(attempt().payload).toMatchObject({id,company_id:scope.companyId,item_id:selected.id,created_by:scope.userId,quantity:2.5,type:"IN",reference:" QA referencia ",unit_cost_ars:0,purchase_supplier:"QA proveedor"});
  const out=buildMovementPayload({scope,form:{...form,type:"ADJUSTMENT",adjustment_direction:"REMOVE"},selected,id});
  expect(out).toMatchObject({quantity:-2.5,unit_cost_ars:null,purchase_supplier:null});
  expect(exactMovementReadback({...attempt().payload,quantity:"2.500",unit_cost_ars:"0.00"},attempt().payload)).toBe(true);
  expect(exactMovementReadback({...attempt().payload,unit_cost_ars:null},attempt().payload)).toBe(false);
  expect(exactMovementReadback({...attempt().payload,purchase_supplier:null},attempt().payload)).toBe(false);
  expect(exactMovementReadback({...attempt().payload,created_by:otherId},attempt().payload)).toBe(false);
 });
 it("persists before write and only removes the marker after exact readback",async()=>{
  const f=fixture(),a=attempt();
  f.insert.mockImplementationOnce(async p=>{expect(readMovementAttempt(scope,f.stored)?.fingerprint).toBe(a.fingerprint);f.setRow({...p});return {error:null};});
  await expect(resolveMovementAttempt(scope,a,"new",f.stored,f.io)).resolves.toEqual(a);
  expect(f.insert).toHaveBeenCalledExactlyOnceWith(a.payload);
  expect(f.read).toHaveBeenCalledExactlyOnceWith(a.payload);
  expect(readMovementAttempt(scope,f.stored)).toBeNull();
 });
 it("keeps the same attempt when server applied but both response and first readback were lost",async()=>{
  const f=fixture(),a=attempt();
  f.insert.mockImplementationOnce(async p=>{f.setRow({...p});throw Error("response lost");});
  f.read.mockRejectedValueOnce(Error("read lost"));
  await expect(resolveMovementAttempt(scope,a,"new",f.stored,f.io)).rejects.toThrow(/No se pudo consultar/);
  const restored=readMovementAttempt(scope,f.stored)!;expect(restored).toEqual(a);
  await expect(resolveMovementAttempt(scope,restored,"verify",f.stored,f.io)).resolves.toEqual(a);
  expect(f.insert).toHaveBeenCalledTimes(1);expect(readMovementAttempt(scope,f.stored)).toBeNull();
 });
 it("does not announce success after 2xx when readback is unavailable",async()=>{
  const f=fixture(),a=attempt();f.read.mockRejectedValueOnce(Error("read unavailable"));
  await expect(resolveMovementAttempt(scope,a,"new",f.stored,f.io)).rejects.toThrow(/No se pudo consultar/);
  expect(readMovementAttempt(scope,f.stored)).toEqual(a);
 });
 it("retries exactly the same UUID if no row exists and blocks changed payload",async()=>{
  const f=fixture(),a=attempt();f.insert.mockRejectedValueOnce(Error("network"));
  await expect(resolveMovementAttempt(scope,a,"new",f.stored,f.io)).rejects.toThrow(/No se pudo confirmar/);
  expect(()=>persistMovementAttempt(scope,makeMovementAttempt(scope,{...form,quantity:"3"},selected,otherId),f.stored)).toThrow(/otro movimiento/);
  await expect(resolveMovementAttempt(scope,readMovementAttempt(scope,f.stored)!,"verify",f.stored,f.io)).rejects.toThrow(/Todavía no aparece/);
  expect(f.insert).toHaveBeenCalledTimes(1);
  await expect(resolveMovementAttempt(scope,readMovementAttempt(scope,f.stored)!,"retry",f.stored,f.io)).resolves.toEqual(a);
  expect(f.insert.mock.calls).toEqual([[a.payload],[a.payload]]);
 });
 it("does not accept a unique violation with mismatched readback",async()=>{
  const f=fixture(),a=attempt();f.insert.mockImplementationOnce(async p=>{f.setRow({...p,unit_cost_ars:null});return {error:{code:"23505"}} as never;});
  await expect(resolveMovementAttempt(scope,a,"new",f.stored,f.io)).rejects.toThrow(/datos diferentes/);
  expect(readMovementAttempt(scope,f.stored)).toEqual(a);
  await expect(resolveMovementAttempt(scope,a,"retry",f.stored,f.io)).rejects.toThrow(/datos diferentes/);
  expect(f.insert).toHaveBeenCalledTimes(1);
 });
 it("clears a definite initial rejection but not a rejection after an uncertain attempt",async()=>{
  const f=fixture(),a=attempt();f.insert.mockResolvedValueOnce({error:{code:"22023",message:"rechazado"}} as never);
  await expect(resolveMovementAttempt(scope,a,"new",f.stored,f.io)).rejects.toThrow("rechazado");
  expect(readMovementAttempt(scope,f.stored)).toBeNull();
  f.insert.mockRejectedValueOnce(Error("timeout"));
  await expect(resolveMovementAttempt(scope,a,"new",f.stored,f.io)).rejects.toThrow(/No se pudo confirmar/);
  f.insert.mockResolvedValueOnce({error:{code:"22023",message:"rechazado posterior"}} as never);
  await expect(resolveMovementAttempt(scope,a,"retry",f.stored,f.io)).rejects.toThrow(/No se pudo confirmar/);
  expect(readMovementAttempt(scope,f.stored)).toEqual(a);
 });
 it("fails closed on blocked storage and refuses corrupt or cross-scope markers",async()=>{
  const f=fixture(),a=attempt(),blocked={...f.stored,setItem:()=>{throw Error("blocked");}};
  await expect(resolveMovementAttempt(scope,a,"new",blocked,f.io)).rejects.toThrow("blocked");
  expect(f.insert).not.toHaveBeenCalled();
  const another={...scope,userId:otherId};f.stored.setItem(movementAttemptKey(another),JSON.stringify(a));
  expect(()=>readMovementAttempt(another,f.stored)).toThrow(/No se pudo verificar/);
  f.stored.setItem(movementAttemptKey(scope),'{"version":1}');
  expect(()=>readMovementAttempt(scope,f.stored)).toThrow(/No se pudo verificar/);
 });
});
