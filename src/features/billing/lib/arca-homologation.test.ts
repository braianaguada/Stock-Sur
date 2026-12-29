import { describe, expect, it, vi } from "vitest";
import forge from "node-forge";
import { createLoginTicketRequest, signLoginTicketRequest, loginWsaaHomologation, createWsfeHomologationClient, type InvoiceSnapshot } from "../../../../server/arca/homologation";
import { authorizeOrReconcile } from "../../../../server/arca/authorization-flow";

const now = new Date("2026-12-29T02:00:00Z");
const snapshot: InvoiceSnapshot = {pointOfSale:1,invoiceType:6,number:7,date:"20261228",receiverDocType:99,receiverDocNumber:"0",receiverVatCondition:5,netCents:10000,vatCents:2100,totalCents:12100,vat:[{id:5,baseCents:10000,taxCents:2100}]};
const cert = forge.pki.createCertificate();
const keyPair = forge.pki.rsa.generateKeyPair({bits:2048,e:65537});
cert.publicKey=keyPair.publicKey;cert.serialNumber="01";cert.validity.notBefore=new Date("2026-12-01");cert.validity.notAfter=new Date("2027-01-31");cert.setSubject([{name:"commonName",value:"Demo certificate never submitted"}]);cert.setIssuer(cert.subject.attributes);cert.sign(keyPair.privateKey,forge.md.sha256.create());
const certificatePem=forge.pki.certificateToPem(cert),privateKeyPem=forge.pki.privateKeyToPem(keyPair.privateKey);
const ticket={token:"fictional-token",sign:"fictional-sign",expiresAt:"2026-12-29T10:00:00Z"};
const ns="http://ar.gov.afip.dif.FEV1/";
const soap=(operation:string,inner:string)=>new Response(`<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><${operation}Response xmlns="${ns}"><${operation}Result>${inner}</${operation}Result></${operation}Response></s:Body></s:Envelope>`);
const header="<FeCabResp><Cuit>20123456786</Cuit><PtoVta>1</PtoVta><CbteTipo>6</CbteTipo><CantReg>1</CantReg><Resultado>A</Resultado></FeCabResp>";
const detail="<Concepto>1</Concepto><DocTipo>99</DocTipo><DocNro>0</DocNro><CbteDesde>7</CbteDesde><CbteHasta>7</CbteHasta><CbteFch>20261228</CbteFch>";
const amounts="<ImpTotal>121</ImpTotal><ImpTotConc>0</ImpTotConc><ImpNeto>100</ImpNeto><ImpOpEx>0</ImpOpEx><ImpTrib>0</ImpTrib><ImpIVA>21</ImpIVA><MonId>PES</MonId><MonCotiz>1</MonCotiz><CondicionIVAReceptorId>5</CondicionIVAReceptorId><Iva><AlicIva><Id>5</Id><BaseImp>100</BaseImp><Importe>21</Importe></AlicIva></Iva>";
const consult=(replaceFrom="",replaceTo="")=>soap("FECompConsultar",`<ResultGet>${detail}${amounts}<Resultado>A</Resultado><CodAutorizacion>12345678901234</CodAutorizacion><EmisionTipo>CAE</EmisionTipo><FchVto>20270107</FchVto><PtoVta>1</PtoVta><CbteTipo>6</CbteTipo></ResultGet>`.replace(replaceFrom,replaceTo));
const client=(fetcher: typeof fetch)=>createWsfeHomologationClient({issuerTaxId:"20123456786",ticket,fetcher,now:()=>now});

