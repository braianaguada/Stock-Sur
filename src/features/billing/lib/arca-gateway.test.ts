import { describe, expect, it, vi } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import forge from "node-forge";
import type { createClient } from "@supabase/supabase-js";
import {handlePadronGateway} from "../../../../server/arca/padron-gateway";
import { handleArcaGateway } from "../../../../server/arca/gateway";
import { encryptTicket, decryptTicket, getCachedTicket, readEncryptionKey, type EncryptedTicket } from "../../../../server/arca/ticket-store";
import type { InvoiceSnapshot } from "../../../../server/arca/homologation";

const company="00000000-0000-4000-8000-000000000010",actor="00000000-0000-4000-8000-000000000011",id="00000000-0000-4000-8000-000000000012";
const other="00000000-0000-4000-8000-000000000013",issuer="20123456786",setting="00000000-0000-4000-8000-000000000014";
const syntheticToken=(claims:Record<string,unknown>={})=> "Bearer x."+Buffer.from(JSON.stringify({role:"authenticated",...claims})).toString("base64url")+".x";
const pair=forge.pki.rsa.generateKeyPair(2048);
const cert=forge.pki.createCertificate();cert.publicKey=pair.publicKey;cert.serialNumber="01";cert.validity.notBefore=new Date(Date.now()-60_000);cert.validity.notAfter=new Date(Date.now()+24*3600_000);cert.setSubject([{name:"commonName",value:"LOCAL SYNTHETIC ONLY"}]);cert.setIssuer(cert.subject.attributes);cert.sign(pair.privateKey,forge.md.sha256.create());
const env={ARCA_HOMO_ENABLED:"true",VERCEL_ENV:"preview",SUPABASE_URL:"https://tihjnbfdjnjobxxecuaz.supabase.co",SUPABASE_ANON_KEY:"synthetic-anon",SUPABASE_SERVICE_ROLE_KEY:"synthetic-service",ARCA_HOMO_COMPANY_ID:company,ARCA_HOMO_ISSUER_TAX_ID:issuer,ARCA_HOMO_CERT_PEM_BASE64:Buffer.from(forge.pki.certificateToPem(cert)).toString("base64"),ARCA_HOMO_PRIVATE_KEY_PEM_BASE64:Buffer.from(forge.pki.privateKeyToPem(pair.privateKey)).toString("base64"),ARCA_HOMO_TICKET_KEY_ID:"v1",ARCA_HOMO_TICKET_KEY_BASE64:randomBytes(32).toString("base64")};
const date=new Date().toISOString().slice(0,10).replace(/-/g,"");
const snapshot:InvoiceSnapshot={pointOfSale:1,invoiceType:6,number:7,date,receiverDocType:99,receiverDocNumber:"0",receiverVatCondition:5,netCents:10000,vatCents:2100,totalCents:12100,vat:[{id:5,baseCents:10000,taxCents:2100}]};
type Row=Record<string,unknown>;
type Result={data:unknown;error:unknown};
const ok=(data:unknown):Result=>({data,error:null});
const soap=(operation:string,xml:string)=>new Response(`<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><${operation}Response xmlns="http://ar.gov.afip.dif.FEV1/"><${operation}Result>${xml}</${operation}Result></${operation}Response></s:Body></s:Envelope>`);
const tag=(name:string,value:unknown)=>`<${name}>${value}</${name}>`;

