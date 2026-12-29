// Server only. Fixed homologation URLs; no provider proxy or production route.
import forge from "node-forge";
import { isValidCuitChecksum } from "../../src/lib/cuit";
import { SaxesParser } from "saxes";

const WSAA = "https://wsaahomo.afip.gov.ar/ws/services/LoginCms";
const WSFE = "https://wswhomo.afip.gov.ar/wsfev1/service.asmx";
const NS = "http://ar.gov.afip.dif.FEV1/";
const SOAP = "http://schemas.xmlsoap.org/soap/envelope/";
const WSAA_NS = "http://wsaa.view.sua.dvadac.desein.afip.gov";
const MAX_XML = 512 * 1024;

export interface XmlElement {
  name: string;
  uri: string;
  text: string;
  children: XmlElement[];
}

function parseXml(xml: string): XmlElement {
  if (xml.length > MAX_XML) throw new Error("Respuesta ARCA demasiado grande.");
  const roots: XmlElement[] = [];
  const stack: XmlElement[] = [];
  const parser = new SaxesParser({ xmlns: true });
  parser.on("doctype", () => { throw new Error("DTD no admitido."); });
  parser.on("opentag", (tag) => {
    if (stack.length >= 32) throw new Error("Respuesta ARCA demasiado profunda.");
    const node: XmlElement = { name: tag.local, uri: tag.uri, text: "", children: [] };
    const parent = stack.at(-1);
    if (parent) parent.children.push(node); else roots.push(node);
    stack.push(node);
  });
  parser.on("text", (value) => { if (stack.length) stack.at(-1)!.text += value; });
  parser.on("cdata", (value) => { if (stack.length) stack.at(-1)!.text += value; });
  parser.on("closetag", () => { stack.pop(); });
  parser.write(xml).close();
  if (roots.length !== 1 || stack.length !== 0) throw new Error("XML ARCA inválido.");
  return roots[0];
}
export function child(node: XmlElement, name: string, uri?: string): XmlElement | undefined {
  const matches = node.children.filter((element) => element.name === name && (uri === undefined || element.uri === uri));
  if (matches.length > 1) throw new Error("Campo ARCA duplicado.");
  return matches[0];
}
export function required(node: XmlElement, name: string, uri?: string): XmlElement {
  const value = child(node, name, uri);
  if (!value) throw new Error("Respuesta ARCA incompleta.");
  return value;
}
export function text(node: XmlElement, name: string): string {
  const value = required(node, name);
  if (value.children.length) throw new Error("Campo ARCA inválido.");
  return value.text.trim();
}
function nonnegativeInteger(value: string, maximum = 99_999_999) {
  if (!/^\d+$/.test(value)) throw new Error("Número ARCA inválido.");
  const integer = Number(value);
  if (!Number.isSafeInteger(integer) || integer > maximum) throw new Error("Número ARCA fuera de rango.");
  return integer;
}
function xmlEscape(value: string | number) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}
export function tag(name: string, value: string | number) { return `<${name}>${xmlEscape(value)}</${name}>`; }
export function envelope(body: string) {
  return `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="${SOAP}"><soap:Body>${body}</soap:Body></soap:Envelope>`;
}
function soapBody(xml: string): XmlElement {
  const root = parseXml(xml);
  if (root.name !== "Envelope" || root.uri !== SOAP) throw new Error("Respuesta SOAP inválida.");
  const body = required(root, "Body", SOAP);
  if (child(body, "Fault", SOAP)) throw new Error("ARCA devolvió un error SOAP. Consultá el estado antes de repetir una emisión.");
  return body;
}
async function readLimited(response: Response) {
  if (!response.body) throw new Error("Respuesta ARCA vacía.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0, xml = "";
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.length;
      if (bytes > MAX_XML) throw new Error("Respuesta ARCA demasiado grande.");
      xml += decoder.decode(chunk.value, { stream: true });
    }
    return xml + decoder.decode();
  } finally { await reader.cancel().catch(() => undefined); }
}

