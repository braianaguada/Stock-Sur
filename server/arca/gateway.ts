import { createClient } from "@supabase/supabase-js";
import { isValidCuitChecksum } from "../../src/lib/cuit";
import { X509Certificate, createPrivateKey } from "node:crypto";
import { createWsfeHomologationClient, loginWsaaHomologation, type InvoiceSnapshot } from "./homologation";
import { authorizeOrReconcile } from "./authorization-flow";
import { certificateFingerprint, getCachedTicket, readEncryptionKey, type EncryptedTicket } from "./ticket-store";

const STAGING_URL="https://tihjnbfdjnjobxxecuaz.supabase.co";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type QueryResult={data:unknown;error:unknown};
type QueryBuilder=PromiseLike<QueryResult>&{select:(columns:string)=>QueryBuilder;eq:(key:string,value:unknown)=>QueryBuilder;maybeSingle:()=>PromiseLike<QueryResult>};
export type Client={rpc:(name:string,args:Record<string,unknown>)=>PromiseLike<QueryResult>;from:(table:string)=>QueryBuilder};
type Env=Record<string,string|undefined>;
type Document={id:string;company_id:string;issuer_tax_id:string;provider:string;environment:string;invoice_type:string;document_kind:string;fiscal_status:string;point_of_sale:number|null};
type Attempt={id:string;state:"RESERVED"|"IN_FLIGHT"|"UNCERTAIN"|"AUTHORIZED"|"REJECTED";snapshot:InvoiceSnapshot};
type RequestBody={action:"diagnostics"|"preflight"|"authorize"|"reconcile"|"retry_reserved";companyId:string;billingDocumentId?:string};
export class GatewayError extends Error {
  constructor(public readonly status:number,message:string){super(message);}
}
function fail(status:number,message:string):never { throw new GatewayError(status,message); }
export function assertStagingServer(env:Env) {
  // A frontend flag never enables the backend. Vercel production, arbitrary projects and prod are rejected.
  if(env.ARCA_HOMO_ENABLED!=="true"||env.VERCEL_ENV!=="preview"||env.SUPABASE_URL?.replace(/\/$/,"")!==STAGING_URL)
    fail(503,"ARCA homologación no habilitada en este entorno.");
  if(!env.SUPABASE_ANON_KEY||!env.SUPABASE_SERVICE_ROLE_KEY)fail(503,"Conexión de homologación no configurada.");
  return {url:STAGING_URL,anon:env.SUPABASE_ANON_KEY,service:env.SUPABASE_SERVICE_ROLE_KEY};
}
function parseGatewayRequest(body:unknown):RequestBody {
  if(!body||typeof body!=="object")fail(400,"Solicitud inválida.");
  const item=body as Record<string,unknown>;
  if(!["diagnostics","preflight","authorize","reconcile","retry_reserved"].includes(String(item.action))||typeof item.companyId!=="string"||!UUID.test(item.companyId))
    fail(400,"Solicitud inválida.");
  if((item.action==="authorize"||item.action==="reconcile"||item.action==="retry_reserved")&&(typeof item.billingDocumentId!=="string"||!UUID.test(item.billingDocumentId)))fail(400,"Comprobante inválido.");
  // User may identify a company/document, never POS, amount, taxpayer, certificate, URL or sequence.
  if(Object.keys(item).some(key=>!["action","companyId","billingDocumentId"].includes(key)))fail(400,"Parámetros fiscales no admitidos.");
  return item as RequestBody;
}
function plainObject(data:unknown) {
  return data&&typeof data==="object"&&!Array.isArray(data) ? data as Record<string,unknown> : null;
}
export function assertNoImpersonation(token:string) {
  try {
    const payload=plainObject(JSON.parse(Buffer.from(token.split(".")[1],"base64url").toString("utf8")));
    if(!payload||payload.impersonation_id||payload.is_impersonation||payload.impersonated_by||payload.actor_user_id||payload.role!=="authenticated")fail(403,"No se autoriza mediante suplantación.");
  } catch(error){if(error instanceof GatewayError)throw error;fail(401,"Sesión inválida.");}
}
export function getCredentialConfig(env:Env,companyId:string,issuerTaxId:string){
  if(env.ARCA_HOMO_COMPANY_ID!==companyId||env.ARCA_HOMO_ISSUER_TAX_ID!==issuerTaxId||!isValidCuitChecksum(issuerTaxId)||/^0+$/.test(issuerTaxId))fail(503,"Certificado de homologación no asociado a esta empresa/CUIT.");
  try {
    const certificatePem=Buffer.from(env.ARCA_HOMO_CERT_PEM_BASE64??"","base64").toString("utf8");
    const privateKeyPem=Buffer.from(env.ARCA_HOMO_PRIVATE_KEY_PEM_BASE64??"","base64").toString("utf8");
    const certificate=new X509Certificate(certificatePem);
    if(certificatePem.length>16384||privateKeyPem.length>16384||!certificate.checkPrivateKey(createPrivateKey(privateKeyPem))
      ||Date.parse(certificate.validFrom)>Date.now()||Date.parse(certificate.validTo)<=Date.now())throw new Error("invalid");
    const key=readEncryptionKey(env.ARCA_HOMO_TICKET_KEY_ID??"",env.ARCA_HOMO_TICKET_KEY_BASE64??"");
    const previousKey=env.ARCA_HOMO_TICKET_PREVIOUS_KEY_ID||env.ARCA_HOMO_TICKET_PREVIOUS_KEY_BASE64
      ?readEncryptionKey(env.ARCA_HOMO_TICKET_PREVIOUS_KEY_ID??"",env.ARCA_HOMO_TICKET_PREVIOUS_KEY_BASE64??""):undefined;
    if(previousKey?.id===key.id)throw new Error("duplicate");
    return {certificatePem,privateKeyPem,key,previousKey,certificateFingerprint:certificateFingerprint(certificatePem)};
  }catch{fail(503,"Certificado, clave o cifrado de tickets de homologación no configurados o inválidos.");}
}
export async function hasPermission(client:Client,actor:string,companyId:string,permission:string){
  const {data,error}=await client.rpc("has_company_permission",{_user_id:actor,_company_id:companyId,_permission_code:permission});
  if(error||data!==true)return false;return true;
}
export async function rpc(client:Client,name:string,args:Record<string,unknown>){
  const {data,error}=await client.rpc(name,args);
  if(error)fail(409,"La operación fiscal no pudo completarse. Consultá su estado antes de repetir.");
  return data;
}
export async function activeCompany(client:Client,companyId:string){
  const {data,error}=await client.from("companies").select("id").eq("id",companyId).eq("status","ACTIVE").maybeSingle();
  if(error||!data)fail(403,"Empresa no habilitada.");
}
async function settingsFor(client:Client,companyId:string){
  const {data,error}=await client.from("billing_settings").select("id,issuer_tax_id,issuer_tax_condition,is_enabled")
    .eq("company_id",companyId).eq("provider","ARCA_DIRECT").eq("environment","dev").maybeSingle();
  if(error)fail(503,"No se pudo verificar la configuración fiscal.");
  return data as {id:string;issuer_tax_id:string|null;issuer_tax_condition:string|null;is_enabled:boolean}|null;
}
async function enabledPoints(client:Client,companyId:string,settingsId:string){
  const {data,error}=await client.from("billing_points_of_sale").select("point_of_sale").eq("company_id",companyId).eq("billing_settings_id",settingsId).eq("is_enabled",true);
  if(error)fail(503,"No se pudieron consultar los puntos de venta.");
  return ((data??[]) as {point_of_sale:unknown}[]).map(row=>Number(row.point_of_sale)).filter(n=>Number.isSafeInteger(n)&&n>0&&n<=99999);
}

