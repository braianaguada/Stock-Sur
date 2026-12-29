import { loadXlsx } from "@/lib/lazy-vendors";
import { isRowEmpty, type ParsedRow } from "@/lib/importParserCore";

type ParsedFile = { headers:string[]; rows:ParsedRow[]; rowNumbers:number[]; sheet:string; visibleSheets:string[]; hiddenRows:number; hiddenSheets:number; emptyRows:number };
async function readFileAsText(file: File): Promise<string> {
  if (typeof file.text === "function") return file.text();
  if (typeof file.arrayBuffer === "function") return new TextDecoder("utf-8").decode(await file.arrayBuffer());
  return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result??""));r.onerror=()=>reject(new Error("No se pudo leer el archivo"));r.readAsText(file);});
}
async function readFileBuffer(file:File):Promise<ArrayBuffer>{
  if(typeof file.arrayBuffer==="function")return file.arrayBuffer();
  return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result as ArrayBuffer);r.onerror=()=>reject(new Error("No se pudo leer el archivo"));r.readAsArrayBuffer(file)});
}
function sanitizeHeaders(raw: string[]) {
  const used=new Set<string>();
  return raw.map((h,i)=>{const base=String(h??"").replace(/^\uFEFF/,"").trim()||`column_${i+1}`;let key=base,n=2;while(used.has(key))key=`${base}_${n++}`;used.add(key);return key;});
}
type MatrixRow={cells:string[];rowNumber:number;hidden?:boolean};
function parseDelimited(text:string):MatrixRow[]{
  const clean=text.replace(/^\uFEFF/,"");
  // Count delimiters only outside quotes in the first physical header.
  const header=clean.split(/\r?\n/).find(line=>line.trim())??"";
  const unquoted=header.replace(/"(?:[^"]|"")*"/g,"");
  const sep=unquoted.includes("\t")?"\t":unquoted.includes(";")?";":",";
  const rows:MatrixRow[]=[];let cells:string[]=[],value="",quoted=false,row=1,start=1;
  for(let i=0;i<clean.length;i++){
    const ch=clean[i];
    if(ch==='"'){if(quoted&&clean[i+1]==='"'){value+='"';i++;}else if(quoted||value===""){quoted=!quoted;}else value+=ch;continue;}
    if(ch===sep&&!quoted){cells.push(value);value="";continue;}
    if(ch==="\r"||ch==="\n"){
      if(ch==="\r"&&clean[i+1]==="\n")i++;
      if(quoted)value+="\n";else {cells.push(value);rows.push({cells,rowNumber:start});cells=[];value="";start=row+1;}
      row++;continue;
    }
    value+=ch;
  }
  if(quoted)throw new Error("El CSV contiene comillas sin cerrar");
  if(cells.length||value)rows.push({cells:[...cells,value],rowNumber:start});
  return rows;
}
function fromMatrix(matrix:MatrixRow[],meta:Omit<ParsedFile,"headers"|"rows"|"rowNumbers"|"emptyRows">):ParsedFile{
  const visible=matrix.filter(row=>!row.hidden);
  const headerIndex=visible.findIndex(row=>row.cells.some(value=>String(value??"").trim()));
  if(headerIndex<0)throw new Error("Archivo vacío o sin datos");
  const headers=sanitizeHeaders(visible[headerIndex].cells);
  const rows:ParsedRow[]=[],rowNumbers:number[]=[];let emptyRows=0;
  for(const entry of visible.slice(headerIndex+1)){
    const row:ParsedRow={};headers.forEach((h,i)=>{row[h]=String(entry.cells[i]??"").trim();});
    if(isRowEmpty(row)){emptyRows++;continue;}
    rows.push(row);rowNumbers.push(entry.rowNumber);
  }
  return {headers,rows,rowNumbers,emptyRows,...meta};
}
export async function parseImportFile(file:File,requestedSheet?:string):Promise<ParsedFile>{
  const ext=file.name.split(".").pop()?.toLowerCase();
  if(ext==="xlsx"||ext==="xls"){
    const xlsx=await loadXlsx();
    const workbook=xlsx.read(await readFileBuffer(file),{type:"array",cellStyles:true});
    const visibleSheets=workbook.SheetNames.filter((_,i)=>!workbook.Workbook?.Sheets?.[i]?.Hidden);
    if(!visibleSheets.length)throw new Error("No hay hojas visibles en el archivo");
    const sheetName=requestedSheet??visibleSheets[0];
    if(!visibleSheets.includes(sheetName))throw new Error("La hoja no está disponible");
    const sheet=workbook.Sheets[sheetName];if(!sheet["!ref"])throw new Error("La hoja está vacía");
    const firstRow=xlsx.utils.decode_range(sheet["!ref"]).s.r;
    const matrix=xlsx.utils.sheet_to_json<string[]>(sheet,{header:1,raw:false,blankrows:true,defval:""}).map((cells,i)=>({cells,rowNumber:firstRow+i+1,hidden:Boolean(sheet["!rows"]?.[firstRow+i]?.hidden)}));
    return fromMatrix(matrix,{sheet:sheetName,visibleSheets,hiddenRows:matrix.filter(row=>row.hidden).length,hiddenSheets:workbook.SheetNames.length-visibleSheets.length});
  }
  if(!["csv","txt","tsv"].includes(ext??""))throw new Error("Formato no soportado");
  return fromMatrix(parseDelimited(await readFileAsText(file)),{sheet:"CSV",visibleSheets:["CSV"],hiddenRows:0,hiddenSheets:0});
}
