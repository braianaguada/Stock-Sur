import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { useCashMutations } from "./useCashMutations";
import type { RemitoOption, CashSaleFormState } from "../types";

const mocks=vi.hoisted(()=>({rpc:vi.fn(),from:vi.fn(),register:vi.fn(),toast:vi.fn()}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc:mocks.rpc,from:mocks.from}}));
vi.mock("../api/registerCashSaleFromRemito",()=>({registerCashSaleFromRemito:mocks.register}));
const doc:RemitoOption={id:"return-id",doc_type:"REMITO_DEVOLUCION",customer_id:"c",customer_name:"Cliente",point_of_sale:7,document_number:34,issue_date:"2026-12-27",created_at:"2026-12-27T12:00:00Z",status:"EMITIDO",total:100,origin_document_id:"origin",source_document_number_snapshot:"0007-00000033",technician_id:null,external_invoice_number:null,external_invoice_status:null};
const form:CashSaleFormState={amount:"100",paymentMethod:"SERVICIOS_REMITO",receiptKind:"REMITO_DEVOLUCION",customerId:"__none__",selectedRemitoId:doc.id,receiptReference:"",notes:""};
function setup(){
 const client=new QueryClient({defaultOptions:{mutations:{retry:false}}});
 const wrapper=({children}:{children:ReactNode})=><QueryClientProvider client={client}>{children}</QueryClientProvider>;
 return renderHook(()=>useCashMutations({currentCompanyId:"co",businessDate:"2026-12-27",customers:[],remitos:[doc,{...doc,id:"sale-id",doc_type:"REMITO"},{...doc,id:"internal-id",doc_type:"REMITO",customer_kind:"INTERNO"},{...doc,id:"invoice-id",doc_type:"REMITO",external_invoice_status:"ACTIVE",external_invoice_number:"0007-00123456"}],usedReceiptReferences:new Set(),closure:null,closureError:null,closeNotes:"",refreshCash:vi.fn().mockResolvedValue(undefined),toast:mocks.toast,onCreateSaleSuccess:vi.fn(),onCreateExpenseSuccess:vi.fn(),onAttachReceiptSuccess:vi.fn()}),{wrapper});
}
describe("Caja return entry guard",()=>{
 beforeEach(()=>{vi.clearAllMocks();mocks.register.mockResolvedValue({});});
 it("blocks legacy refund and forged ordinary sale kinds targeting return before any write",async()=>{
  const {result}=setup();
  for(const receiptKind of ["REMITO_DEVOLUCION","REMITO","FACTURA"] as const){
   await expect(result.current.createSaleMutation.mutateAsync({...form,receiptKind})).rejects.toThrow(/devolución/i);
  }
  expect(mocks.rpc).not.toHaveBeenCalled();expect(mocks.from).not.toHaveBeenCalled();expect(mocks.register).not.toHaveBeenCalled();
 });
 it("rejects a stale or forged internal remito before sale/receipt write",async()=>{
   const {result}=setup();
   await expect(result.current.createSaleMutation.mutateAsync({...form,receiptKind:"REMITO",selectedRemitoId:"internal-id",paymentMethod:"EFECTIVO_REMITO"})).rejects.toThrow(/interno/);
   await expect(result.current.attachReceiptMutation.mutateAsync({selectedSale:{id:"sale"} as never,pendingReceiptKind:"REMITO",pendingRemitoId:"internal-id",pendingReceiptReference:""})).rejects.toThrow(/venta comercial/);
   expect(mocks.register).not.toHaveBeenCalled();expect(mocks.rpc).not.toHaveBeenCalled();
 });
 it("preserves normal remito and invoice registration",async()=>{
  const {result}=setup();
  await expect(result.current.createSaleMutation.mutateAsync({...form,receiptKind:"REMITO",selectedRemitoId:"sale-id",paymentMethod:"EFECTIVO_REMITO"})).resolves.toBe("REMITO");
  await expect(result.current.createSaleMutation.mutateAsync({...form,receiptKind:"FACTURA",selectedRemitoId:"invoice-id",paymentMethod:"EFECTIVO_FACTURABLE"})).resolves.toBe("FACTURA");
  expect(mocks.register).toHaveBeenCalledTimes(2);
  expect(mocks.register).toHaveBeenCalledWith({companyId:"co",documentId:"sale-id",paymentMethod:"EFECTIVO_REMITO"});
  expect(mocks.register).toHaveBeenCalledWith({companyId:"co",documentId:"invoice-id",paymentMethod:"EFECTIVO_FACTURABLE"});
 });
});