describe("ARCA direct homologation protocol",()=>{
  it("signs an attached CMS with a local test certificate, with wsfe and bounded TRA dates",()=>{
    const tra=createLoginTicketRequest(now);
    expect(tra).toContain("<service>wsfe</service>");
    const cms=signLoginTicketRequest(tra,certificatePem,privateKeyPem,now);
    expect(Buffer.from(cms,"base64").includes(Buffer.from(tra))).toBe(true);
    expect(()=>signLoginTicketRequest(tra,certificatePem,"bad-key",now)).toThrow("Certificado");
  });
  it("logs in only at the official WSAA sandbox, returns ticket and never sends raw private key",async()=>{
    const wsaaNs="http://wsaa.view.sua.dvadac.desein.afip.gov";
    const inner=`<loginTicketResponse><header><generationTime>${now.toISOString()}</generationTime><expirationTime>${ticket.expiresAt}</expirationTime></header><credentials><token>${ticket.token}</token><sign>${ticket.sign}</sign></credentials></loginTicketResponse>`;
    const fetcher=vi.fn(async ()=>new Response(`<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><loginCmsResponse xmlns="${wsaaNs}"><loginCmsReturn><![CDATA[${inner}]]></loginCmsReturn></loginCmsResponse></s:Body></s:Envelope>`));
    expect(await loginWsaaHomologation({certificatePem,privateKeyPem,now,fetcher})).toEqual(ticket);
    expect(fetcher).toHaveBeenCalledWith("https://wsaahomo.afip.gov.ar/ws/services/LoginCms",expect.objectContaining({redirect:"error",body:expect.stringContaining("<in0>")}));
    expect(JSON.stringify(fetcher.mock.calls)).not.toContain("PRIVATE KEY");
  });
  it("uses fixed official WSFE endpoints, accepts exact CAE response with observations",async()=>{
    const fetcher=vi.fn(async ()=>soap("FECAESolicitar",header+`<FeDetResp><FECAEDetResponse>${detail}<Resultado>A</Resultado><Observaciones><Obs><Code>12345</Code><Msg>Demo</Msg></Obs></Observaciones><CAE>12345678901234</CAE><CAEFchVto>20270107</CAEFchVto></FECAEDetResponse></FeDetResp>`));
    expect(await client(fetcher).submit(snapshot)).toMatchObject({status:"authorized",voucher:{cae:"12345678901234",expiresOn:"2027-01-07",observations:[12345]}});
    expect(fetcher).toHaveBeenCalledWith("https://wswhomo.afip.gov.ar/wsfev1/service.asmx",expect.objectContaining({redirect:"error",body:expect.stringContaining("<CondicionIVAReceptorId>5</CondicionIVAReceptorId>")}));
  });
  it("puts NC B association after receptor condition and before IVA",async()=>{
    const fetcher=vi.fn(async ()=>soap("FECAESolicitar",header.replace("<CbteTipo>6","<CbteTipo>8")+`<FeDetResp><FECAEDetResponse>${detail}<Resultado>A</Resultado><CAE>12345678901234</CAE><CAEFchVto>20270107</CAEFchVto></FECAEDetResponse></FeDetResp>`));
    await client(fetcher).submit({...snapshot,invoiceType:8,related:{pointOfSale:2,number:5,issuerTaxId:"20123456786",date:"20261220"}});
    expect(JSON.stringify(fetcher.mock.calls)).toContain("<CbtesAsoc><CbteAsoc><Tipo>6</Tipo><PtoVta>2</PtoVta><Nro>5</Nro><Cuit>20123456786</Cuit><CbteFch>20261220</CbteFch></CbteAsoc></CbtesAsoc><Iva>");
  });
  it("will not accept a different voucher, incorrect amount, or missing CAE",async()=>{
    await expect(client(vi.fn(async()=>consult("<ImpTotal>121","<ImpTotal>999"))).consult(snapshot)).rejects.toThrow("importe");
    await expect(client(vi.fn(async()=>consult("<CbteDesde>7","<CbteDesde>8"))).consult(snapshot)).rejects.toThrow("otro comprobante");
    await expect(client(vi.fn(async()=>consult("<CodAutorizacion>12345678901234","<CodAutorizacion>1"))).consult(snapshot)).rejects.toThrow("CAE");
    const fetcher=vi.fn(async()=>consult());
    expect(await client(fetcher).consult(snapshot)).toMatchObject({status:"authorized",voucher:{cae:"12345678901234"}});
    await expect(client(fetcher).submit({...snapshot,totalCents:12200})).rejects.toThrow("importes");
  });
  it("recognizes only documented code 602 as not found, and rejects malicious XML",async()=>{
    const error=(code:number)=>soap("FECompConsultar",`<Errors><Err><Code>${code}</Code><Msg>Error</Msg></Err></Errors>`);
    expect(await client(vi.fn(async()=>error(602))).consult(snapshot)).toEqual({status:"not_found"});
    await expect(client(vi.fn(async()=>error(500))).consult(snapshot)).rejects.toThrow();
    await expect(client(vi.fn(async()=>new Response('<!DOCTYPE root [<!ENTITY x "bad">]><root>&x;</root>'))).consult(snapshot)).rejects.toThrow("DTD");
  });
  it("validates official last authorized number without guessing on errors",async()=>{
    expect(await client(vi.fn(async()=>soap("FECompUltimoAutorizado","<PtoVta>1</PtoVta><CbteTipo>6</CbteTipo><CbteNro>6</CbteNro>"))).lastAuthorized(snapshot)).toBe(6);
  });
});

describe("uncertain fiscal outcome",()=>{
  it("reserves once, marks uncertain on timeout, then consults the same frozen number; never submits again",async()=>{
    const attempt={id:"demo",state:"RESERVED" as "RESERVED"|"IN_FLIGHT"|"UNCERTAIN",snapshot};
    let existing=false;
    const client={lastAuthorized:vi.fn(async()=>6),submit:vi.fn(async()=>{throw new Error("timeout")}),consult:vi.fn(async()=>({status:"not_found" as const}))};
    const store={getOpenOrAuthorized:vi.fn(async()=>existing?attempt:null),reserve:vi.fn(async()=>{existing=true;return attempt;}),claim:vi.fn(async()=>{attempt.state="IN_FLIGHT";return true;}),markUncertain:vi.fn(async()=>{attempt.state="UNCERTAIN";}),finish:vi.fn()};
    expect(await authorizeOrReconcile({key:snapshot,client,store})).toEqual({status:"uncertain"});
    expect(await authorizeOrReconcile({key:snapshot,client,store})).toEqual({status:"uncertain"});
    expect(client.submit).toHaveBeenCalledTimes(1);
    expect(client.lastAuthorized).toHaveBeenCalledTimes(1);
    expect(client.consult).toHaveBeenCalledWith(snapshot);
    expect(store.reserve).toHaveBeenCalledWith(7);
  });
  it("does not submit after compare-and-set loses the claim",async()=>{
    const attempt={id:"demo",state:"RESERVED" as const,snapshot};
    const client={lastAuthorized:vi.fn(async()=>6),submit:vi.fn(),consult:vi.fn()};
    const store={getOpenOrAuthorized:vi.fn(async()=>attempt),reserve:vi.fn(),claim:vi.fn(async()=>false),markUncertain:vi.fn(),finish:vi.fn()};
    expect(await authorizeOrReconcile({key:snapshot,client,store})).toEqual({status:"uncertain"});
    expect(client.submit).not.toHaveBeenCalled();
  });
});
