import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CashExpenseFormState } from "../types";
import { cashExpenseAttemptKey, exactExpenseReceipt, makeExpenseAttempt, readExpenseAttempt, resolveExpenseAttempt, type ExpenseAttempt, type ExpenseAttemptScope } from "./expense-attempt";
import { parseCashExpenseAmount } from "../utils";

const id = (n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const scope:ExpenseAttemptScope={companyId:id(1),userId:id(2),contextId:"direct"};
const form:CashExpenseFormState={businessDate:"2026-12-30",category:"INSUMOS",description:" Bolsas QA ",amount:"1.250,50",expenseKind:"CAJA",hasReceipt:true,receiptReference:" T-10 ",notes:" Nota "};
const attempt = () => makeExpenseAttempt(scope,form,id(3));
const receipt=(a:ExpenseAttempt,status="REGISTERED")=>({operation_id:a.operationId,company_id:a.companyId,actor_id:a.userId,expense_id:id(5),request_payload:a.payload,status});
const network={message:"QA response lost"};
beforeEach(()=>localStorage.clear());

describe("cash expense attempts",()=>{
  it("normalizes Argentine decimals exactly and rejects ambiguous invalid money",()=>{
    expect(parseCashExpenseAmount("1.250,50")).toBe(1250.5);
    expect(parseCashExpenseAmount("1250.50")).toBe(1250.5);
    expect(parseCashExpenseAmount("1250,50")).toBe(1250.5);
    expect(parseCashExpenseAmount("1e3")).toBeNaN();
    expect(parseCashExpenseAmount("25,123")).toBeNaN();
    expect(()=>makeExpenseAttempt(scope,{...form,amount:"0"},id(4))).toThrow();
    expect(attempt().payload).toMatchObject({amount_total:1250.5,description:"Bolsas QA",receipt_reference:"T-10",notes:"Nota"});
  });
  it("commits once even if write and verification replies are both lost, recovers after F5 without write",async()=>{
    let stored:unknown=null;
    const port={register:vi.fn(async (a:ExpenseAttempt)=>{stored=receipt(a);return {data:null,error:network}}),verify:vi.fn(async()=>({data:null,error:network}))};
    const a=attempt();
    await expect(resolveExpenseAttempt(scope,a,"new",localStorage,port)).rejects.toThrow(/comprobar/);
    const restored=readExpenseAttempt(scope);
    expect(restored).toEqual(a);
    port.verify.mockResolvedValue({data:stored,error:null});
    await expect(resolveExpenseAttempt(scope,restored!,"verify",localStorage,port)).resolves.toEqual({expenseId:id(5),status:"REGISTERED"});
    expect(port.register).toHaveBeenCalledTimes(1);
    expect(readExpenseAttempt(scope)).toBeNull();
  });
  it("retries the same UUID and fingerprint only after verification says absent",async()=>{
    let stored:unknown=null;
    const port={register:vi.fn(async(a:ExpenseAttempt)=>{stored=receipt(a);return {data:stored,error:null}}),verify:vi.fn(async()=>({data:stored,error:null}))};
    port.register.mockResolvedValueOnce({data:null,error:network});
    const a=attempt();
    await expect(resolveExpenseAttempt(scope,a,"new",localStorage,port)).rejects.toThrow(/mismo identificador/);
    await expect(resolveExpenseAttempt(scope,a,"verify",localStorage,port)).rejects.toThrow(/no aparece/);
    expect(port.register).toHaveBeenCalledTimes(1);
    const restored=readExpenseAttempt(scope)!;
    await expect(resolveExpenseAttempt(scope,restored,"retry",localStorage,port)).resolves.toMatchObject({status:"REGISTERED"});
    expect(port.register).toHaveBeenCalledTimes(2);
    expect(port.register.mock.calls[1][0]).toEqual(port.register.mock.calls[0][0]);
    expect(readExpenseAttempt(scope)).toBeNull();
  });
  it("does not allow a second attempt or altered form while a prior outcome is unknown",async()=>{
    const port={register:vi.fn(async()=>({data:null,error:network})),verify:vi.fn(async()=>({data:null,error:network}))};
    const a=attempt();
    await expect(resolveExpenseAttempt(scope,a,"new",localStorage,port)).rejects.toThrow();
    await expect(resolveExpenseAttempt(scope,makeExpenseAttempt(scope,{...form,amount:"100"},id(4)),"new",localStorage,port)).rejects.toThrow(/pendiente/);
    expect(port.register).toHaveBeenCalledTimes(1);
    expect(readExpenseAttempt({...scope,companyId:id(8)})).toBeNull();
    expect(readExpenseAttempt({...scope,userId:id(9)})).toBeNull();
    expect(readExpenseAttempt({...scope,contextId:"impersonated"})).toBeNull();
  });
  it("rejects missing or mismatching readbacks rather than trusting a successful write status",async()=>{
    const a=attempt();
    const invalid={...receipt(a),request_payload:{...a.payload,receipt_reference:"T-OTHER"}};
    const port={register:vi.fn(async()=>({data:receipt(a),error:null})),verify:vi.fn(async()=>({data:invalid,error:null}))};
    await expect(resolveExpenseAttempt(scope,a,"new",localStorage,port)).rejects.toThrow(/no coincide/);
    expect(readExpenseAttempt(scope)).toEqual(a);
    expect(()=>exactExpenseReceipt({...receipt(a),actor_id:id(7)},a)).toThrow(/no coincide/);
    expect(()=>exactExpenseReceipt({...receipt(a),expense_id:null},a)).toThrow(/no coincide/);
  });
  it("does not resubmit already cancelled or removed historical expenses",async()=>{
    const a=attempt();
    const port={register:vi.fn(async()=>({data:null,error:network})),verify:vi.fn(async()=>({data:null,error:network}))};
    await expect(resolveExpenseAttempt(scope,a,"new",localStorage,port)).rejects.toThrow();
    port.verify.mockResolvedValueOnce({data:receipt(a,"CANCELLED"),error:null});
    await expect(resolveExpenseAttempt(scope,a,"retry",localStorage,port)).resolves.toMatchObject({status:"CANCELLED"});
    expect(port.register).toHaveBeenCalledTimes(1);
    expect(exactExpenseReceipt(receipt(a,"MISSING"),a).status).toBe("MISSING");
  });
  it("initial definite rejection releases the marker, but later rejection retains an uncertain attempt",async()=>{
    const a=attempt();
    const port={register:vi.fn(async()=>({data:null,error:{code:"PGRST202",message:"Function not found"}})),verify:vi.fn(async()=>({data:null,error:null}))};
    await expect(resolveExpenseAttempt(scope,a,"new",localStorage,port)).rejects.toThrow(/no está disponible/);
    expect(readExpenseAttempt(scope)).toBeNull();
    port.register.mockResolvedValueOnce({data:null,error:{code:"503",message:"Lost"}});
    await expect(resolveExpenseAttempt(scope,a,"new",localStorage,port)).rejects.toThrow(/mismo identificador/);
    await expect(resolveExpenseAttempt(scope,a,"retry",localStorage,port)).rejects.toThrow(/mismo identificador/);
    expect(readExpenseAttempt(scope)).toEqual(a);
  });
  it("never sends a write when persistence fails or the marker is corrupted",async()=>{
    const port={register:vi.fn(async()=>({data:null,error:null})),verify:vi.fn(async()=>({data:null,error:null}))};
    const storage={getItem:()=>null,setItem:()=>{throw new Error("quota")},removeItem:()=>{}};
    await expect(resolveExpenseAttempt(scope,attempt(),"new",storage,port)).rejects.toThrow("quota");
    localStorage.setItem(cashExpenseAttemptKey(scope),"{bad");
    await expect(resolveExpenseAttempt(scope,attempt(),"new",localStorage,port)).rejects.toThrow(/no se pudo verificar/i);
    expect(port.register).not.toHaveBeenCalled();
  });
});
