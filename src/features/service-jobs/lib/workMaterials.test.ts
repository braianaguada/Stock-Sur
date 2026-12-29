import { describe, expect, it } from "vitest";
import { fetchAllWorkMaterialRows, formatMaterialQuantity, summarizeWorkMaterials, type WorkMaterialRow } from "./workMaterials";
const row: WorkMaterialRow = {job_id:"j1",job_title:"Trabajo",service_id:"s1",service_title:"Instalación",document_id:"doc1",document_number:184,point_of_sale:1,document_status:"EMITIDO",technician_id:"t1",line_id:"l1",item_id:"i1",description:"Caño",unit:"m",delivered:15,returned:5,consumed:6,pending:4,unit_cost:200};
describe("work material control",()=>{
  it("paginates 1,203 material lines without rendering a partial total",async()=>{
    const rows=Array.from({length:1203},(_,i)=>({...row,line_id:String(i),document_id:"doc"}));
    const calls:string[]=[];
    const all=await fetchAllWorkMaterialRows(async(cursor,size)=>{
      const start=cursor?Number(cursor.lineId)+1:0;calls.push(String(start));
      return rows.slice(start,start+size);
    });
    expect(calls).toEqual(["0","500","1000"]);
    expect(summarizeWorkMaterials(all).pendingLines).toBe(1203);
  });
  it("fails the aggregate if a later page errors",async()=>{
    const page=Array.from({length:500},(_,i)=>({...row,line_id:String(i)}));
    await expect(fetchAllWorkMaterialRows(async cursor=>{if(cursor)throw new Error("offline");return page})).rejects.toThrow("offline");
  });
  it("counts only real issued withdrawals and explicitly confirmed consumption",()=>{
    const report=summarizeWorkMaterials([row,{...row,line_id:"l2",item_id:"i2",consumed:0,pending:10},{...row,document_id:"d2",document_status:"BORRADOR",line_id:"l3"},{...row,document_id:"d3",document_status:"ANULADO",line_id:"l4"}]);
    expect(report).toEqual({withdrawals:1,drafts:1,lines:2,pendingLines:2,confirmedCost:1200});
  });
  it("retains unknown costs, never imputes zero",()=>expect(summarizeWorkMaterials([{...row,unit_cost:null}]).confirmedCost).toBeNull());
  it("preserves fractions and unit labels",()=>expect(formatMaterialQuantity(1.125,"m")).toBe("1,125 m"));
});
