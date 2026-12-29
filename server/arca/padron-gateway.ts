import { createClient } from "@supabase/supabase-js";
import { isValidCuitChecksum, normalizeCuit } from "../../src/lib/cuit";
import { GatewayError, assertStagingServer, assertNoImpersonation, getCredentialConfig, activeCompany, hasPermission, rpc, type Client } from "./gateway";
import { getCachedTicket, type EncryptedTicket } from "./ticket-store";
import { loginWsaaHomologation } from "./homologation";
import { lookupPadronHomologation } from "./padron";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
interface RequestBody { companyId:string; customerId:string; taxId:string; }
function parseBody(body:unknown):RequestBody{
  if(!body||typeof body!=="object")throw new GatewayError(400,"Solicitud inválida.");
  const value=body as Record<string,unknown>;
  if(Object.keys(value).some(k=>!["companyId","customerId","taxId"].includes(k))||typeof value.companyId!=="string"||!UUID.test(value.companyId)
    ||typeof value.customerId!=="string"||!UUID.test(value.customerId)||typeof value.taxId!=="string"||!/^\d{11}$/.test(value.taxId)||!isValidCuitChecksum(value.taxId)||/^0+$/.test(value.taxId))
    throw new GatewayError(400,"CUIT o cliente inválido.");
  return value as unknown as RequestBody;
}
export async function handlePadronGateway(params:{body:unknown;authorization:string;env:Record<string,string|undefined>;fetcher?:typeof fetch;clientFactory?:typeof createClient;login?:typeof loginWsaaHomologation}){
  const config=assertStagingServer(params.env);
  if(params.env.ARCA_HOMO_PADRON_ENABLED!=="true")throw new GatewayError(503,"Padrón ARCA directo no configurado para homologación.");
  const request=parseBody(params.body);
  if(!params.authorization.startsWith("Bearer "))throw new GatewayError(401,"Sesión requerida.");
  const token=params.authorization.slice(7),create=params.clientFactory??createClient;
  const actorClient=create(config.url,config.anon,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user},error}=await actorClient.auth.getUser(token);
  if(error||!user)throw new GatewayError(401,"Sesión inválida.");
  assertNoImpersonation(token);
  const service=create(config.url,config.service,{auth:{persistSession:false,autoRefreshToken:false}}),db=service as unknown as Client;
  await activeCompany(db,request.companyId);
  if(await rpc(db,"is_company_member",{_user_id:user.id,_company_id:request.companyId})!==true||!await hasPermission(db,user.id,request.companyId,"customers.edit"))throw new GatewayError(403,"Sin permiso para validar el perfil fiscal.");
  const {data:customer,error:readError}=await service.from("customers").select("id,cuit,is_occasional").eq("id",request.customerId).eq("company_id",request.companyId).maybeSingle();
  if(readError||!customer||customer.is_occasional)throw new GatewayError(404,"Cliente no habilitado.");
  if(normalizeCuit(customer.cuit)!==request.taxId)throw new GatewayError(409,"Guardá primero el CUIT del cliente antes de validarlo.");
  const issuer=params.env.ARCA_HOMO_ISSUER_TAX_ID??"";
  const credentials=getCredentialConfig(params.env,request.companyId,issuer),identity={companyId:request.companyId,issuerTaxId:issuer,certificateFingerprint:credentials.certificateFingerprint,service:"ws_sr_constancia_inscripcion" as const};
  const args={p_company:identity.companyId,p_issuer:identity.issuerTaxId,p_certificate:identity.certificateFingerprint};
  await rpc(db,"arca_homo_padron_ticket_purge",{p_company:identity.companyId});
  let ticket;
  try{
    ticket=await getCachedTicket({identity,key:credentials.key,previousKey:credentials.previousKey,
      login:()=> (params.login??loginWsaaHomologation)({certificatePem:credentials.certificatePem,privateKeyPem:credentials.privateKeyPem,service:identity.service,fetcher:params.fetcher}),
      store:{
        load:async()=>{const {data,error}=await service.from("arca_homo_padron_ticket_cache").select("encryption_key_id,ciphertext,iv,auth_tag,expires_at").eq("company_id",identity.companyId).eq("issuer_tax_id",identity.issuerTaxId).eq("certificate_fingerprint",identity.certificateFingerprint).maybeSingle();if(error)throw Error("cache");return data?.ciphertext?data as EncryptedTicket:null;},
        claim:async(lease)=>await rpc(db,"arca_homo_padron_ticket_claim",{...args,p_lease:lease})===true,
        save:async(lease,value)=>await rpc(db,"arca_homo_padron_ticket_save",{...args,p_lease:lease,p_key:value.encryption_key_id,p_cipher:value.ciphertext,p_iv:value.iv,p_tag:value.auth_tag,p_expiry:value.expires_at})===true,
        release:async(lease)=>{await rpc(db,"arca_homo_padron_ticket_release",{...args,p_lease:lease});},
      }});
  }catch{throw new GatewayError(503,"No se pudo obtener autorización separada de Padrón ARCA. Revisá WSASS y vencimiento del ticket.");}
  let profile;
  try {profile=await lookupPadronHomologation({issuerTaxId:issuer,taxId:request.taxId,ticket,fetcher:params.fetcher});}
  catch {throw new GatewayError(503,"ARCA no devolvió una constancia verificable. No se modificó el perfil fiscal existente.");}
  const persisted=await rpc(db,"arca_homo_save_padron_profile",{p_actor:user.id,p_company:request.companyId,p_customer:request.customerId,p_tax_id:profile.taxId,p_name:profile.legalName,p_condition:profile.taxCondition,p_address:profile.fiscalAddress,p_status:profile.taxpayerStatus,p_evidence:profile.evidence});
  const ok=profile.taxpayerStatus==="ACTIVO"&&profile.taxCondition!=="UNKNOWN";
  // Only minimal normalized fields and technical evidence returned; never raw XML or token.
  return {ok,error:ok?null:"La condición fiscal no pudo verificarse para emisión.",profile:persisted};
}