export async function postSoap(fetcher: typeof fetch, url: string, action: string, xml: string) {
  // No redirects: credentials and taxpayer information stay at the fixed official host.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetcher(url, {
      method: "POST", redirect: "error", signal: controller.signal,
      headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: `"${action}"` },
      body: xml,
    });
    if (!response.ok) throw new Error(`ARCA respondió HTTP ${response.status}.`);
    return soapBody(await readLimited(response));
  } finally { clearTimeout(timer); }
}

export type ArcaService = "wsfe" | "ws_sr_constancia_inscripcion";
export function createLoginTicketRequest(now = new Date(),service:ArcaService="wsfe"): string {
  if(service!=="wsfe"&&service!=="ws_sr_constancia_inscripcion")throw Error("Servicio WSAA no admitido.");
  const epoch = Math.floor(now.getTime() / 1000);
  if (!Number.isSafeInteger(epoch) || epoch < 0 || epoch > 4294967295) throw new Error("Reloj del servidor inválido.");
  return `<?xml version="1.0" encoding="UTF-8"?><loginTicketRequest version="1.0"><header>${tag("uniqueId", epoch)}${tag("generationTime", new Date(now.getTime() - 60_000).toISOString())}${tag("expirationTime", new Date(now.getTime() + 600_000).toISOString())}</header>${tag("service",service)}</loginTicketRequest>`;
}

