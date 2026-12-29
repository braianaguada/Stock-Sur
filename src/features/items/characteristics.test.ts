import {describe,expect,it} from "vitest";
import {categoryTemplates,suggestProductCharacteristics,suggestProductName,normalizedCharacteristicRows,type ProductCharacteristic} from "./characteristics";
import {buildItemDisplayName,buildItemDisplayMeta} from "@/lib/item-display";
import {matchesNaturalItemSearch} from "./search";
const get=(name:string)=>suggestProductCharacteristics({name});
describe("reviewable product characteristics",()=>{
 it("extracts only grounded PVC, POE, R410A, BTU/h, voltage and fractions",()=>{
  const text='Manguera PVC 3/8" | Refrigerante R410A | POE | 12000 BTU/h | 220 V';
  const rows=get(text);
  expect(rows.map(x=>[x.characteristic.key,x.characteristic.value,x.characteristic.unit])).toEqual(expect.arrayContaining([
   ["material","PVC",null],["refrigerante","R410A",null],["tipo_aceite","POE",null],["diametro","3/8","pulg"],["capacidad","12000","BTU/h"],["tension","220","V"],
  ]));
  expect(rows.every(x=>text.includes(x.evidence))).toBe(true);
 });
 it("keeps ambiguous R codes and unitless 3/8 as review, not invented specifications",()=>{
  expect(get("Gas R-410A 3/8")).toEqual(expect.arrayContaining([expect.objectContaining({status:"review",characteristic:expect.objectContaining({value:"R-410A"})}),expect.objectContaining({status:"review",characteristic:expect.objectContaining({value:"3/8",unit:null})})]));
  expect(get("Gas R410")).toEqual([expect.objectContaining({status:"review",characteristic:expect.objectContaining({value:"R410"})})]);
  expect(get("Producto desconocido 000123")).toEqual([]);
 });
 it("marks conflicting voltage values for human review",()=>{
  const rows=get("Motor 110 V / 220 V").filter(x=>x.characteristic.key==="tension");
  expect(rows).toHaveLength(2);expect(rows.every(x=>x.status==="review")).toBe(true);
 });
 it("normalizes positive glossary words only and keeps SKU, models and acronyms exact",()=>{
  expect(suggestProductName("  mAnGuErA   CRISTAL PVC 3/8 00042 X20  ").suggested).toBe("Manguera cristal PVC 3/8 00042 X20");
  expect(suggestProductName("MARCA R-410A POE 000").suggested).toBe("MARCA R-410A POE 000");
  expect(categoryTemplates("Mangueras y conexiones").map(x=>x.key)).toContain("espesor");
 });
 it("distinguishes nullable historical fields and a reviewed empty canonical list",()=>{
  const item={name:"Manguera",sku:"00042",attributes:"Antiguo | PVC"};
  expect(normalizedCharacteristicRows(null)).toBeNull();
  expect(normalizedCharacteristicRows([])).toEqual([]);
  expect(buildItemDisplayName({...item,characteristics_v2:null})).toBe("Manguera - Antiguo | PVC");
  expect(buildItemDisplayName({...item,characteristics_v2:[]})).toBe("Manguera");
  expect(buildItemDisplayMeta({...item,characteristics_v2:[]})).toBe("00042");
 });
 it("filters noncommercial canonical data and avoids repeating exact values in a name",()=>{
  const rows: ProductCharacteristic[]=[
   {key:"material",label:"Material",value:"PVC",unit:null,commercial:true,order:10},
   {key:"diametro",label:"Diámetro",value:"3/8",unit:"pulg",commercial:true,order:20},
   {key:"interno",label:"Interno",value:"SECRETO-TEST",unit:null,commercial:false,order:30},
  ];
  const item={id:"1",name:"Manguera PVC",attributes:"descripción vieja",characteristics_v2:rows};
  expect(buildItemDisplayName(item)).toBe("Manguera PVC · Diámetro: 3/8 pulg");
  expect(matchesNaturalItemSearch(item,"diámetro 3/8")).toBe(true);
  expect(matchesNaturalItemSearch(item,"SECRETO-TEST")).toBe(false);
  expect(()=>normalizedCharacteristicRows([rows[0],rows[0]])).toThrow();
  expect(()=>normalizedCharacteristicRows([{...rows[0],value:123}])).toThrow();
 });
});

