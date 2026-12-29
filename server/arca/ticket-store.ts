import { createCipheriv, createDecipheriv, randomBytes, randomUUID, createHash, X509Certificate } from "node:crypto";
import type { WsaaTicket } from "./homologation";
export interface TicketIdentity { companyId: string; issuerTaxId: string; certificateFingerprint: string; service?: "wsfe"|"ws_sr_constancia_inscripcion"; }
interface Key { id: string; bytes: Buffer; }
export interface EncryptedTicket {
  encryption_key_id: string; ciphertext: string; iv: string; auth_tag: string; expires_at: string;
}
interface TicketStore {
  load: () => Promise<EncryptedTicket | null>;
  claim: (lease: string) => Promise<boolean>;
  save: (lease: string, record: EncryptedTicket) => Promise<boolean>;
  release: (lease: string) => Promise<void>;
}
export function certificateFingerprint(certificatePem: string) {
  return createHash("sha256").update(new X509Certificate(certificatePem).raw).digest("hex");
}
export function readEncryptionKey(id: string, base64: string): Key {
  const bytes=Buffer.from(base64,"base64");
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id) || bytes.length !== 32 || bytes.toString("base64")!==base64)
    throw new Error("Clave de cifrado del ticket no configurada correctamente.");
  return { id, bytes };
}
function additionalData(identity: TicketIdentity,keyId:string,expires:string) {
  return Buffer.from(JSON.stringify(["arca-direct","homologacion",identity.service??"wsfe",identity.companyId,identity.issuerTaxId,identity.certificateFingerprint,keyId,expires]));
}
export function encryptTicket(ticket: WsaaTicket,identity:TicketIdentity,key:Key):EncryptedTicket {
  const expires=new Date(ticket.expiresAt).toISOString(),iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",key.bytes,iv);
  cipher.setAAD(additionalData(identity,key.id,expires));
  const ciphertext=Buffer.concat([cipher.update(JSON.stringify({token:ticket.token,sign:ticket.sign,expiresAt:expires}),"utf8"),cipher.final()]);
  return {encryption_key_id:key.id,ciphertext:ciphertext.toString("base64"),iv:iv.toString("base64"),auth_tag:cipher.getAuthTag().toString("base64"),expires_at:expires};
}
export function decryptTicket(record:EncryptedTicket,identity:TicketIdentity,keys:Key[]):WsaaTicket {
  try {
    const key=keys.find(k=>k.id===record.encryption_key_id);
    if (!key || record.ciphertext.length>65536) throw new Error("invalid");
    const expires=new Date(record.expires_at).toISOString();
    const decipher=createDecipheriv("aes-256-gcm",key.bytes,Buffer.from(record.iv,"base64"));
    decipher.setAAD(additionalData(identity,key.id,expires));
    decipher.setAuthTag(Buffer.from(record.auth_tag,"base64"));
    const value=JSON.parse(Buffer.concat([decipher.update(Buffer.from(record.ciphertext,"base64")),decipher.final()]).toString("utf8"));
    if(typeof value.token!=="string"||!value.token||typeof value.sign!=="string"||!value.sign||value.expiresAt!==expires) throw new Error("invalid");
    return value as WsaaTicket;
  } catch {throw new Error("Ticket WSAA cifrado no recuperable. No solicitar otro hasta resolver la rotación o su vencimiento.");}
}
export async function getCachedTicket(params:{ identity:TicketIdentity; key:Key; previousKey?:Key; store:TicketStore; login:()=>Promise<WsaaTicket>; now?:()=>Date }) {
  const now=()=> (params.now?.()??new Date()).getTime();
  const existing=await params.store.load();
  if(existing && Date.parse(existing.expires_at)>now()){
    if(Date.parse(existing.expires_at)<=now()+60_000) throw new Error("Ticket WSAA próximo a vencer. Esperá su vencimiento y reintentá.");
    return decryptTicket(existing,params.identity,[params.key,...(params.previousKey?[params.previousKey]:[])]);
  }
  const lease=randomUUID();
  if(!await params.store.claim(lease)) throw new Error("Otro proceso está obteniendo el ticket WSAA. Reintentá en unos segundos.");
  let issued=false;
  try {
    const ticket=await params.login();
    issued=true;
    const encrypted=encryptTicket(ticket,params.identity,params.key);
    if(!await params.store.save(lease,encrypted)) throw new Error("No se pudo guardar el ticket WSAA. No emitas; esperá o verificá su estado.");
    return ticket;
  } catch (error) {
    // If WSAA issued a ticket, leave the lease until expiration to avoid immediate duplicate logins.
    if(!issued) await params.store.release(lease).catch(()=>undefined);
    throw error;
  }
}
