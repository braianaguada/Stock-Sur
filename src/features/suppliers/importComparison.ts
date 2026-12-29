import type { CatalogLine,ExtractionReviewLine } from "./types";
type Offer=Pick<CatalogLine,"supplier_code"|"raw_description"|"product_name"|"presentation_raw"|"package_quantity"|"content_value"|"content_unit"|"currency"|"tax_treatment"|"cost">;
const norm=(value:unknown)=>String(value??"").trim().toLocaleLowerCase("es").replace(/\s+/g," ");
const baseIdentity=(line:Offer)=>norm(line.supplier_code)||norm(line.product_name??line.raw_description);
const identity=(line:Offer)=>JSON.stringify([baseIdentity(line),norm(line.presentation_raw),line.package_quantity??null,line.content_value??null,line.content_unit??null]);
type Comparison={kind:"CONFLICT"|"NO_HISTORY"|"NEW"|"NOT_COMPARABLE"|"UNCHANGED"|"UPDATED";previous:number|null;variation:number|null};
export function compareSupplierRows(lines:ExtractionReviewLine[],previous:Offer[]|null){
 const old=new Map<string,Offer[]>(),current=new Map<string,number>(),oldBase=new Set<string>();for(const line of previous??[]){oldBase.add(baseIdentity(line));const key=identity(line);old.set(key,[...(old.get(key)??[]),line]);}for(const line of lines){const key=identity(line);current.set(key,(current.get(key)??0)+1);}
 const result=new Map<string,Comparison>();
 for(const line of lines){const key=identity(line),prior=old.get(key)??[];let value:Comparison;
 if((current.get(key)??0)>1)value={kind:"CONFLICT",previous:null,variation:null};
 else if(prior.length>1)value={kind:"NOT_COMPARABLE",previous:null,variation:null};
 else if(previous===null)value={kind:"NO_HISTORY",previous:null,variation:null};
 else if(!prior.length)value={kind:oldBase.has(baseIdentity(line))?"NOT_COMPARABLE":"NEW",previous:null,variation:null};
 else {const match=prior[0];if(match.currency!==line.currency||match.tax_treatment!==line.tax_treatment||match.tax_treatment==="UNKNOWN"||line.tax_treatment==="UNKNOWN"||!Number.isFinite(match.cost)||match.cost<=0)value={kind:"NOT_COMPARABLE",previous:null,variation:null};
 else value={kind:match.cost===line.cost?"UNCHANGED":"UPDATED",previous:match.cost,variation:(line.cost-match.cost)/match.cost*100};}
 result.set(line.id,value);}
 return result;
}
