export const cents=(value:number)=>Math.round(value*100);
export const positiveMoney=(value:string)=>value.trim()!==""&&Number.isFinite(Number(value))&&Number(value)>=0&&Number(value)<=1e15&&Math.abs(cents(Number(value))/100-Number(value))<1e-7;
export const amount=(value:string)=>positiveMoney(value)?Number(value):null;
/** Largest remainder in cents, deterministic tie-break. No invented allocation when weights unknown or zero. */
export function allocateMoney(total:number,weights:number[]):number[]{
 const target=cents(total);
 if(!Number.isSafeInteger(target)||target<0||weights.some(w=>!Number.isFinite(w)||w<0))throw new Error("Importes inválidos");
 const sum=weights.reduce((a,b)=>a+b,0);
 if(target===0)return weights.map(()=>0);
 if(sum<=0)throw new Error("Ingresá el neto de cada renglón para distribuir gastos.");
 const provisional=weights.map((w,index)=>{const centsExact=w/sum*target;return {index,base:Math.floor(centsExact),fraction:centsExact-Math.floor(centsExact)};});
 const into=provisional.map(x=>x.base);let left=target-into.reduce((a,b)=>a+b,0);
 for(const row of [...provisional].sort((a,b)=>b.fraction-a.fraction||a.index-b.index)){if(left<=0)break;into[row.index]++;left--;}
 if(left!==0)throw new Error("No se pudo asignar la totalidad en centavos.");
 return into.map(n=>n/100);
}
export function roundArs(source:number,exchange:number){return cents(source*exchange)/100;}