function fixture(opts:{creditNote?:boolean;failSaveOnce?:boolean;failSendOnce?:boolean;missingPermission?:string;standardA?:boolean;release?:boolean}={}){
  const voucher:InvoiceSnapshot={...snapshot,
    invoiceType:opts.standardA?(opts.creditNote?3:1):(opts.creditNote?8:6),
    ...(opts.standardA?{receiverDocType:80,receiverDocNumber:"30999999995",receiverVatCondition:1}:{}),
    ...(opts.creditNote?{related:{pointOfSale:1,number:5,issuerTaxId:issuer,date}}:{})};
  const document:Row={id,company_id:company,issuer_tax_id:issuer,provider:"ARCA_DIRECT",environment:"dev",invoice_type:opts.standardA?(opts.creditNote?"NOTA_CREDITO_A":"FACTURA_A"):(opts.creditNote?"NOTA_CREDITO_B":"FACTURA_B"),document_kind:opts.creditNote?"CREDIT_NOTE":"INVOICE",point_of_sale:1,fiscal_status:"DRAFT"};
  let cached:Row|null=null,lease:string|null=null,preflight:Row|null=null,attempt:Row|null=null,saveFailure=Boolean(opts.failSaveOnce),authorizedRemote=false,sendFailure=Boolean(opts.failSendOnce);
  const events:string[]=[];
  const rpc=vi.fn(async(name:string,args:Row)=>{
    switch(name){
      case "arca_homo_save_padron_profile":return ok({tax_id:args.p_tax_id,validation_source:"ARCA_DIRECT_HOMO_WSCI",validation_snapshot:args.p_evidence});
      case "is_company_member":return ok(args._user_id===actor&&args._company_id===company);
      case "has_company_permission":return ok(args._user_id===actor&&args._company_id===company&&args._permission_code!==opts.missingPermission);
      case "arca_homo_padron_ticket_claim":
      case "arca_homo_ticket_claim":if(lease||cached)return ok(false);lease=String(args.p_lease);return ok(true);
      case "arca_homo_padron_ticket_save":
      case "arca_homo_ticket_save":if(lease!==args.p_lease)return ok(false);cached={ciphertext:args.p_cipher,iv:args.p_iv,auth_tag:args.p_tag,encryption_key_id:args.p_key,expires_at:args.p_expiry};lease=null;return ok(true);
      case "arca_homo_padron_ticket_purge":
      case "arca_homo_ticket_purge":return ok(null);
      case "arca_homo_padron_ticket_release":
      case "arca_homo_ticket_release":lease=null;return ok(null);
      case "arca_homo_reserve":if(attempt)return {data:null,error:"duplicate"};attempt={id:"attempt",state:"RESERVED",snapshot:{...voucher,number:args.p_number}};document.fiscal_status="AUTHORIZING";return ok(attempt);
      case "arca_homo_claim":if(attempt?.state!=="RESERVED")return ok(false);attempt.state="IN_FLIGHT";return ok(true);
      case "arca_homo_reclaim":if(attempt?.state!=="UNCERTAIN")return ok(false);attempt.state="IN_FLIGHT";return ok(true);
      case "arca_homo_uncertain":if(attempt)attempt.state="UNCERTAIN";return ok(null);
      case "arca_homo_finish":if(saveFailure){saveFailure=false;return{data:null,error:"simulated database loss after CAE"};}if(attempt)attempt.state=args.p_result;document.fiscal_status=args.p_result;document.cae=args.p_cae;document.voucher_full_number="00001-00000007";document.cae_expires_at=args.p_expiry;events.push("AUTHORIZED");return ok(document);
      default:throw new Error(name);
    }
  });
  const from=vi.fn((table:string)=>{
    const filters:Row={};
    const rows=()=>{
      let value:Row|Row[]|null=null;
      if(table==="companies")value=filters.id===company?{id:company}:null;
      if(table==="billing_settings")value=filters.company_id===company?{id:setting,issuer_tax_id:issuer,issuer_tax_condition:"RESPONSABLE_INSCRIPTO",is_enabled:true}:null;
      if(table==="billing_points_of_sale")value=[{point_of_sale:1}];
      if(table==="billing_documents")value=filters.id===id&&filters.company_id===company?document:null;
      if(table==="customers")value=filters.company_id===company&&filters.id===id?{id,cuit:"30999999995",is_occasional:false}:null;
      if(table==="arca_homo_padron_ticket_cache"||table==="arca_homo_ticket_cache")value=cached;
      if(table==="arca_homo_preflight")value=preflight;
      if(table==="arca_homo_standard_a_release")value=opts.release?{expires_at:new Date(Date.now()+3600_000).toISOString()}:null;
      if(table==="arca_homologation_attempts")value=attempt;
      return ok(value);
    };
    const builder={select:()=>builder,eq:(key:string,val:unknown)=>{filters[key]=val;return builder;},neq:()=>builder,maybeSingle:async()=>rows(),single:async()=>rows(),
      then:(resolve:(r:Result)=>unknown)=>Promise.resolve(rows()).then(resolve),
      upsert:async(value:Row)=>{if(table==="arca_homo_preflight"){preflight=value;return ok(null);}throw Error("unexpected upsert");}};
    return builder;
  });
  const factory=vi.fn((_url:string,key:string)=>key===env.SUPABASE_ANON_KEY?{auth:{getUser:async()=>({data:{user:{id:actor}},error:null})}}:{from,rpc}) as unknown as typeof createClient;
  const login=vi.fn(async()=>({token:"mock-token-never-store-plaintext",sign:"mock-sign-never-store-plaintext",expiresAt:new Date(Date.now()+3600_000).toISOString()}));
  const fetcher=vi.fn(async(_url:unknown,init?:RequestInit)=>{
    const xml=String(init?.body??"");
    if(xml.includes("<FECompUltimoAutorizado")){
      const type=Number(xml.match(/<CbteTipo>(\d+)<\/CbteTipo>/)?.[1]??0);
      return soap("FECompUltimoAutorizado",`<PtoVta>1</PtoVta><CbteTipo>${type}</CbteTipo><CbteNro>6</CbteNro>`);
    }
    if(xml.includes("<FEParamGetTiposCbte"))return soap("FEParamGetTiposCbte","<ResultGet><CbteTipo><Id>1</Id><FchDesde>20000101</FchDesde></CbteTipo><CbteTipo><Id>3</Id><FchDesde>20000101</FchDesde></CbteTipo></ResultGet>");
    if(xml.includes("<FEParamGetCondicionIvaReceptor"))return soap("FEParamGetCondicionIvaReceptor","<ResultGet><CondicionIvaReceptor><Id>1</Id><Desc>IVA Responsable Inscripto</Desc><Cmp_Clase>A</Cmp_Clase></CondicionIvaReceptor></ResultGet>");
    const d=Object.entries({Concepto:1,DocTipo:voucher.receiverDocType,DocNro:voucher.receiverDocNumber,CbteDesde:7,CbteHasta:7,CbteFch:voucher.date}).map(([key,value])=>tag(key,value)).join("");
    if(xml.includes("<FECAESolicitar")){
      if(sendFailure){sendFailure=false;throw new Error("simulated timeout before authorization");}
      authorizedRemote=true;
      return soap("FECAESolicitar",`<FeCabResp><Cuit>${issuer}</Cuit><PtoVta>1</PtoVta><CbteTipo>${voucher.invoiceType}</CbteTipo><CantReg>1</CantReg><Resultado>A</Resultado></FeCabResp><FeDetResp><FECAEDetResponse>${d}<Resultado>A</Resultado><CAE>12345678901234</CAE><CAEFchVto>20270107</CAEFchVto></FECAEDetResponse></FeDetResp>`);
    }
    if(xml.includes("<FECompConsultar")){
      if(!authorizedRemote)return soap("FECompConsultar","<Errors><Err><Code>602</Code></Err></Errors>");
      const associated=voucher.related?`<CbtesAsoc><CbteAsoc><Tipo>${voucher.invoiceType===3?1:6}</Tipo><PtoVta>1</PtoVta><Nro>5</Nro><Cuit>${issuer}</Cuit><CbteFch>${date}</CbteFch></CbteAsoc></CbtesAsoc>`:"";
      return soap("FECompConsultar",`<ResultGet>${d}<ImpTotal>121</ImpTotal><ImpTotConc>0</ImpTotConc><ImpNeto>100</ImpNeto><ImpOpEx>0</ImpOpEx><ImpTrib>0</ImpTrib><ImpIVA>21</ImpIVA><MonId>PES</MonId><MonCotiz>1</MonCotiz><CondicionIVAReceptorId>${voucher.receiverVatCondition}</CondicionIVAReceptorId>${associated}<Iva><AlicIva><Id>5</Id><BaseImp>100</BaseImp><Importe>21</Importe></AlicIva></Iva><Resultado>A</Resultado><CodAutorizacion>12345678901234</CodAutorizacion><EmisionTipo>CAE</EmisionTipo><FchVto>20270107</FchVto><PtoVta>1</PtoVta><CbteTipo>${voucher.invoiceType}</CbteTipo></ResultGet>`);
    }
    throw Error("unexpected transport");
  });
  const call=(action:string,extra:{env?:Record<string,string>;companyId?:string;authorization?:string}={})=>handleArcaGateway({body:{action,companyId:extra.companyId??company,...(["authorize","reconcile","retry_reserved"].includes(action)?{billingDocumentId:id}:{})},authorization:extra.authorization??syntheticToken(),env:extra.env??(opts.standardA?{...env,ARCA_HOMO_PADRON_ENABLED:"true",ARCA_HOMO_A_ENABLED:"true"}:env),fetcher:fetcher as typeof fetch,clientFactory:factory,login});
  return {factory,call,fetcher,rpc,login,events,get cached(){return cached},get document(){return document}};
}
describe("ARCA gateway mocked end-to-end",()=>{
  it("blocks production, wrong projects, impersonation and foreign company before external requests",async()=>{
    const f=fixture();
    await expect(f.call("diagnostics",{env:{...env,VERCEL_ENV:"production"}})).rejects.toMatchObject({status:503});
    await expect(f.call("diagnostics",{env:{...env,SUPABASE_URL:"https://other.supabase.co"}})).rejects.toMatchObject({status:503});
    await expect(f.call("preflight",{companyId:other})).rejects.toMatchObject({status:403});
    await expect(f.call("diagnostics",{authorization:syntheticToken({is_impersonation:true})})).rejects.toMatchObject({status:403});
    expect(f.login).not.toHaveBeenCalled();expect(f.fetcher).not.toHaveBeenCalled();
  });
  it.each([false,true])("preflight, reserve, authorize and preserve encrypted ticket/CAE (NC B=%s)",async(creditNote)=>{
    const f=fixture({creditNote});
    expect(await f.call("diagnostics")).toMatchObject({credentialsConfigured:true,preflightReady:false,emissionReady:false});
    expect(f.login).not.toHaveBeenCalled();
    await expect(f.call("authorize")).rejects.toMatchObject({status:409});
    expect(f.fetcher).not.toHaveBeenCalled();
    expect(await f.call("preflight")).toMatchObject({ok:true,checkedPoints:1});
    expect(await f.call("diagnostics")).toMatchObject({preflightReady:true,emissionReady:true});
    expect(await f.call("authorize")).toMatchObject({document:{fiscal_status:"AUTHORIZED",cae:"12345678901234"}});
    expect(f.login).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(f.cached)).not.toContain("mock-token-never-store-plaintext");
    expect(JSON.stringify(f.cached)).not.toContain("mock-sign-never-store-plaintext");
    const submit=f.fetcher.mock.calls.filter(([,init])=>String(init?.body).includes("<FECAESolicitar"));
    expect(submit).toHaveLength(1);
    if(creditNote)expect(String(submit[0][1]?.body)).toContain("<CbtesAsoc>");
    await f.call("authorize");
    expect(f.fetcher.mock.calls.filter(([,init])=>String(init?.body).includes("<FECAESolicitar"))).toHaveLength(1);
  });
  it("reconciles the exact reserved voucher after the CAE write fails, never submits again",async()=>{
    const f=fixture({failSaveOnce:true});
    await f.call("preflight");
    await expect(f.call("authorize")).rejects.toMatchObject({status:409});
    expect(f.document.fiscal_status).toBe("AUTHORIZING");
    expect(await f.call("reconcile")).toMatchObject({document:{fiscal_status:"AUTHORIZED",cae:"12345678901234"}});
    expect(f.fetcher.mock.calls.filter(([,init])=>String(init?.body).includes("<FECAESolicitar"))).toHaveLength(1);
    expect(f.fetcher.mock.calls.filter(([,init])=>String(init?.body).includes("<FECompConsultar"))).toHaveLength(2);
    expect(f.events).toEqual(["AUTHORIZED"]);
  });
  it("explicit retry after verified absence resends the same immutable reserved voucher, never asks for a new reservation",async()=>{
    const f=fixture({failSendOnce:true});
    await f.call("preflight");
    await expect(f.call("authorize")).rejects.toMatchObject({status:409});
    await expect(f.call("reconcile")).rejects.toMatchObject({status:409});
    expect(f.rpc.mock.calls.filter(([name])=>name==="arca_homo_reserve")).toHaveLength(1);
    expect(await f.call("retry_reserved")).toMatchObject({document:{cae:"12345678901234"}});
    const sends=f.fetcher.mock.calls.filter(([,init])=>String(init?.body).includes("<FECAESolicitar"));
    expect(sends).toHaveLength(2);
    expect(sends[0][1]?.body).toBe(sends[1][1]?.body);
    expect(f.rpc.mock.calls.filter(([name])=>name==="arca_homo_reserve")).toHaveLength(1);
  });
  it("does not issue A without the separate A release, even with both flags",async()=>{
    const f=fixture({standardA:true,release:false});
    await f.call("preflight");
    expect(await f.call("diagnostics")).toMatchObject({standardAReady:false});
    await expect(f.call("authorize")).rejects.toMatchObject({status:409});
    expect(f.fetcher.mock.calls.some(([,init])=>String(init?.body).includes("<FECAESolicitar"))).toBe(false);
  });
  it.each([false,true])("standard A and NC A RI candidate uses separate preflight, correct codes and verified CUIT (NC A=%s)",async(creditNote)=>{
    const f=fixture({standardA:true,creditNote,release:true});
    await f.call("preflight");
    expect(await f.call("diagnostics")).toMatchObject({standardAReady:true});
    expect(await f.call("authorize")).toMatchObject({document:{cae:"12345678901234"}});
    const request=f.fetcher.mock.calls.find(([,init])=>String(init?.body).includes("<FECAESolicitar"));
    expect(String(request?.[1]?.body)).toContain(creditNote?"<CbteTipo>3</CbteTipo>":"<CbteTipo>1</CbteTipo>");
    expect(String(request?.[1]?.body)).toContain("<DocTipo>80</DocTipo><DocNro>30999999995</DocNro>");
    expect(String(request?.[1]?.body)).toContain("<CondicionIVAReceptorId>1</CondicionIVAReceptorId>");
    if(creditNote)expect(String(request?.[1]?.body)).toContain("<CbteAsoc><Tipo>1</Tipo>");
  });
  it("rejects an unauthorized NC even if actor can authorize ordinary invoices",async()=>{
    const f=fixture({creditNote:true,missingPermission:"billing.credit_note"});
    await expect(f.call("authorize")).rejects.toMatchObject({status:403});
    expect(f.login).not.toHaveBeenCalled();
  });
});
describe("encrypted ticket and rotation",()=>{
  const identity={companyId:company,issuerTaxId:issuer,certificateFingerprint:"a".repeat(64)};
  const old=readEncryptionKey("v1",randomBytes(32).toString("base64")),current=readEncryptionKey("v2",randomBytes(32).toString("base64"));
  const ticket={token:"test-token",sign:"test-sign",expiresAt:new Date(Date.now()+3600_000).toISOString()};
  it("decrypts only with correct key and bound tenant identity; detects ciphertext tampering",()=>{
    const record=encryptTicket(ticket,identity,old);
    expect(decryptTicket(record,identity,[current,old])).toEqual(ticket);
    expect(()=>decryptTicket(record,{...identity,companyId:other},[old])).toThrow();
    expect(()=>decryptTicket({...record,ciphertext:"a"+record.ciphertext.slice(1)},identity,[old])).toThrow();
    expect(()=>decryptTicket(record,identity,[current])).toThrow();
  });
  it("does not refresh while another invocation owns the durable lease, and accepts old key until expiry",async()=>{
    const login=vi.fn(async()=>ticket);
    let record:EncryptedTicket|null=null,lease:string|null=null;
    const store={load:async()=>record,claim:async(id:string)=>{if(lease)return false;lease=id;return true;},save:async(_id:string,value:EncryptedTicket)=>{record=value;return true;},release:async()=>{lease=null;}};
    lease=randomUUID();
    await expect(getCachedTicket({identity,key:current,store,login})).rejects.toThrow("Otro proceso");
    expect(login).not.toHaveBeenCalled();
    record=encryptTicket(ticket,identity,old);
    expect(await getCachedTicket({identity,key:current,previousKey:old,store,login})).toEqual(ticket);
    expect(login).not.toHaveBeenCalled();
  });
});

