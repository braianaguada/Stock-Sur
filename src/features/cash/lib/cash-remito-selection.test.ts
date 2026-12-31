import { describe, expect, it } from "vitest";
import type { RemitoOption } from "../types";
import { chunkCashReferences, isCommercialCashRemito, isCommercialCashReturn, matchingCashReferences } from "./cash-remito-selection";
const doc:RemitoOption={id:"r",doc_type:"REMITO",customer_kind:"EMPRESA",customer_id:"c",customer_name:"QA",point_of_sale:7,document_number:99,issue_date:"2026-12-30",created_at:"2026-12-30",status:"EMITIDO",total:100,origin_document_id:null,source_document_number_snapshot:null,technician_id:null,external_invoice_number:null,external_invoice_status:null};
describe("commercial remito selectors",()=>{
  it("excludes internal withdrawals, zero-value and legacy technician-without-customer rows but keeps commercial technician sales",()=>{
    expect(isCommercialCashRemito({...doc,customer_kind:"INTERNO"})).toBe(false);
    expect(isCommercialCashRemito({...doc,internal_remito_type:"MATERIALES_TRABAJO"})).toBe(false);
    expect(isCommercialCashRemito({...doc,customer_id:null,technician_id:"tech"})).toBe(false);
    expect(isCommercialCashRemito({...doc,technician_id:"tech"})).toBe(true);
    expect(isCommercialCashRemito({...doc,total:0})).toBe(false);
    expect(isCommercialCashRemito({...doc,status:"BORRADOR"})).toBe(false);
    expect(isCommercialCashReturn({...doc,doc_type:"REMITO_DEVOLUCION",customer_kind:"INTERNO"})).toBe(false);
    expect(isCommercialCashReturn({...doc,doc_type:"REMITO_DEVOLUCION"})).toBe(true);
  });
  it("limits exact cross-day reference lookup to commercial candidates and deduplicates buckets",()=>{
    const result=matchingCashReferences([doc,{...doc,id:"i",external_invoice_number:"0007-00000600"},{...doc,id:"bad",customer_kind:"INTERNO",document_number:200},doc]);
    expect(result).toEqual({ids:["i","r"],references:["0007-00000099","0007-00000600"]});
    expect(chunkCashReferences(Array.from({length:95},(_,n)=>String(n))).map(x=>x.length)).toEqual([40,40,15]);
    expect(chunkCashReferences([])).toEqual([]);
  });
});
