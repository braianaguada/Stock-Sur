import { isValidCuitChecksum } from "../../src/lib/cuit";
import { child, required, text, tag, envelope, postSoap, type WsaaTicket, type XmlElement } from "./homologation";

// Verified homologation WSDL service location; no production URL or proxy.
const PADRON_HOMO="https://awshomo.afip.gov.ar/sr-padron/webservices/personaServiceA5";
const NS="http://a5.soap.ws.server.puc.sr/";
export type PadronProfile={taxId:string;legalName:string;taxCondition:"RESPONSABLE_INSCRIPTO"|"MONOTRIBUTO"|"UNKNOWN";fiscalAddress:string|null;taxpayerStatus:"ACTIVO"|"INACTIVO";evidence:{ivaCode:30|null;ivaState:"AC"|null;monotributoCode:20|null;version:"getPersona_v2";lookupEnvironment:"dev"}};
function safeText(node:XmlElement,name:string,max=180){
  const current=child(node,name);if(!current)return "";
  if(current.children.length)throw Error("Campo de padrón inválido.");
  const value=current.text.trim().replace(/\s+/g," ");
  if(value.length>max)throw Error("Campo de padrón fuera de rango.");
  return value;
}
function assertCuit(cuit:string){if(!/^\d{11}$/.test(cuit)||/^0+$/.test(cuit)||!isValidCuitChecksum(cuit))throw Error("CUIT inválida.");}
export async function lookupPadronHomologation(params:{issuerTaxId:string;taxId:string;ticket:WsaaTicket;fetcher?:typeof fetch;now?:Date}):Promise<PadronProfile>{
  assertCuit(params.issuerTaxId);assertCuit(params.taxId);
  const {ticket}=params;
  if(!ticket.token||!ticket.sign||!Number.isFinite(Date.parse(ticket.expiresAt))||Date.parse(ticket.expiresAt)<=(params.now??new Date()).getTime()+60_000)throw Error("Ticket de padrón vencido.");
  // Prefix only the operation; child elements are unqualified, per current WSDL.
  const body=await postSoap(params.fetcher??fetch,PADRON_HOMO,"",envelope(`<a5:getPersona_v2 xmlns:a5="${NS}">${tag("token",ticket.token)}${tag("sign",ticket.sign)}${tag("cuitRepresentada",params.issuerTaxId)}${tag("idPersona",params.taxId)}</a5:getPersona_v2>`));
  const response=required(required(body,"getPersona_v2Response",NS),"personaReturn");
  // ARCA may return errors for one of the tax regimes; do not infer tax condition from a partial response.
  if(["errorConstancia","errorRegimenGeneral","errorMonotributo"].some(name=>{const e=child(response,name);return e&&(e.children.length>0||e.text.trim().length>0);}))throw Error("ARCA no devolvió una constancia fiscal completa.");
  const general=required(response,"datosGenerales");
  if(text(general,"idPersona")!==params.taxId||text(general,"tipoClave")!=="CUIT")throw Error("La respuesta no corresponde al CUIT del cliente.");
  const status=text(general,"estadoClave");
  if(status!=="ACTIVO"&&status!=="INACTIVO")throw Error("Estado fiscal no verificable.");
  const personType=text(general,"tipoPersona");
  const legalName=personType==="JURIDICA"?safeText(general,"razonSocial"):[safeText(general,"apellido"),safeText(general,"nombre")].filter(Boolean).join(" ");
  if(!legalName||!["JURIDICA","FISICA"].includes(personType))throw Error("Razón social no verificable.");
  const addressNode=child(general,"domicilioFiscal");
  // Only fiscal address display fields needed for the invoice, no activities/characterizations, provincial data or full raw XML.
  const fiscalAddress=addressNode&&safeText(addressNode,"tipoDomicilio")==="FISCAL"
    ?["direccion","localidad","descripcionProvincia","codPostal"].map(key=>safeText(addressNode,key,160)).filter(Boolean).join(", ")||null:null;
  const regimen=child(response,"datosRegimenGeneral"),monotributo=child(response,"datosMonotributo");
  const active=(root:XmlElement|undefined,code:number)=>Boolean(root?.children.filter(e=>e.name==="impuesto").some(i=>safeText(i,"idImpuesto")===String(code)&&safeText(i,"estadoImpuesto")==="AC"));
  const iva=active(regimen,30),mono=active(monotributo,20);
  // Contradictory classifications, inactive records, or any unknown regime stay UNKNOWN.
  const condition=status==="ACTIVO"&&iva&&!mono&&!monotributo?"RESPONSABLE_INSCRIPTO":status==="ACTIVO"&&mono&&!iva?"MONOTRIBUTO":"UNKNOWN";
  return {taxId:params.taxId,legalName,taxCondition:condition,fiscalAddress,taxpayerStatus:status,
    evidence:{ivaCode:iva?30:null,ivaState:iva?"AC":null,monotributoCode:mono?20:null,version:"getPersona_v2",lookupEnvironment:"dev"}};
}
