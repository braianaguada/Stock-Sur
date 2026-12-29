import type { SupplierPurchaseOrderLine } from "@/features/purchase-orders/types";
import { remaining, type ReceiptItem } from "@/features/purchase-orders/receipts";
import type { IntakeReviewRow } from "./intake-api";
import { parseReceiptArithmetic, type SourceLine } from "./intake-ocr";

export type DraftRow={id:string;orderLineId:string|null;label:string;code:string;description:string;page:number|null;
 included:boolean;item:ReceiptItem|null;isNew:boolean;newName:string;newUnit:string;newSku:string;newCategory:string;
 quantity:string;factor:string;currency:"ARS"|"USD";cost:string;rate:string;unknownConfirmed:boolean;verified:boolean;saveAlias:boolean;sourceHint:string;};
export const emptyDraft=(label="Producto manual",orderLineId:string|null=null):DraftRow=>({
 id:crypto.randomUUID(),orderLineId,label,code:"",description:"",page:null,included:orderLineId===null,item:null,isNew:false,newName:"",newUnit:"",newSku:"",newCategory:"",
 quantity:"",factor:"1",currency:"ARS",cost:"",rate:"1",unknownConfirmed:false,verified:false,saveAlias:false,sourceHint:"",
});
const num=(value:string)=>value.trim()!==""&&Number.isFinite(Number(value))?Number(value):null;
const canonical=(value:string)=>value.trim().toLocaleLowerCase("es").replace(/[^\p{L}\p{N}_-]/gu,"");
export function orderIntakeDrafts(orderLines:SupplierPurchaseOrderLine[],source:SourceLine[]):DraftRow[]{
 return orderLines.filter(line=>remaining(line)>0).map(line=>{
  const code=line.supplier_code_snapshot??"",key=canonical(code);
  const matches=key?source.filter(row=>row.text.split(/\s+/).some(token=>canonical(token)===key)):[];
  const found=matches.length===1?matches[0]:null;
  const parsed=found?parseReceiptArithmetic(found.text):null;
  const good=!!parsed&&Number.isInteger(parsed.quantity)&&parsed.quantity<=remaining(line);
  return {...emptyDraft(line.product_name_snapshot,line.id), code,description:line.raw_description_snapshot||line.product_name_snapshot,currency:line.currency,
   page:found?.page??null,included:!!good,quantity:good?String(parsed!.quantity):"",cost:good?String(parsed!.unitCost):"",rate:line.currency==="ARS"?"1":"",
   sourceHint:found?.text??(matches.length>1?"Código repetido en el comprobante; confirmar cantidad manualmente.":"")};
 });
}
export function directIntakeDrafts(source:SourceLine[]):DraftRow[]{
 const rows=source.map(line=>({line,parsed:parseReceiptArithmetic(line.text)})).filter(x=>x.parsed!==null).slice(0,500).map(({line,parsed})=>({
  ...emptyDraft(parsed!.description),label:parsed!.description,description:parsed!.description,code:parsed!.supplierCode??"",page:line.page,quantity:String(parsed!.quantity),cost:String(parsed!.unitCost),sourceHint:line.text,
 }));
 return rows.length?rows:[emptyDraft()];
}
export function fromReview(row:IntakeReviewRow):DraftRow{
 return {...emptyDraft(row.description,row.order_line_id??null),id:row.source_line_id,description:row.description,code:row.supplier_code??"",page:row.source_page??null,
  included:true,item:row.item_id&&row.sku&&row.stock_unit?{id:row.item_id,name:row.description,sku:row.sku,unit:row.stock_unit}:null,
  isNew:!!row.new_item,newName:row.new_item?.name??"",newUnit:row.new_item?.unit??"",newSku:row.new_item?.sku??"",newCategory:row.new_item?.category??"",
  quantity:row.quantity==null?"":String(row.quantity),factor:row.conversion_factor==null?"":String(row.conversion_factor),currency:row.currency,
  cost:row.net_cost_per_order_unit==null?"":String(row.net_cost_per_order_unit),rate:row.exchange_rate==null?"":String(row.exchange_rate),
  unknownConfirmed:row.unknown_confirmed??false,verified:row.verified,saveAlias:row.save_alias??false};
}
export function toReview(row:DraftRow):IntakeReviewRow{
 return {source_line_id:row.id,order_line_id:row.orderLineId,item_id:row.isNew?null:row.item?.id??null,
  new_item:row.isNew?{name:row.newName.trim(),unit:row.newUnit,sku:row.newSku.trim(),category:row.newCategory.trim()||null}:null,
  supplier_code:row.code.trim()||null,description:row.description.trim(),quantity:num(row.quantity),conversion_factor:num(row.factor),
  stock_unit:row.isNew?row.newUnit:row.item?.unit??null,sku:row.isNew?row.newSku:row.item?.sku??null,currency:row.currency,
  net_cost_per_order_unit:row.unknownConfirmed?null:num(row.cost),exchange_rate:row.currency==="ARS"?1:num(row.rate),
  source_page:row.page,verified:row.verified,save_alias:row.saveAlias,unknown_confirmed:row.unknownConfirmed};
}
export function validateIntakeRow(row:DraftRow,orderLines?:SupplierPurchaseOrderLine[]):string|null{
 const p=toReview(row),q=p.quantity,f=p.conversion_factor;
 if(!p.description)return "Falta descripción";
 if(q===null||q<=0||f===null||f<=0)return "Confirmá cantidad y conversión";
 if(orderLines){const line=orderLines.find(l=>l.id===row.orderLineId);if(!line||!Number.isInteger(q)||q>remaining(line)||line.currency!==p.currency)return "Revisá el saldo y moneda de la orden";}
 if(row.isNew){if(!p.new_item?.name||!p.new_item.unit||p.new_item.sku&&!/^\d+$/.test(p.new_item.sku))return "Completá nombre, unidad y SKU (opcional)";}
 else if(!row.item)return "Vinculá un producto";
 if(!p.stock_unit)return "Confirmá la unidad";
 const qty=q*f;if(Math.abs(qty-Number(qty.toFixed(3)))>1e-7||p.stock_unit==="un"&&!Number.isInteger(qty))return "La unidad no admite esa cantidad";
 if(!p.unknown_confirmed&&(p.net_cost_per_order_unit===null||p.net_cost_per_order_unit<0))return "Confirmá costo o marcá sin costo";
 if(p.currency==="USD"&&p.net_cost_per_order_unit!==null&&(p.exchange_rate===null||p.exchange_rate<=0))return "Confirmá el tipo de cambio";
 return null;
}