export function signLoginTicketRequest(tra: string, certificatePem: string, privateKeyPem: string, now = new Date()) {
  try {
    if (certificatePem.length > 16_384 || privateKeyPem.length > 16_384) throw new Error("invalid");
    const certificate = forge.pki.certificateFromPem(certificatePem);
    const privateKey = forge.pki.privateKeyFromPem(privateKeyPem);
    if (now < certificate.validity.notBefore || now >= certificate.validity.notAfter) throw new Error("invalid");
    const publicKey = certificate.publicKey as forge.pki.rsa.PublicKey;
    if (!publicKey.n || privateKey.n.compareTo(publicKey.n) !== 0 || privateKey.e.compareTo(publicKey.e) !== 0 || privateKey.n.bitLength() < 2048) throw new Error("invalid");
    const signed = forge.pkcs7.createSignedData();
    signed.content = forge.util.createBuffer(tra, "utf8");
    signed.addCertificate(certificate);
    signed.addSigner({
      key: privateKey, certificate, digestAlgorithm: forge.pki.oids.sha256,
      authenticatedAttributes: [
        { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
        { type: forge.pki.oids.messageDigest },
        { type: forge.pki.oids.signingTime, value: now.toISOString() },
      ],
    });
    signed.sign({ detached: false });
    return forge.util.encode64(forge.asn1.toDer(signed.toAsn1()).getBytes());
  } catch { throw new Error("Certificado y clave de homologación inválidos, vencidos o incompatibles."); }
}

export interface WsaaTicket { token: string; sign: string; expiresAt: string; }
export async function loginWsaaHomologation(params: {
  certificatePem: string; privateKeyPem: string; fetcher?: typeof fetch; now?: Date; service?:ArcaService;
}): Promise<WsaaTicket> {
  const now = params.now ?? new Date();
  const signed = signLoginTicketRequest(createLoginTicketRequest(now,params.service), params.certificatePem, params.privateKeyPem, now);
  const body = await postSoap(params.fetcher ?? fetch, WSAA, "", envelope(`<loginCms xmlns="${WSAA_NS}">${tag("in0", signed)}</loginCms>`));
  const login = required(body, "loginCmsResponse", WSAA_NS);
  const response = parseXml(text(login, "loginCmsReturn"));
  if (response.name !== "loginTicketResponse") throw new Error("Ticket WSAA inválido.");
  const expiresAt = text(required(response, "header"), "expirationTime");
  const generation = text(required(response, "header"), "generationTime");
  const credentials = required(response, "credentials");
  const token = text(credentials, "token"), sign = text(credentials, "sign");
  if (!token || !sign || !Number.isFinite(Date.parse(expiresAt)) || !Number.isFinite(Date.parse(generation))
    || Date.parse(expiresAt) <= now.getTime() + 60_000 || Date.parse(generation) > now.getTime() + 60_000)
    throw new Error("Ticket WSAA inválido o vencido.");
  return { token, sign, expiresAt };
}

export interface VoucherKey { pointOfSale: number; invoiceType: 1 | 3 | 6 | 8; number: number; }
export interface InvoiceSnapshot extends VoucherKey {
  date: string; receiverDocType: 99 | 96 | 80; receiverDocNumber: string;
  receiverVatCondition: number; netCents: number; vatCents: number; totalCents: number;
  vat: { id: 3 | 4 | 5 | 6; baseCents: number; taxCents: number }[];
  related?: { pointOfSale: number; number: number; issuerTaxId: string; date: string; };
}
export interface AuthorizedVoucher { cae: string; expiresOn: string; key: VoucherKey; observations: number[]; }
type SubmitResult = { status: "authorized"; voucher: AuthorizedVoucher } | { status: "rejected"; codes: number[] };
type ConsultResult = { status: "authorized"; voucher: AuthorizedVoucher } | { status: "not_found" };

function assertKey(key: VoucherKey) {
  if (![1, 3, 6, 8].includes(key.invoiceType) || !Number.isSafeInteger(key.pointOfSale) || key.pointOfSale < 1 || key.pointOfSale > 99999
    || !Number.isSafeInteger(key.number) || key.number < 1 || key.number > 99_999_999) throw new Error("Tipo, punto de venta o número inválido.");
}
function dateValid(value: string) {
  if (!/^\d{8}$/.test(value)) return false;
  const iso = `${value.slice(0,4)}-${value.slice(4,6)}-${value.slice(6,8)}`;
  const parsed = new Date(iso + "T00:00:00Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0,10) === iso;
}
function assertCuit(cuit: string) {
  if (!/^\d{11}$/.test(cuit) || /^0+$/.test(cuit) || !isValidCuitChecksum(cuit)) throw new Error("CUIT del emisor inválida.");
}
const money = (cents: number) => (cents / 100).toFixed(2);
function cents(value: string) {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) throw new Error("Importe ARCA inválido.");
  const [integer, fraction = ""] = value.split(".");
  const amount = Number(integer) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(amount)) throw new Error("Importe ARCA inválido.");
  return amount;
}
function assertSnapshot(snapshot: InvoiceSnapshot) {
  assertKey(snapshot);
  if (!dateValid(snapshot.date) || ![99, 96, 80].includes(snapshot.receiverDocType) || !/^\d{1,11}$/.test(snapshot.receiverDocNumber)
    || (snapshot.receiverDocType === 99 && snapshot.receiverDocNumber !== "0") ||
    !Number.isSafeInteger(snapshot.receiverVatCondition) ||
    ([1, 3].includes(snapshot.invoiceType)
      ? snapshot.receiverVatCondition !== 1 || snapshot.receiverDocType !== 80 || !isValidCuitChecksum(snapshot.receiverDocNumber)
      : snapshot.receiverVatCondition !== 5))
    throw new Error("Identificación y condición del receptor inválidas para el tipo de comprobante.");
  const numbers = [snapshot.netCents, snapshot.vatCents, snapshot.totalCents, ...snapshot.vat.flatMap(v => [v.baseCents, v.taxCents])];
  if (numbers.some(n => !Number.isSafeInteger(n) || n < 0) || snapshot.totalCents <= 0
    || snapshot.netCents + snapshot.vatCents !== snapshot.totalCents
    || snapshot.vat.reduce((sum, v) => sum + v.baseCents, 0) !== snapshot.netCents
    || snapshot.vat.reduce((sum, v) => sum + v.taxCents, 0) !== snapshot.vatCents
    || new Set(snapshot.vat.map(v => v.id)).size !== snapshot.vat.length || snapshot.vat.some(v => ![3, 4, 5, 6].includes(v.id)))
    throw new Error("Los importes fiscales no cierran; no se solicitó CAE.");
  if (snapshot.invoiceType === 8 || snapshot.invoiceType === 3) {
    const related = snapshot.related;
    if (!related || !dateValid(related.date)) throw new Error("Nota de crédito sin factura asociada.");
    assertKey({ ...related, invoiceType: snapshot.invoiceType===3?1:6 }); assertCuit(related.issuerTaxId);
  } else if (snapshot.related) throw new Error("Factura con asociación inválida.");
}
function invoiceXml(snapshot: InvoiceSnapshot) {
  assertSnapshot(snapshot);
  const fields = [
    ["Concepto", 1], ["DocTipo", snapshot.receiverDocType], ["DocNro", snapshot.receiverDocNumber],
    ["CbteDesde", snapshot.number], ["CbteHasta", snapshot.number], ["CbteFch", snapshot.date],
    ["ImpTotal", money(snapshot.totalCents)], ["ImpTotConc", "0.00"], ["ImpNeto", money(snapshot.netCents)],
    ["ImpOpEx", "0.00"], ["ImpTrib", "0.00"], ["ImpIVA", money(snapshot.vatCents)], ["MonId", "PES"], ["MonCotiz", "1"],
    ["CondicionIVAReceptorId", snapshot.receiverVatCondition],
  ] as const;
  const association = snapshot.related ? `<CbtesAsoc><CbteAsoc>${tag("Tipo", snapshot.invoiceType===3?1:6)}${tag("PtoVta", snapshot.related.pointOfSale)}${tag("Nro", snapshot.related.number)}${tag("Cuit", snapshot.related.issuerTaxId)}${tag("CbteFch", snapshot.related.date)}</CbteAsoc></CbtesAsoc>` : "";
  const vat = `<Iva>${snapshot.vat.map(v => `<AlicIva>${tag("Id", v.id)}${tag("BaseImp", money(v.baseCents))}${tag("Importe", money(v.taxCents))}</AlicIva>`).join("")}</Iva>`;
  return `<FeCAEReq><FeCabReq>${tag("CantReg", 1)}${tag("PtoVta", snapshot.pointOfSale)}${tag("CbteTipo", snapshot.invoiceType)}</FeCabReq><FeDetReq><FECAEDetRequest>${fields.map(([name,value]) => tag(name,value)).join("")}${association}${vat}</FECAEDetRequest></FeDetReq></FeCAEReq>`;
}
function codes(node: XmlElement, group: string, member: string) {
  return child(node, group)?.children.filter(e => e.name === member).map(e => nonnegativeInteger(text(e,"Code"), 9_999_999)) ?? [];
}
function readCae(detail: XmlElement, key: VoucherKey, caeName: string, expiryName: string, observations: number[]) {
  const cae = text(detail, caeName), expires = text(detail, expiryName);
  if (!/^\d{14}$/.test(cae) || /^0+$/.test(cae) || !dateValid(expires)) throw new Error("ARCA no devolvió CAE y vencimiento verificables.");
  if (nonnegativeInteger(text(detail, "CbteDesde")) !== key.number || nonnegativeInteger(text(detail, "CbteHasta")) !== key.number)
    throw new Error("ARCA respondió para otro comprobante.");
  return { cae, expiresOn: `${expires.slice(0,4)}-${expires.slice(4,6)}-${expires.slice(6,8)}`, key, observations };
}
function sameAmount(detail: XmlElement, field: string, expected: number) {
  if (cents(text(detail,field)) !== expected) throw new Error("El comprobante consultado no coincide con el importe reservado.");
}

