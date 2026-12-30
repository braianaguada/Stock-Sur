import { beforeEach, describe, expect, it } from "vitest";
import { buildComboUpsertPayload } from "./buildComboUpsertPayload";
import { clearComboCreate, comboCreateStorageKey, parseComboCreateResult, persistComboCreate, recoverComboCreate, restoreComboCreateForm } from "./comboCreateAttempt";
const payload = buildComboUpsertPayload({companyId:"company-a",comboId:null,name:" Kit ",description:" Desc ",isActive:true,lines:[{item_id:"item-1",quantity:2,line_order:1,notes:"nota"}],expectedUpdatedAt:null,expectedLineIds:[]});
describe("combo creation attempt",()=>{
  beforeEach(()=>localStorage.clear());
  it("persists exact immutable payload, scoped to actor and company",()=>{
    const a=persistComboCreate(payload,"actor-a");
    expect(recoverComboCreate("company-a","actor-a")).toEqual({attempt:a,broken:false});
    expect(recoverComboCreate("company-b","actor-a").attempt).toBeNull();
    expect(recoverComboCreate("company-a","actor-b").attempt).toBeNull();
    expect(restoreComboCreateForm(a)).toMatchObject({name:"Kit",description:"Desc",lines:[{item_id:"item-1",quantity:2,notes:"nota"}]});
    expect(()=>persistComboCreate(payload,"actor-a")).toThrow(/pendiente/);
    clearComboCreate(a);
    expect(recoverComboCreate("company-a","actor-a").attempt).toBeNull();
  });
  it("rejects corrupt storage and uncertain server responses",()=>{
    localStorage.setItem(comboCreateStorageKey("company-a","actor-a"),"{ malformed");
    expect(recoverComboCreate("company-a","actor-a").broken).toBe(true);
    expect(()=>persistComboCreate(payload,"actor-a")).toThrow();
    expect(()=>parseComboCreateResult({state:"CREATED",comboId:null})).toThrow();
    expect(parseComboCreateResult({state:"CANCELLED",comboId:null})).toEqual({state:"CANCELLED",comboId:null});
  });
});
