import {describe,expect,it,vi} from "vitest";
import {lookupPadronHomologation} from "../../../../server/arca/padron";
import {createLoginTicketRequest} from "../../../../server/arca/homologation";
import {encryptTicket,decryptTicket,readEncryptionKey} from "../../../../server/arca/ticket-store";
import {randomBytes} from "node:crypto";
const taxId="30999999995",issuerTaxId="20123456786",ticket={token:"test-only-token",sign:"test-only-sign",expiresAt:new Date(Date.now()+3600_000).toISOString()};
const general=`<datosGenerales><tipoPersona>JURIDICA</tipoPersona><razonSocial>EMPRESA FICTICIA QA</razonSocial><domicilioFiscal><tipoDomicilio>FISCAL</tipoDomicilio><direccion>CALLE DEMO 1</direccion><localidad>FICTICIO</localidad><descripcionProvincia>DEMO</descripcionProvincia><codPostal>0000</codPostal><datoAdicional>NO PERSISTIR</datoAdicional></domicilioFiscal><estadoClave>ACTIVO</estadoClave><idPersona>${taxId}</idPersona><tipoClave>CUIT</tipoClave></datosGenerales>`;
const tax=(id=30,state="AC",desc="IVA")=>`<impuesto><idImpuesto>${id}</idImpuesto><estadoImpuesto>${state}</estadoImpuesto><descripcionImpuesto>${desc}</descripcionImpuesto></impuesto>`;
const response=(inner:string)=>new Response(`<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><p:getPersona_v2Response xmlns:p="http://a5.soap.ws.server.puc.sr/"><personaReturn>${inner}</personaReturn></p:getPersona_v2Response></soap:Body></soap:Envelope>`);
const lookup=(inner:string)=>lookupPadronHomologation({issuerTaxId,taxId,ticket,fetcher:vi.fn(async()=>response(inner))});
describe("direct Padrón strict normalization",()=>{
  it("only derives RI for exact CUIT, ACTIVO, VAT 30 AC and complete regime",async()=>{
    const p=await lookup(general+`<datosRegimenGeneral>${tax()}<actividad><descripcionActividad>NO PERSISTIR</descripcionActividad></actividad></datosRegimenGeneral>`);
    expect(p).toMatchObject({taxId,legalName:"EMPRESA FICTICIA QA",taxpayerStatus:"ACTIVO",taxCondition:"RESPONSABLE_INSCRIPTO",evidence:{ivaCode:30,ivaState:"AC"}});
    expect(JSON.stringify(p)).not.toContain("NO PERSISTIR");
  });
  it("does not infer RI from arbitrary description, missing status, inactive CUIT or ambiguous regimes",async()=>{
    for(const inner of [
      general+`<datosRegimenGeneral>${tax(99,"AC","IVA")}</datosRegimenGeneral>`,
      general+`<datosRegimenGeneral>${tax(30,"BD")}</datosRegimenGeneral>`,
      general.replace("ACTIVO","INACTIVO")+`<datosRegimenGeneral>${tax()}</datosRegimenGeneral>`,
      general+`<datosRegimenGeneral>${tax()}</datosRegimenGeneral><datosMonotributo>${tax(20,"AC","MONOTRIBUTO")}</datosMonotributo>`
    ])expect((await lookup(inner)).taxCondition).toBe("UNKNOWN");
  });
  it("rejects mismatched identity and incomplete constancia",async()=>{
    await expect(lookup(general.replace(taxId,"20999999999")+`<datosRegimenGeneral>${tax()}</datosRegimenGeneral>`)).rejects.toThrow("no corresponde");
    await expect(lookup(general+`<datosRegimenGeneral>${tax()}</datosRegimenGeneral><errorRegimenGeneral><error>Sin datos</error></errorRegimenGeneral>`)).rejects.toThrow("completa");
  });
  it("uses only official WSDL verified testing URL and service-specific WSAA request",async()=>{
    const fetcher=vi.fn(async()=>response(general+`<datosRegimenGeneral>${tax()}</datosRegimenGeneral>`));
    await lookupPadronHomologation({issuerTaxId,taxId,ticket,fetcher});
    expect(fetcher).toHaveBeenCalledWith("https://awshomo.afip.gov.ar/sr-padron/webservices/personaServiceA5",expect.objectContaining({redirect:"error",body:expect.stringContaining("<a5:getPersona_v2")}));
    expect(createLoginTicketRequest(new Date(),"ws_sr_constancia_inscripcion")).toContain("<service>ws_sr_constancia_inscripcion</service>");
  });
  it("does not allow the WSFE ticket ciphertext to be replayed as a Padrón ticket",()=>{
    const identity={companyId:"test-company",issuerTaxId,certificateFingerprint:"a".repeat(64)};
    const key=readEncryptionKey("v1",randomBytes(32).toString("base64"));
    const encrypted=encryptTicket(ticket,identity,key);
    expect(()=>decryptTicket(encrypted,{...identity,service:"ws_sr_constancia_inscripcion"},[key])).toThrow();
  });
});
