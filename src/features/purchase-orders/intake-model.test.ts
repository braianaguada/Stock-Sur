import { describe,expect,it } from "vitest";
import { directIntakeDrafts,emptyDraft,fromReview,orderIntakeDrafts,toReview,validateIntakeRow } from "./intake-model";
import { suggestReceiptHeader } from "./intake-ocr";
import type {SupplierPurchaseOrderLine} from "./types";

const order={id:"line1",supplier_code_snapshot:"QA001",product_name_snapshot:"Manguera",raw_description_snapshot:"Rollo de 100 m",quantity:9,received_quantity:5,currency:"ARS",unit_cost:10000} as SupplierPurchaseOrderLine;
const product={id:"item1",sku:"10001",name:"Manguera",unit:"m"};
describe("purchase intake review",()=>{
 it("suggests exact order code and limited remainder, never marks verified",()=>{
  const [row]=orderIntakeDrafts([order],[{page:1,text:"QA001 Manguera 4 1200 4800"}]);
  expect(row).toMatchObject({quantity:"4",cost:"1200",verified:false,included:true});
  expect(orderIntakeDrafts([order],[{page:1,text:"QA001 Manguera 5 1200 6000"}])[0].included).toBe(false);
  expect(orderIntakeDrafts([order],[{page:1,text:"QA001 Manguera 4 1200 4800"},{page:2,text:"QA001 Manguera 1 1200 1200"}])[0].included).toBe(false);
 });
 it("requires explicit unknown confirmation, distinguishes zero, preserves review roundtrip",()=>{
  let row={...emptyDraft(),item:product,description:"Manguera",quantity:"4",factor:"100"};
  expect(validateIntakeRow(row)).toBe("Confirmá costo o marcá sin costo");
  row={...row,unknownConfirmed:true,verified:true};expect(validateIntakeRow(row)).toBeNull();
  const payload=toReview(row);expect(payload.net_cost_per_order_unit).toBeNull();expect(payload.unknown_confirmed).toBe(true);
  expect(fromReview(payload)).toMatchObject({unknownConfirmed:true,quantity:"4",factor:"100",verified:true});
  expect(toReview({...row,unknownConfirmed:false,cost:"0"}).net_cost_per_order_unit).toBe(0);
 });
 it("does not invent a catalog match from text or create a product implicitly",()=>{
  const [row]=directIntakeDrafts([{page:1,text:"QA001 Manguera 4 1200 4800"}]);
  expect(row.item).toBeNull();expect(row.verified).toBe(false);expect(validateIntakeRow(row)).not.toBeNull();
 });
 it("suggests only unambiguous dates, types and receipt numbers",()=>{
  expect(suggestReceiptHeader([{page:1,text:"REMITO NRO. 0001-00000567"},{page:1,text:"FECHA: 29/12/2026"}])).toEqual({documentType:"REMITO",documentNumber:"0001-00000567",documentDate:"2026-12-29"});
  expect(suggestReceiptHeader([{page:1,text:"FACTURA 0001-00000567"},{page:1,text:"REMITO 0001-00000568"},{page:1,text:"FECHA 31/02/2026"}])).toEqual({documentType:null,documentNumber:null,documentDate:null});
 });
});
