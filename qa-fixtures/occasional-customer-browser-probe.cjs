// Synthetic read-only browser probe. Build with VITE_SUPABASE_URL=https://stock-sur-tests.invalid.
const { launch } = require("puppeteer-core");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const dist = path.resolve("dist");
const types = { ".js":"application/javascript", ".mjs":"application/javascript", ".css":"text/css", ".html":"text/html", ".svg":"image/svg+xml", ".png":"image/png", ".woff2":"font/woff2", ".json":"application/json", ".ico":"image/x-icon" };
const server = http.createServer((req,res)=>{
  let file=path.resolve(dist,"."+new URL(req.url,"http://localhost").pathname);
  if(!file.startsWith(dist+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())file=path.join(dist,"index.html");
  res.setHeader("content-type",types[path.extname(file)]||"application/octet-stream");
  res.end(fs.readFileSync(file));
});
const company="11111111-1111-4111-8111-111111111111", uid="22222222-2222-4222-8222-222222222222";
const user={id:uid,aud:"authenticated",role:"authenticated",email:"fixture@stocksur.test",app_metadata:{provider:"email",providers:["email"]},user_metadata:{},created_at:"2026-12-28T00:00:00Z"};
const exp=Math.floor(Date.now()/1000)+3600, enc=o=>Buffer.from(JSON.stringify(o)).toString("base64url");
const session={access_token:enc({alg:"HS256",typ:"JWT"})+"."+enc({sub:uid,aud:"authenticated",role:"authenticated",exp,iat:exp-3600,email:user.email})+".fake",refresh_token:"fake",expires_at:exp,expires_in:3600,token_type:"bearer",user};
const day=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Argentina/Buenos_Aires",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const dateLabel=day.split("-").reverse().join("/");
const id=n=>"44444444-4444-4444-8444-"+String(n).padStart(12,"0");
const base={company_id:company,doc_type:"REMITO",customer_id:null,customer_kind:"GENERAL",internal_remito_type:null,customer_name:"Consumidor final",point_of_sale:1,issue_date:day,created_at:day+"T12:00:00Z",status:"EMITIDO",origin_document_id:null,source_document_number_snapshot:null,technician_id:null,external_invoice_number:null,external_invoice_status:null};
const docs=[
  {...base,id:id(1),document_number:1,total:1000},
  {...base,id:id(2),document_number:2,total:0,customer_kind:"INTERNO",technician_id:id(20)},
  {...base,id:id(3),document_number:3,total:800,status:"BORRADOR"},
  {...base,id:id(4),document_number:4,total:500,status:"ANULADO"},
  {...base,id:id(5),document_number:5,total:300,doc_type:"REMITO_DEVOLUCION",origin_document_id:id(1),source_document_number_snapshot:"0001-00000001"},
];
const sales=[{id:id(10),company_id:company,customer_id:null,document_id:id(1),sold_at:day+"T12:00:00Z",business_date:day,amount_total:1000,payment_method:"POINT",receipt_kind:"REMITO",status:"COMPROBANTADA",closure_id:id(12),receipt_reference:"0001-00000001",customer_name_snapshot:null,notes:null}];
const adjustments=[{id:id(11),company_id:company,document_id:id(5),customer_id:null,refund_origin_cash_sale_id:id(10),business_date:day,closure_id:id(12),amount_total:250,signed_amount:-250,cancelled_at:null,adjustment_kind:"REMITO_DEVOLUCION"}];
const closures=[{id:id(12),company_id:company,status:"ABIERTO"}];
const invoice={id:id(13),company_id:company,source_type:"CASH_SALE_FROM_REMITO",source_id:id(10),source_remito_id:id(1),related_billing_document_id:null,document_kind:"INVOICE",invoice_type:"FACTURA_B",fiscal_status:"AUTHORIZED",total:1000,voucher_full_number:"0009-00001234",created_at:day};
const nc={...invoice,id:id(14),source_type:"CREDIT_NOTE_FROM_INVOICE",source_id:invoice.id,related_billing_document_id:invoice.id,document_kind:"CREDIT_NOTE",invoice_type:"NOTA_CREDITO_B",total:300,voucher_full_number:"0009-00001235"};
const tables={documents:docs,cash_sales:sales,cash_adjustments:adjustments,cash_closures:closures,billing_documents:[invoice,nc]};
const permissions=["customers.view","documents.view","cash.view","billing.view"];
function filterRows(rows,u){
  for(const [key,value] of u.searchParams){
    if(["select","order","offset","limit"].includes(key))continue;
    if(value.startsWith("eq."))rows=rows.filter(row=>String(row[key])===value.slice(3));
    else if(value==="is.null")rows=rows.filter(row=>row[key]===null);
    else if(value.startsWith("in.("))rows=rows.filter(row=>value.slice(4,-1).split(",").map(v=>v.replace(/^"|"$/g,"")).includes(String(row[key])));
    else if(value.startsWith("gte."))rows=rows.filter(row=>String(row[key])>=value.slice(4));
    else if(value.startsWith("lte."))rows=rows.filter(row=>String(row[key])<=value.slice(4));
  }
  return rows.sort((a,b)=>String(a.id).localeCompare(String(b.id)));
}
const origin="http://127.0.0.1:4289";
(async()=>{
  await new Promise(resolve=>server.listen(4289,"127.0.0.1",resolve));
  const browser=await launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:["--no-sandbox","--disable-gpu","--disable-background-networking","--disable-dev-shm-usage"]});
  const results=[];
  try{
    for(const [viewport,dimensions] of Object.entries({desktop:{width:1440,height:900},mobile:{width:390,height:844,isMobile:true,hasTouch:true}})){
      const page=await browser.newPage();
      await page.setViewport(dimensions);
      await page.evaluateOnNewDocument(s=>{if(!sessionStorage.getItem("qa-occasional")){localStorage.setItem("sb-stock-sur-tests-auth-token",JSON.stringify(s));sessionStorage.setItem("qa-occasional","yes");}},session);
      const errors=[],writes=[];
      let failFiscal=false;
      page.on("pageerror",error=>errors.push(error.message));
      await page.setRequestInterception(true);
      page.on("request",async req=>{
        const u=new URL(req.url());
        if(u.hostname==="127.0.0.1")return req.continue();
        if(u.hostname!=="stock-sur-tests.invalid")return req.abort();
        const resource=u.pathname.split("/").at(-1),select=u.searchParams.get("select");
        const headers={"content-type":"application/json","access-control-allow-origin":"*","access-control-allow-methods":"GET,POST,OPTIONS","access-control-allow-headers":req.headers()["access-control-request-headers"]||"authorization,apikey,content-type,x-client-info,accept,range,prefer,x-supabase-api-version","access-control-expose-headers":"content-range","content-range":"*/0"};
        if(req.method()==="OPTIONS")return req.respond({status:204,headers,body:""});
        if(req.method()!=="GET" && resource in tables)writes.push(resource);
        if(resource==="billing_documents" && failFiscal)return req.respond({status:403,headers,body:JSON.stringify({message:"QA acceso denegado"})});
        let payload=[];
        if(resource in tables){
          const rows=filterRows(tables[resource],u);
          const offset=Number(u.searchParams.get("offset")??0),limit=Number(u.searchParams.get("limit")??500);
          payload=rows.slice(offset,offset+Math.min(limit,1)); // force one-row server cap and verify complete pagination
          headers["content-range"]=payload.length?offset+"-"+(offset+payload.length-1)+"/"+rows.length:"*/"+rows.length;
        }else switch(resource){
          case "user_roles":payload=[{role:"admin"}];break;
          case "company_users":payload=select==="id"?{id:"member-1"}:[{id:"member-1",company_id:company}];break;
          case "companies":payload=[{id:company,name:"Empresa QA",slug:"demo",status:"ACTIVE"}];break;
          case "company_user_roles":payload=[{role_id:"admin-role"}];break;
          case "roles":payload=[{id:"admin-role",code:"admin"}];break;
          case "role_permissions":payload=permissions.map(p=>({role_id:"admin-role",permission_id:p}));break;
          case "permissions":payload=permissions.map(p=>({id:p,code:p}));break;
          case "company_settings":payload={company_id:company,id:1,app_name:"Stock Sur",legal_name:"Empresa QA",logo_url:null,primary_color:"#2353a6",secondary_color:"#2353a6",accent_color:"#eef3fb",quick_price_floating_enabled:false};break;
          case "get_dashboard_operational_overview":payload={actions:[],metrics:{},capabilities:{cash:true,stock:true,customers:true}};break;
          case "user":payload=user;break;
          default:payload=u.pathname.includes("/rpc/")?{}:[];
        }
        return req.respond({status:200,headers,body:JSON.stringify(payload)});
      });
      const waitText=text=>page.waitForFunction(t=>document.body.innerText.includes(t),{timeout:15000},text);
      await page.goto(origin+"/customers/occasional",{waitUntil:"domcontentloaded"});
      await waitText("2 de 2 operaciones");
      await waitText("Neto documental");
      const report=await page.evaluate(()=>document.body.innerText);
      assert(report.includes("Devolución de remito"));
      assert(!report.includes("REMITO_DEVOLUCION"));
      assert(report.includes(dateLabel));
      assert(/700,00/.test(report));
      assert(/250,00/.test(report));
      assert(!report.includes("0001-00000003"));
      assert(!report.includes("0001-00000004"));
      assert(!report.includes("0001-00000002"));
      assert(report.includes("Pendiente cierre"));
      const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth);
      assert(!overflow,viewport+" horizontal overflow");
      const tableOverflow=await page.evaluate(()=>{const table=document.querySelector('table[data-table-id=occasional-operations]');return table?Math.max(0,table.scrollWidth-table.parentElement.clientWidth):0;});
      if(process.env.OCCASIONAL_CAPTURE_DIR){fs.mkdirSync(process.env.OCCASIONAL_CAPTURE_DIR,{recursive:true});await page.screenshot({path:path.join(process.env.OCCASIONAL_CAPTURE_DIR,viewport+'.png'),fullPage:true});}
      failFiscal=true;
      await page.reload({waitUntil:"domcontentloaded"});
      await waitText("QA acceso denegado");
      const errorState=await page.evaluate(()=>document.body.innerText);
      assert(!errorState.includes("Neto documental"),"stale/zero metric on failure");
      assert(!errorState.includes("Sin operaciones comerciales"),"fake empty on failure");
      failFiscal=false;
      await page.evaluate(()=>[...document.querySelectorAll("button")].find(button=>button.textContent.trim()==="Reintentar")?.click());
      await waitText("2 de 2 operaciones");
      assert.equal(writes.length,0);
      assert.equal(errors.length,0);
      results.push({viewport,completeRecords:true,signedDocumentNet:true,actualOnlyAdjustment:true,noFakeEmptyOn403:true,retry:true,overflow,tableOverflow,pageErrors:errors,writeRequests:writes});
      await page.close();
    }
  } finally { await browser.close();server.close(); }
  console.log(JSON.stringify(results));
})().catch(error=>{console.error(error);process.exitCode=1;server.close();});
