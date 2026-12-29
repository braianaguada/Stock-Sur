
import type { CatalogLine } from "./types";
const exact=(value:string)=>value.normalize("NFKC").trim().replace(/\s+/g," ").toLocaleLowerCase("es-AR");

/** An imported offer price only has historical meaning when its commercial
 * presentation, supplier code, currency and base fiscal haven't changed. */
function identity(line: CatalogLine) {
  if (!line.supplier_code?.trim()) return null;
  return JSON.stringify([
    line.supplier_code.trim().toLocaleUpperCase("es-AR"),
    exact(line.raw_description),
    exact(line.presentation_raw ?? ""),
    line.package_quantity??null,line.content_value??null,line.content_unit??null,
    line.currency,line.tax_treatment,
  ]);
}
export function previousComparableOffers(current: CatalogLine[], old: CatalogLine[]) {
  const byKey=new Map<string,CatalogLine[]>();
  const currentCounts=new Map<string,number>();
  for(const line of current){const key=identity(line);if(key)currentCounts.set(key,(currentCounts.get(key)??0)+1);}
  for(const line of old){const key=identity(line);if(key)byKey.set(key,[...(byKey.get(key)??[]),line]);}
  const result=new Map<string,{cost:number;change:number}>();
  for(const line of current) {
    const key=identity(line);
    if(!key||currentCounts.get(key)!==1||line.tax_treatment==="UNKNOWN")continue;
    const matches=byKey.get(key);
    const prior=matches?.length===1?matches[0]:null;
    if(!prior||!Number.isFinite(prior.cost)||prior.cost<=0||!Number.isFinite(line.cost)||line.cost<=0)continue;
    result.set(line.id,{cost:prior.cost,change:(line.cost/prior.cost-1)*100});
  }
  return result;
}