export function createWsfeHomologationClient(params: { issuerTaxId: string; ticket: WsaaTicket; fetcher?: typeof fetch; now?: () => Date }) {
  assertCuit(params.issuerTaxId);
  const getAuth = () => {
    if (!params.ticket.token || !params.ticket.sign || !Number.isFinite(Date.parse(params.ticket.expiresAt)) || Date.parse(params.ticket.expiresAt) <= (params.now?.() ?? new Date()).getTime() + 60_000) throw new Error("Ticket WSAA vencido.");
    return `<Auth>${tag("Token", params.ticket.token)}${tag("Sign", params.ticket.sign)}${tag("Cuit", params.issuerTaxId)}</Auth>`;
  };
  const call = async (operation: string, input: string) => {
    const body = await postSoap(params.fetcher ?? fetch, WSFE, NS + operation, envelope(`<${operation} xmlns="${NS}">${getAuth()}${input}</${operation}>`));
    return required(required(body, operation + "Response", NS), operation + "Result", NS);
  };
  return {
    async validateStandardAParameters(){
      const types=await call("FEParamGetTiposCbte","");
      if(codes(types,"Errors","Err").length)throw Error("ARCA no verificó tipos de comprobante.");
      const offered=required(types,"ResultGet").children.filter(e=>e.name==="CbteTipo");
      const date=(params.now?.()??new Date()).toISOString().slice(0,10).replace(/-/g,"");
      for(const type of [1,3]){
        const available=offered.some(e=>nonnegativeInteger(text(e,"Id"))===type&&text(e,"FchDesde")<=date&&(!child(e,"FchHasta")?.text.trim()||text(e,"FchHasta")>=date));
        if(!available)throw Error("ARCA no devolvió tipo estándar A vigente.");
      }
      const conditions=await call("FEParamGetCondicionIvaReceptor",tag("ClaseCmp","A"));
      if(codes(conditions,"Errors","Err").length||!required(conditions,"ResultGet").children.some(e=>e.name==="CondicionIvaReceptor"&&nonnegativeInteger(text(e,"Id"))===1&&text(e,"Cmp_Clase")==="A"))throw Error("ARCA no devolvió RI receptor para clase A.");
    },
    async lastAuthorized(key: Omit<VoucherKey, "number">) {
      assertKey({ ...key, number: 1 });
      const result = await call("FECompUltimoAutorizado", tag("PtoVta",key.pointOfSale) + tag("CbteTipo",key.invoiceType));
      if (codes(result,"Errors","Err").length || nonnegativeInteger(text(result,"PtoVta")) !== key.pointOfSale
        || nonnegativeInteger(text(result,"CbteTipo")) !== key.invoiceType) throw new Error("No se pudo verificar la numeración fiscal.");
      return nonnegativeInteger(text(result,"CbteNro"));
    },
    // Caller must reserve the exact snapshot persistently before this operation.
    async submit(snapshot: InvoiceSnapshot): Promise<SubmitResult> {
      const result = await call("FECAESolicitar", invoiceXml(snapshot));
      const header = required(result, "FeCabResp");
      if (text(header,"Cuit") !== params.issuerTaxId || nonnegativeInteger(text(header,"PtoVta")) !== snapshot.pointOfSale
        || nonnegativeInteger(text(header,"CbteTipo")) !== snapshot.invoiceType
        || nonnegativeInteger(text(header,"CantReg")) !== 1) throw new Error("Respuesta de autorización no coincide con la reserva.");
      const detail = required(required(result,"FeDetResp"),"FECAEDetResponse");
      const status = text(detail,"Resultado");
      if (nonnegativeInteger(text(detail,"CbteDesde")) !== snapshot.number
        || nonnegativeInteger(text(detail,"CbteHasta")) !== snapshot.number
        || nonnegativeInteger(text(detail,"DocTipo")) !== snapshot.receiverDocType || text(detail,"DocNro") !== snapshot.receiverDocNumber
        || nonnegativeInteger(text(detail,"Concepto")) !== 1 || text(detail,"CbteFch") !== snapshot.date) throw new Error("Respuesta para otro número de comprobante.");
      if (status === "R" && text(header,"Resultado") === "R" && !child(detail,"CAE")?.text.trim()) return {status:"rejected",codes:[...codes(result,"Errors","Err"),...codes(detail,"Observaciones","Obs")]};
      if (status !== "A" || text(header,"Resultado") !== "A") throw new Error("Resultado fiscal incierto.");
      return { status:"authorized", voucher:readCae(detail,snapshot,"CAE","CAEFchVto",codes(detail,"Observaciones","Obs")) };
    },
    async consult(snapshot: InvoiceSnapshot): Promise<ConsultResult> {
      assertSnapshot(snapshot);
      const result = await call("FECompConsultar",`<FeCompConsReq>${tag("CbteTipo",snapshot.invoiceType)}${tag("CbteNro",snapshot.number)}${tag("PtoVta",snapshot.pointOfSale)}</FeCompConsReq>`);
      const detail = child(result,"ResultGet");
      const errors = codes(result,"Errors","Err");
      // Code 602 only: comprobante inexistente. A timeout/fault/other code is never proof of absence.
      if (!detail && errors.length === 1 && errors[0] === 602) return {status:"not_found"};
      if (!detail || errors.length || text(detail,"Resultado") !== "A" || text(detail,"EmisionTipo") !== "CAE"
        || nonnegativeInteger(text(detail,"PtoVta")) !== snapshot.pointOfSale
        || nonnegativeInteger(text(detail,"CbteTipo")) !== snapshot.invoiceType
        || nonnegativeInteger(text(detail,"DocTipo")) !== snapshot.receiverDocType
        || text(detail,"DocNro") !== snapshot.receiverDocNumber
        || text(detail,"CbteFch") !== snapshot.date || text(detail,"MonId") !== "PES" || Number(text(detail,"MonCotiz")) !== 1
        || nonnegativeInteger(text(detail,"Concepto")) !== 1
        || nonnegativeInteger(text(detail,"CondicionIVAReceptorId")) !== snapshot.receiverVatCondition)
        throw new Error("Comprobante consultado no coincide con la reserva.");
      sameAmount(detail,"ImpNeto",snapshot.netCents); sameAmount(detail,"ImpIVA",snapshot.vatCents); sameAmount(detail,"ImpTotal",snapshot.totalCents);
      sameAmount(detail,"ImpTotConc",0); sameAmount(detail,"ImpOpEx",0); sameAmount(detail,"ImpTrib",0);
      const items = required(detail,"Iva").children.filter(e => e.name === "AlicIva");
      if (items.length !== snapshot.vat.length || snapshot.vat.some(v => {
        const matches = items.filter(i => nonnegativeInteger(text(i,"Id")) === v.id);
        return matches.length !== 1 || cents(text(matches[0],"BaseImp")) !== v.baseCents || cents(text(matches[0],"Importe")) !== v.taxCents;
      })) throw new Error("Alícuotas del comprobante consultado no coinciden con la reserva.");
      const related = child(detail,"CbtesAsoc")?.children ?? [];
      if (snapshot.related && (related.length !== 1 || nonnegativeInteger(text(related[0],"Tipo")) !== (snapshot.invoiceType===3?1:6)
        || nonnegativeInteger(text(related[0],"PtoVta")) !== snapshot.related.pointOfSale
        || nonnegativeInteger(text(related[0],"Nro")) !== snapshot.related.number
        || text(related[0],"Cuit") !== snapshot.related.issuerTaxId || text(related[0],"CbteFch") !== snapshot.related.date))
        throw new Error("Factura asociada no coincide con la reserva.");
      if (!snapshot.related && related.length) throw new Error("Asociación fiscal inesperada.");
      return {status:"authorized",voucher:readCae(detail,snapshot,"CodAutorizacion","FchVto",codes(detail,"Observaciones","Obs"))};
    },
  };
}