export async function handleArcaGateway(params:{body:unknown;authorization:string;env:Env;fetcher?:typeof fetch;clientFactory?:typeof createClient;login?:typeof loginWsaaHomologation}){
  const config=assertStagingServer(params.env),request=parseGatewayRequest(params.body);
  if(!params.authorization.startsWith("Bearer "))fail(401,"Sesión requerida.");
  const token=params.authorization.slice(7);
  const create=params.clientFactory??createClient;
  const actorClient=create(config.url,config.anon,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user},error}=await actorClient.auth.getUser(token);
  if(error||!user)fail(401,"Sesión inválida.");
  assertNoImpersonation(token);
  const actor=user.id,service=create(config.url,config.service,{auth:{persistSession:false,autoRefreshToken:false}});
  const db=service as unknown as Client;
  await activeCompany(db,request.companyId);
  if(await rpc(db,"is_company_member",{_user_id:actor,_company_id:request.companyId})!==true)fail(403,"Sin acceso a la empresa.");
  if(!await hasPermission(db,actor,request.companyId,"billing.view")&&!await hasPermission(db,actor,request.companyId,"billing.settings"))fail(403,"Sin permiso fiscal.");
  const settings=await settingsFor(db,request.companyId);
  const points=settings?await enabledPoints(db,request.companyId,settings.id):[];
  const standardAReleased=async(issuerTaxId:string)=>{
    if(params.env.ARCA_HOMO_A_ENABLED!=="true"||params.env.ARCA_HOMO_PADRON_ENABLED!=="true")return false;
    const {data,error}=await service.from("arca_homo_standard_a_release").select("expires_at").eq("company_id",request.companyId).eq("issuer_tax_id",issuerTaxId).maybeSingle();
    return !error&&Boolean(data&&Date.parse(String(data.expires_at))>Date.now());
  };
  const preflightVerified=async(fingerprint:string,issuerTaxId:string,point:number,standardA=false)=>{
    const {data,error}=await service.from("arca_homo_preflight").select("checked_at,standard_a_checked_at").eq("company_id",request.companyId)
      .eq("issuer_tax_id",issuerTaxId).eq("certificate_fingerprint",fingerprint).eq("point_of_sale",point).maybeSingle();
    return !error&&Boolean(data&&Date.parse(String(standardA?data.standard_a_checked_at:data.checked_at))>Date.now()-24*60*60_000);
  };
  async function authenticatedClient(issuerTaxId:string){
  await rpc(db,"arca_homo_ticket_purge",{p_company:request.companyId});
  const credentials=getCredentialConfig(params.env,request.companyId,issuerTaxId);
  const identity={companyId:request.companyId,issuerTaxId:issuerTaxId,certificateFingerprint:credentials.certificateFingerprint};
  const leaseArgs={p_company:identity.companyId,p_issuer:identity.issuerTaxId,p_certificate:identity.certificateFingerprint};
  let ticket;
  try{
    ticket=await getCachedTicket({identity,key:credentials.key,previousKey:credentials.previousKey,login:()=> (params.login??loginWsaaHomologation)({certificatePem:credentials.certificatePem,privateKeyPem:credentials.privateKeyPem,fetcher:params.fetcher}),
      store:{
        load:async()=>{
          const {data,error}=await service.from("arca_homo_ticket_cache").select("encryption_key_id,ciphertext,iv,auth_tag,expires_at").eq("company_id",identity.companyId).eq("issuer_tax_id",identity.issuerTaxId).eq("certificate_fingerprint",identity.certificateFingerprint).maybeSingle();
          if(error)fail(503,"No se pudo consultar el ticket WSAA.");
          return data?.ciphertext?data as EncryptedTicket:null;
        },
        claim:async(lease)=>await rpc(db,"arca_homo_ticket_claim",{...leaseArgs,p_lease:lease})===true,
        save:async(lease,record)=>await rpc(db,"arca_homo_ticket_save",{...leaseArgs,p_lease:lease,p_key:record.encryption_key_id,p_cipher:record.ciphertext,p_iv:record.iv,p_tag:record.auth_tag,p_expiry:record.expires_at})===true,
        release:async(lease)=>{await rpc(db,"arca_homo_ticket_release",{...leaseArgs,p_lease:lease});},
      }});
  }catch{fail(503,"No se pudo obtener un ticket WSAA seguro. Verificá la configuración, el vencimiento o un refresh en curso.");}
  const client=createWsfeHomologationClient({issuerTaxId:identity.issuerTaxId,ticket,fetcher:params.fetcher});
  return {client,identity};
  }
  if(request.action==="diagnostics"){
    let credentialConfigured=false,preflightReady=false,standardAReady=false;
    try { if(settings?.issuer_tax_id) { const credentials=getCredentialConfig(params.env,request.companyId,settings.issuer_tax_id);credentialConfigured=true;
      preflightReady=points.length>0&&(await Promise.all(points.map(point=>preflightVerified(credentials.certificateFingerprint,settings.issuer_tax_id!,point)))).some(Boolean);
      standardAReady=await standardAReleased(settings.issuer_tax_id)&&points.length>0&&(await Promise.all(points.map(point=>preflightVerified(credentials.certificateFingerprint,settings.issuer_tax_id!,point,true)))).some(Boolean);
    } }catch{/* safe booleans only */}
    const issuerValid=Boolean(settings?.issuer_tax_id&&/^\d{11}$/.test(settings.issuer_tax_id)&&isValidCuitChecksum(settings.issuer_tax_id)&&!/^0+$/.test(settings.issuer_tax_id));
    return {billingEnabled:Boolean(settings?.is_enabled),provider:"ARCA_DIRECT",environment:"dev",issuerTaxIdConfigured:Boolean(settings?.issuer_tax_id),
      issuerTaxIdValid:issuerValid,posConfigured:points.length>0,credentialsConfigured:credentialConfigured,preflightReady,standardAReady,
      emissionReady:Boolean(settings?.is_enabled&&settings.issuer_tax_condition==="RESPONSABLE_INSCRIPTO"&&issuerValid&&points.length&&credentialConfigured&&preflightReady),
      edgeFunctionAvailable:true,lastAuthorizedAt:null,lastErrorAt:null,lastErrorMessage:null};
  }
  if(request.action==="preflight"){
    if(!await hasPermission(db,actor,request.companyId,"billing.settings"))fail(403,"Sin permiso para verificar conexión fiscal.");
    if(!settings?.issuer_tax_id||settings.issuer_tax_condition!=="RESPONSABLE_INSCRIPTO"||!points.length)fail(503,"Configurá CUIT, condición IVA y un punto de venta.");
    const {client,identity}=await authenticatedClient(settings.issuer_tax_id);
    const standardA=await standardAReleased(identity.issuerTaxId);
    if(standardA)await client.validateStandardAParameters();
    for(const point of points){
      await client.lastAuthorized({pointOfSale:point,invoiceType:6});
      await client.lastAuthorized({pointOfSale:point,invoiceType:8});
      if(standardA){await client.lastAuthorized({pointOfSale:point,invoiceType:1});await client.lastAuthorized({pointOfSale:point,invoiceType:3});}
      const {error}=await service.from("arca_homo_preflight").upsert({company_id:request.companyId,issuer_tax_id:identity.issuerTaxId,certificate_fingerprint:identity.certificateFingerprint,point_of_sale:point,checked_by:actor,checked_at:new Date().toISOString(),standard_a_checked_at:standardA?new Date().toISOString():null});
      if(error)fail(503,"No se pudo registrar la verificación.");
    }
    return {ok:true,checkedPoints:points.length};
  }
  const {data:documentData,error:documentError}=await service.from("billing_documents").select("id,company_id,issuer_tax_id,provider,environment,invoice_type,document_kind,fiscal_status,point_of_sale")
    .eq("id",request.billingDocumentId!).eq("company_id",request.companyId).maybeSingle();
  if(documentError||!documentData)fail(404,"Comprobante no encontrado.");
  const document=documentData as Document;
  const permission=document.document_kind==="CREDIT_NOTE"?"billing.credit_note":"billing.authorize";
  if(!await hasPermission(db,actor,request.companyId,permission))fail(403,"Sin permiso para autorizar este tipo de comprobante.");
  if(document.provider!=="ARCA_DIRECT"||document.environment!=="dev"||!["FACTURA_B","NOTA_CREDITO_B","FACTURA_A","NOTA_CREDITO_A"].includes(document.invoice_type))
    fail(409,"El comprobante pertenece al proveedor anterior o a un tipo no habilitado.");
  if(!settings?.is_enabled||settings.issuer_tax_id!==document.issuer_tax_id||settings.issuer_tax_condition!=="RESPONSABLE_INSCRIPTO")
    fail(503,"Configuración fiscal ARCA no habilitada o incompatible.");
  const point=document.point_of_sale??(points.length===1?points[0]:null);
  if(!point||!points.includes(point))fail(409,"Seleccioná un punto de venta de homologación habilitado.");
  const standardA=["FACTURA_A","NOTA_CREDITO_A"].includes(document.invoice_type);
  if(standardA&&request.action!=="reconcile"&&!await standardAReleased(document.issuer_tax_id))fail(409,"Factura A estándar no habilitada para esta empresa.");
  const invoiceType=document.invoice_type==="FACTURA_A"?1:document.invoice_type==="NOTA_CREDITO_A"?3:document.invoice_type==="NOTA_CREDITO_B"?8:6;
  const configCredentials=getCredentialConfig(params.env,request.companyId,document.issuer_tax_id);
  if((request.action==="authorize"||request.action==="retry_reserved")&&!await preflightVerified(configCredentials.certificateFingerprint,document.issuer_tax_id,point,standardA))fail(409,"Primero verificá la conexión de homologación para este punto de venta en Configuración.");
  const {client}=await authenticatedClient(document.issuer_tax_id);
  const result=await authorizeOrReconcile({key:{pointOfSale:point,invoiceType},client,reconcileOnly:request.action==="reconcile",retryReserved:request.action==="retry_reserved",store:{
    getOpenOrAuthorized:async()=>{
      const {data,error}=await service.from("arca_homologation_attempts").select("id,state,snapshot").eq("company_id",request.companyId).eq("billing_document_id",document.id).neq("state","REJECTED").maybeSingle();
      if(error)fail(503,"No se pudo verificar la reserva anterior.");
      return data as Attempt|null;
    },
    reserve:async(number)=>await rpc(db,"arca_homo_reserve",{p_actor:actor,p_document:document.id,p_point:point,p_number:number}) as Attempt,
    claim:async(id)=>await rpc(db,"arca_homo_claim",{p_attempt:id,p_actor:actor})===true,
    reclaim:async(id)=>await rpc(db,"arca_homo_reclaim",{p_attempt:id,p_actor:actor})===true,
    markUncertain:async(id)=>{await rpc(db,"arca_homo_uncertain",{p_attempt:id,p_actor:actor});},
    finish:async(id,result)=>{
      const authorized=result.status==="authorized";
      await rpc(db,"arca_homo_finish",{p_attempt:id,p_actor:actor,p_result:authorized?"AUTHORIZED":"REJECTED",p_cae:authorized?result.voucher.cae:null,p_expiry:authorized?result.voucher.expiresOn:null,p_codes:authorized?result.voucher.observations:result.codes});
    }
  }});
  if(result.status!=="authorized")fail(result.status==="rejected"?422:409,result.status==="rejected"?"Comprobante rechazado por ARCA; revisar los códigos guardados.":"Resultado fiscal no confirmado. Consultá el comprobante reservado; no vuelvas a emitir.");
  const {data:updated,error:readError}=await service.from("billing_documents").select("id,company_id,document_kind,invoice_type,fiscal_status,cae,voucher_full_number,cae_expires_at,voucher_date").eq("id",document.id).eq("company_id",request.companyId).single();
  if(readError||!updated||updated.fiscal_status!=="AUTHORIZED"||!updated.cae)fail(409,"Confirmación fiscal pendiente. Consultá antes de emitir.");
  return {document:updated};
}
