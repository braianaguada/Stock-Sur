// Canonical fields remain strings: measurements, exact codes and meaningful leading zeros
// are never coerced to numbers; only explicit values are suggested.
export type ProductCharacteristic = {
  key: string;
  label: string;
  value: string;
  unit: string | null;
  commercial: boolean;
  order: number;
};
export type CharacteristicTemplate = Pick<ProductCharacteristic, "key" | "label" | "commercial" | "order"> & { unit?: string | null };
export type CharacteristicSuggestion = {
  characteristic: ProductCharacteristic;
  evidence: string;
  status: "suggested" | "review";
};
export type CharacteristicSource = {
  name: string;
  attributes?: string | null;
  structured_attributes?: Record<string, string> | null;
  category?: string | null;
};
export type ProductNameSuggestion = { original: string; suggested: string; changed: boolean; reason: string };
const plain = (input: string) => input.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const t = (key: string,label: string,order: number,unit?: string): CharacteristicTemplate => ({key,label,order,unit: unit ?? null,commercial:true});
const templates = {
  material: t("material","Material",10), diameter: t("diametro","Diámetro",20),
  thickness: t("espesor","Espesor",30), length: t("largo","Largo",40), pressure: t("presion","Presión",50),
  refrigerant:t("refrigerante","Refrigerante",10), content:t("contenido","Contenido",20),
  oil:t("tipo_aceite","Tipo de aceite",10), viscosity:t("viscosidad","Viscosidad",20),
  capacity:t("capacidad","Capacidad",20), voltage:t("tension","Tensión",30),
  frequency:t("frecuencia","Frecuencia",40), power:t("potencia","Potencia",50),
  capacitance:t("capacitancia","Capacitancia",10), connection:t("conexion","Conexión",60),
};
export const CHARACTERISTIC_CATEGORY_OPTIONS = [
  {category:"Caños y mangueras",description:"caño tubo manguera cobre PVC cristal aislación diámetro espesor conexiones"},
  {category:"Refrigerantes",description:"gas refrigerante R410A R134A R32 garrafa contenido refrigeración"},
  {category:"Aceites",description:"aceite lubricante POE PAG mineral compresor viscosidad ISO VG"},
  {category:"Climatización",description:"aire acondicionado equipo split frío calor inverter BTU frigorías potencia"},
  {category:"Eléctricos",description:"capacitor motor ventilador contactor relay resistencia tensión voltaje amperes microfaradios"},
  {category:"Válvulas y conexiones",description:"válvula conector flare acople unión tuerca conexión rosca latón"},
] as const;
export function categoryTemplates(category: string | null | undefined): CharacteristicTemplate[] {
  const c = plain(category ?? "");
  const x = templates;
  if (/\b(aceite|lubricante|lubricacion|aceites)\b/.test(c)) return [x.oil,x.viscosity,x.content];
  if (/\b(refrigerante|refrigerantes|gas|gases)\b/.test(c)) return [x.refrigerant,x.content];
  if (/\b(capacitor|capacitores|electrico|electricos|electricidad|motor|motores|rele|contactores)\b/.test(c))
    return [x.capacitance,x.voltage,x.frequency,x.power];
  if (/\b(climatizacion|acondicionado|split|equipos|compresores)\b/.test(c)) return [x.refrigerant,x.capacity,x.voltage,x.frequency,x.power];
  if (/\b(cano|canos|caneria|tubo|tubos|manguera|mangueras|aislacion)\b/.test(c)) return [x.material,x.diameter,x.thickness,x.length,x.pressure];
  if (/\b(valvula|valvulas|conexion|conexiones|accesorios|acoples|fittings)\b/.test(c)) return [x.material,x.diameter,x.connection,x.pressure];
  return [x.material,x.diameter,x.capacity,x.voltage,x.connection];
}
const known = [
  ...Object.values(templates),
];
const labels: Record<string,string> = {
  material:"material", diametro:"diametro", medidas:"diametro", medida:"diametro", espesor:"espesor",
  largo:"largo", longitud:"largo", presion:"presion", refrigerante:"refrigerante", gas:"refrigerante",
  contenido:"contenido", "tipo de aceite":"tipo_aceite", aceite:"tipo_aceite", viscosidad:"viscosidad",
  capacidad:"capacidad", tension:"tension", voltaje:"tension", frecuencia:"frecuencia", potencia:"potencia",
  capacitancia:"capacitancia", conexion:"conexion", rosca:"conexion",
};
function customTemplate(label: string): CharacteristicTemplate | null {
  const normalized = plain(label);
  const key = labels[normalized] ?? normalized.replace(/[^a-z0-9]+/g,"_").replace(/^_+|_+$/g,"").slice(0,48);
  if (!key || !/^[a-z]/.test(key)) return null;
  return known.find(x=>x.key===key) ?? {...t(key,label.trim().slice(0,80),200),commercial:false};
}
const make = (template: CharacteristicTemplate, value: string, unit: string|null, evidence: string, status: CharacteristicSuggestion["status"] = "suggested"): CharacteristicSuggestion => ({
  characteristic:{key:template.key,label:template.label,value,unit,commercial:template.commercial,order:template.order},
  evidence,status,
});
export function suggestProductCharacteristics(source: CharacteristicSource): CharacteristicSuggestion[] {
  const result: CharacteristicSuggestion[] = [];
  const add = (candidate: CharacteristicSuggestion) => {
    const same=result.find(x=>x.characteristic.key===candidate.characteristic.key && plain(x.characteristic.value)===plain(candidate.characteristic.value) && x.characteristic.unit===candidate.characteristic.unit);
    if (same) return;
    result.push(candidate);
  };
  const text = [source.name,source.attributes ?? ""].join(" | ").slice(0,16000);
  const context = plain([source.category,source.name].filter(Boolean).join(" "));
  // Explicit key/value legacy pairs. Unknown keys are suggested for review, never inferred.
  const pairs = [
    ...Object.entries(source.structured_attributes ?? {}).filter((entry):entry is [string,string]=>typeof entry[1]==="string"),
    ...(source.attributes ?? "").split("|").flatMap(part=>{
      const match=part.match(/^\s*([^:]{1,80}):\s*(.+)$/);
      return match ? [[match[1],match[2]] as [string,string]] : [];
    }),
  ];
  for(const [label, raw] of pairs.slice(0,40)) {
    const template=customTemplate(label);
    const value=raw.trim().slice(0,180);
    if (template && value && !/^(?:null|nan|undefined|n\/a)$/i.test(value)) {
      add(make(template,value,null,label.trim()+": "+raw.trim(),known.some(k=>k.key===template.key)?"suggested":"review"));
    }
  }
  for (const match of text.matchAll(/\bR\s*[- ]?\s*\d{2,4}[A-Z]?\b/gi)) {
    const raw=match[0];
    // Do not consume a following one-letter unit (e.g. R32 V); canonical suffix is explicit only.
    const tight=raw.match(/^R\s*[- ]?\s*(\d{2,4})([A-Z])?$/i);
    if(tight) add(make(templates.refrigerant,raw,null,raw,(/^(?:R22|R32|R290|R600|R744|R717)$/i.test(raw)||/^R\d{2,4}[A-Z]$/i.test(raw))?"suggested":"review"));
  }
  for (const match of text.matchAll(/\b(PVC|PEAD|PTFE|ABS|cobre|aluminio|lat[oó]n|acero inoxidable|inox|goma)\b/gi)) {
    const value=/^(PVC|PEAD|PTFE|ABS)$/i.test(match[0])?match[0].toUpperCase():match[0].toLowerCase();
    add(make(templates.material,value,null,match[0]));
  }
  for(const match of text.matchAll(/\b(POE|PAG|PAO|mineral)\b/gi)) {
    // Mineral alone is ambiguous outside oil context; make it explicit review.
    add(make(templates.oil,match[0].toUpperCase(),null,match[0],/aceite|lubric/.test(context) || !/^mineral$/i.test(match[0])?"suggested":"review"));
  }
  const measurements: Array<[RegExp,CharacteristicTemplate,(s:string)=>string]> = [
    [/\b(\d+(?:[.,]\d+)?)\s*(BTU(?:\s*\/\s*h)?|frigor[ií]as|fg)\b/gi,templates.capacity,s=>/^BTU/i.test(s)?s.replace(/\s/g,"").toUpperCase().replace("/H","/h"):/^fg$/i.test(s)?"fg":"frigorías"],
    [/\b(\d+(?:[.,]\d+)?)\s*(V(?:AC|DC)?)\b/gi,templates.voltage,s=>s.toUpperCase()],
    [/\b(\d+(?:[.,]\d+)?)\s*(Hz)\b/gi,templates.frequency,()=>"Hz"],
    [/\b(\d+(?:[.,]\d+)?)\s*(kW|W)\b/gi,templates.power,s=>s.toLowerCase()==="kw"?"kW":"W"],
    [/\b(\d+(?:[.,]\d+)?)\s*(µF|μF|uF|mfd)\b/gi,templates.capacitance,()=>"µF"],
    [/\b(\d+(?:[.,]\d+)?)\s*(bar|psi)\b/gi,templates.pressure,s=>s.toLowerCase()],
    [/\b(\d+(?:[.,]\d+)?)\s*(kg|g|ml|lt|L)\b/gi,templates.content,s=>/^L$/i.test(s)?"L":s.toLowerCase()],
    [/\b(\d+(?:[.,]\d+)?)\s*(cm|m)\b/gi,templates.length,s=>s.toLowerCase()],
    [/\bISO\s*VG\s*(\d+)\b/gi,templates.viscosity,()=>"ISO VG"],
  ];
  for(const [pat,template,unit] of measurements) {
    for(const m of text.matchAll(pat)) add(make(template,m[1],unit(m[2]??""),m[0]));
  }
  for(const m of text.matchAll(/(?:^|[\s(Øø])(\d+(?:\s+\d+\/\d+|\/\d+))\s*("|″|pulg(?:ada[s]?)?\.?)?(?![\d/])/gi)) {
    const val=m[1].replace(/\s+/g," ");
    if(val.includes("/") && !val.endsWith("/0")) add(make(templates.diameter,val,m[2]?"pulg":null,m[0].trim(),m[2]?"suggested":"review"));
  }
  for(const m of text.matchAll(/\b(\d+(?:[.,]\d+)?)\s*mm\b/gi)) {
    const preceding=plain(text.slice(Math.max(0,(m.index??0)-18),m.index));
    const explicit=/espesor|pared/.test(preceding)?templates.thickness:/diametro|ø|medida/.test(preceding)?templates.diameter:null;
    add(make(explicit??templates.diameter,m[1],"mm",m[0],explicit?"suggested":"review"));
  }
  // Multiple different values for a single key require a person to choose; neither wins.
  const counts = new Map<string,number>();
  result.forEach(r=>counts.set(r.characteristic.key,(counts.get(r.characteristic.key)??0)+1));
  return result.map(r=>(counts.get(r.characteristic.key)??0)>1?{...r,status:"review" as const}:r)
    .sort((a,b)=>a.characteristic.order-b.characteristic.order || a.characteristic.key.localeCompare(b.characteristic.key));
}
export function suggestProductName(name: string): ProductNameSuggestion {
  const original=name;
  const spacing=name.trim().replace(/\s+/g," ");
  // Only normalize typography here; don't delete, rearrange or replace facts.
  // Explicit short uppercase tokens or mixed alphanumerics (PVC, R410A, 3/8, 000) remain untouched.
  const words=spacing.split(" ");
  // Only known commercial lexemes are normalized; brand/model/unknown acronyms remain exact.
  const glossary = new Set(["manguera","mangueras","cristal","caño","caños","cano","canos","cobre","tubo","tubos","conector","conexión","conexion","accesorio","accesorios","válvula","valvula","aceite","refrigerante","gas","capacitador","capacitor","motor","ventilador","flete","cable","aislación","aislacion","acople","rápido","rapido","filtro","secador","presostato","termostato","de","para","con","sin","inoxidable","aluminio","latón","laton","aire","acondicionado","equipo","split"]);
  const proposed=words.map((word,i)=>{
    const lower=word.toLocaleLowerCase("es-AR");
    if(!glossary.has(lower))return word;
    return i===0?lower.charAt(0).toLocaleUpperCase("es-AR")+lower.slice(1):lower;
  }).join(" ");
  return {original,suggested:proposed,changed:proposed!==original,reason:"Normalización tipográfica; revisar sin modificar especificaciones."};
}
export function normalizedCharacteristicRows(input: unknown): ProductCharacteristic[] | null {
  if (input === null) return null;
  if (!Array.isArray(input) || input.length>32) throw new Error("Hasta 32 características por producto");
  const seen=new Set<string>();
  return input.map((raw)=>{
    if(!raw || typeof raw!=="object") throw new Error("Característica inválida");
    const r=raw as Record<string,unknown>;
    const {key,label,value,unit,commercial,order}=r;
    if(typeof key!=="string"||!(/^[a-z][a-z0-9_]{0,47}$/).test(key)||seen.has(key)
      ||typeof label!=="string"||!label.trim()||label.length>80
      ||typeof value!=="string"||!value.trim()||value.length>180
      ||!(unit===null||typeof unit==="string"&&unit.trim()&&unit.length<=32)
      ||typeof commercial!=="boolean"||typeof order!=="number"||!Number.isInteger(order)||order<0||order>999
      ||Object.keys(r).some(k=>!["key","label","value","unit","commercial","order"].includes(k)))
      throw new Error("Revisá nombre, valor, unidad y campos repetidos");
    seen.add(key);
    return {key,label:label.trim(),value:value.trim(),unit:typeof unit==="string"?unit.trim():null,commercial,order};
  });
}
export function formatCharacteristicValue(row: ProductCharacteristic): string {
  return [typeof row.value==="string"?row.value.trim():"",typeof row.unit==="string"?row.unit.trim():null].filter(Boolean).join(" ");
}
export function commercialCharacteristicParts(rows: ProductCharacteristic[] | null | undefined): string[] {
  if (!Array.isArray(rows)) return [];
  return rows.filter(r=>r?.commercial===true && typeof r.value==="string" && typeof r.label==="string")
    .slice().sort((a,b)=>a.order-b.order||a.key.localeCompare(b.key))
    .map(r=>r.label.trim()+": "+formatCharacteristicValue(r));
}