describe("Padrón gateway with separate ticket and minimum profile",()=>{
  it("blocks incorrect company, permissions and unsaved CUIT before transport", async()=>{
    const f=fixture(), denied=fixture({missingPermission:"customers.edit"});
    const fetcher=vi.fn(async()=>{throw Error("must not call");});
    const base={authorization:syntheticToken(),env:{...env,ARCA_HOMO_PADRON_ENABLED:"true"},fetcher,login:f.login,clientFactory:f.factory};
    await expect(handlePadronGateway({...base,body:{companyId:other,customerId:id,taxId:"30999999995"}})).rejects.toMatchObject({status:403});
    await expect(handlePadronGateway({...base,clientFactory:denied.factory,body:{companyId:company,customerId:id,taxId:"30999999995"}})).rejects.toMatchObject({status:403});
    await expect(handlePadronGateway({...base,body:{companyId:company,customerId:id,taxId:issuer}})).rejects.toMatchObject({status:409});
    expect(fetcher).not.toHaveBeenCalled();expect(f.login).not.toHaveBeenCalled();
  });
  it("uses dedicated service and saves only verified minimum data", async()=>{
    const f=fixture();
    const fetcher=vi.fn(async()=>new Response('<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><a:getPersona_v2Response xmlns:a="http://a5.soap.ws.server.puc.sr/"><personaReturn><datosGenerales><tipoPersona>JURIDICA</tipoPersona><razonSocial>EMPRESA DEMO</razonSocial><domicilioFiscal><tipoDomicilio>FISCAL</tipoDomicilio><direccion>CALLE DEMO</direccion><localidad>DEMO</localidad><descripcionProvincia>DEMO</descripcionProvincia><codPostal>0000</codPostal></domicilioFiscal><estadoClave>ACTIVO</estadoClave><idPersona>30999999995</idPersona><tipoClave>CUIT</tipoClave></datosGenerales><datosRegimenGeneral><impuesto><idImpuesto>30</idImpuesto><estadoImpuesto>AC</estadoImpuesto></impuesto><actividad>NO GUARDAR</actividad></datosRegimenGeneral></personaReturn></a:getPersona_v2Response></s:Body></s:Envelope>'));
    const result=await handlePadronGateway({authorization:syntheticToken(),env:{...env,ARCA_HOMO_PADRON_ENABLED:"true"},clientFactory:f.factory,login:f.login,fetcher,body:{companyId:company,customerId:id,taxId:"30999999995"}});
    expect(result.ok).toBe(true);
    expect(f.login).toHaveBeenCalledWith(expect.objectContaining({service:"ws_sr_constancia_inscripcion"}));
    expect(f.rpc).toHaveBeenCalledWith("arca_homo_save_padron_profile",expect.objectContaining({p_condition:"RESPONSABLE_INSCRIPTO",p_tax_id:"30999999995",p_evidence:expect.objectContaining({ivaCode:30,ivaState:"AC"})}));
    expect(JSON.stringify(f.rpc.mock.calls)).not.toContain("NO GUARDAR");
    expect(JSON.stringify(f.cached)).not.toContain("mock-token");
  });
});
