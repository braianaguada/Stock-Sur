const {chromium} = require("playwright");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const assert = require("node:assert/strict");
const dist = path.resolve("dist"), out = path.resolve("../work-material-captures");
fs.mkdirSync(out,{recursive:true});
const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.json':'application/json','.ico':'image/x-icon'};
const server=http.createServer((req,res)=>{let f=path.resolve(dist,'.'+new URL(req.url,'http://localhost').pathname);if(!f.startsWith(dist)||!fs.existsSync(f)||!fs.statSync(f).isFile())f=path.join(dist,'index.html');res.setHeader('content-type',types[path.extname(f)]||'application/octet-stream');res.end(fs.readFileSync(f));});
const origin="http://127.0.0.1:4398";
const company="11111111-1111-4111-8111-111111111111",uid="22222222-2222-4222-8222-222222222222",orderId="33333333-3333-4333-8333-333333333333";
const user={id:uid,aud:'authenticated',role:'authenticated',email:'demo@stocksur.test',app_metadata:{provider:'email',providers:['email']},user_metadata:{},created_at:'2026-12-28T00:00:00Z'};
const exp=Math.floor(Date.now()/1000)+3600,enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const session={access_token:enc({alg:'HS256',typ:'JWT'})+'.'+enc({sub:uid,aud:'authenticated',role:'authenticated',exp,iat:exp-3600,email:user.email})+'.fake',refresh_token:'fake',expires_at:exp,expires_in:3600,token_type:'bearer',user};
const id=n=>"30000000-0000-4000-8000-"+String(n).padStart(12,"0");
const customer={id:id(100),name:"Clínica Patagonia",is_occasional:false};
const job={id:id(1),company_id:company,customer_id:customer.id,customers:customer,title:"Instalación multisplit",description:"Instalación, puesta en marcha y prueba.",status:"IN_PROGRESS",priority:"HIGH",opened_at:"2026-12-26T10:00:00Z",closed_at:null,archived_at:null,created_at:"2026-12-26T10:00:00Z",updated_at:"2026-12-29T10:00:00Z"};
const service={id:id(2),job_id:job.id,company_id:company,title:"Instalación equipo",description:"Montaje exterior",status:"IN_PROGRESS",scheduled_at:"2026-12-30T10:00:00Z"};
const tech={id:id(3),company_id:company,name:"Martín R.",is_active:true};
const fixtureRows=[["Caño cobre 1/4″","m",15,5,6,4,4000],["Aislación 1/4″","m",10,2,8,0,2000],["Soporte 450 mm","u",4,0,2,2,null]].map((a,i)=>({job_id:job.id,job_title:job.title,service_id:service.id,service_title:service.title,document_id:id(4),document_number:184,point_of_sale:1,document_status:"EMITIDO",technician_id:tech.id,line_id:id(10+i),item_id:id(20+i),description:a[0],unit:a[1],draft_quantity:a[2],delivered:a[2],returned:a[3],consumed:a[4],pending:a[5],unit_cost:a[6]}));
async function context(browser,viewport,viewer=false){
  const ctx=await browser.newContext({viewport,locale:"es-AR",reducedMotion:"reduce",hasTouch:viewport.width<500,isMobile:viewport.width<500});
  let requests=[], creations=[], issues=[], rows=fixtureRows.map(x=>({...x}));
  await ctx.addInitScript(s=>{if(!sessionStorage.getItem("purchase-qa-seeded")){localStorage.setItem('sb-stock-sur-tests-auth-token',JSON.stringify(s));sessionStorage.setItem("purchase-qa-seeded","yes")}},session);
  await ctx.route("**/*",async route=>{
    const r=route.request(),u=new URL(r.url()); if(u.hostname==="127.0.0.1")return route.continue(); if(u.hostname!=="stock-sur-tests.invalid")return route.abort();
    const headers={'content-type':'application/json','access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'authorization,apikey,content-type,x-client-info,accept,range,prefer','content-range':'0-0/0'};
    if(r.method()==="OPTIONS")return route.fulfill({status:204,headers,body:""});
    const resource=u.pathname.split("/").at(-1),select=u.searchParams.get("select");let payload=[];
    switch(resource){
      case "user_roles": payload=viewer?[{role:"user"}]:[{role:"admin"}];break;
      case "company_users": payload=select==="id"?{id:"member-1"}:[{id:"member-1",company_id:company}];break;
      case "companies": payload=[{id:company,name:"Stock Sur Demo",slug:"demo",status:"ACTIVE"}];break;
      case "company_user_permissions": payload=["view","stock","documents","create","edit","issue","docedit"].map(permission_id=>({permission_id,effect:"ALLOW"}));break;
      case "permissions": payload=[{id:"view",code:"customers.view"},{id:"stock",code:"stock.view"},{id:"documents",code:"documents.view"},{id:"create",code:"documents.create"},{id:"edit",code:"customers.edit"},{id:"issue",code:"documents.issue"},{id:"docedit",code:"documents.edit"}];break;
      case "company_settings":payload={company_id:company,id:1,app_name:"Stock Sur",legal_name:"Stock Sur Demo",logo_url:null,quick_price_floating_enabled:true,primary_color:"#2353a6",secondary_color:"#c62828",accent_color:"#eef3fb"};break;
      case "user":payload=user;break;
      case "customers":payload=[customer];break;
      case "technicians":payload=[tech];break;
      case "service_jobs":payload=[job];break;
      case "service_job_services":payload=[service];break;
      case "service_job_service_technicians":payload=[{id:id(9),company_id:company,service_id:service.id,technician_id:tech.id,technicians:tech}];break;
      case "work_material_rows":payload=rows;break;
      case "search_internal_material_items_v2":payload=[{id:id(40),name:"Filtro secador",sku:"FS-01",unit:"u",brand:"Marca QA",model:null,attributes:"LEGADO OCULTO QA",stock:10,characteristics_v2:[{key:"diametro",label:"Diámetro",value:"1/4",unit:null,commercial:true,order:20},{key:"privado",label:"Nota interna",value:"PRIVADO OCULTO QA",unit:null,commercial:false,order:30}]}];break;
      case "create_work_material_withdrawal":{const body=r.postDataJSON();creations.push(body);assert.equal(body.p_service_id,service.id);assert.equal(body.p_technician_id,tech.id);assert.deepEqual(body.p_lines,[{item_id:id(40),quantity:3}]);payload=id(90);rows.push({...fixtureRows[0],document_id:payload,document_number:null,document_status:"BORRADOR",line_id:id(91),item_id:id(40),description:"Filtro secador · Marca QA · Diámetro: 1/4",unit:"u",draft_quantity:3,delivered:0,returned:0,consumed:0,pending:0,unit_cost:null});break;}
      case "issue_document":{const body=r.postDataJSON();issues.push(body);assert.equal(body.p_document_id,id(90));rows=rows.map(row=>row.document_id===id(90)?{...row,document_status:"EMITIDO",document_number:185,delivered:3,pending:3}:row);payload={id:id(90),status:"EMITIDO"};break;}
      case "confirm_work_material":{const body=r.postDataJSON(); requests.push(body); rows=rows.map(x=>x.line_id===body.p_line_id?{...x,consumed:body.p_consumed,pending:x.delivered-x.returned-body.p_consumed}:x);payload=null;break;}
      default:payload=u.pathname.includes("/rpc/")?{}:[];
    }
    return route.fulfill({status:200,headers,body:JSON.stringify(payload)});
  });
  return {ctx,requests,creations,issues};
}
(async()=>{await new Promise(r=>server.listen(4398,"127.0.0.1",r));const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/tmp/chromium",headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});const results=[];
try{
for(const [size,viewport] of Object.entries({desktop:{width:1440,height:900},mobile:{width:390,height:844}})){
const f=await context(browser,viewport);const page=await f.ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));
await page.goto(origin+"/service-jobs?jobId="+job.id,{waitUntil:"domcontentloaded"});
await page.getByText("Caño cobre 1/4″",{exact:true}).filter({visible:true}).first().waitFor({timeout:20000});
await page.screenshot({path:path.join(out,size+"-trabajos.png"),fullPage:true});
const verify=page.getByRole("button",{name:"Verificar",exact:true}).first();await verify.click();
await page.getByLabel("Consumo real total *").fill("8");await page.getByLabel("Evidencia u observación *").fill("Parte firmado fixture");
await page.screenshot({path:path.join(out,size+"-verificar.png")});
await Promise.all([page.waitForResponse(r=>r.url().includes("/rpc/confirm_work_material")&&r.status()===200),page.getByRole("button",{name:"Confirmar",exact:true}).click()]);assert.equal(f.requests.length,1);
await page.reload({waitUntil:"domcontentloaded"});await page.getByText("Caño cobre 1/4″",{exact:true}).filter({visible:true}).first().waitFor({timeout:20000});
assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
await page.getByRole("button",{name:"Nuevo retiro interno",exact:true}).click();
await page.getByRole("combobox",{name:"Servicio",exact:true}).click();
await page.getByRole("option",{name:"Instalación equipo",exact:true}).click();
await page.getByRole("combobox",{name:"Técnico receptor",exact:true}).click();
await page.getByRole("option",{name:"Martín R.",exact:true}).click();
await page.getByLabel("Materiales del catálogo").fill("Filtro");
await page.getByText("Filtro secador · Marca QA · Diámetro: 1/4",{exact:true}).waitFor();assert.equal(await page.getByText("LEGADO OCULTO QA",{exact:false}).count(),0);assert.equal(await page.getByText("PRIVADO OCULTO QA",{exact:false}).count(),0);
await page.getByRole("button",{name:"Agregar",exact:true}).click();
await page.getByLabel("Cantidad Filtro secador · Marca QA · Diámetro: 1/4").fill("3");
await page.screenshot({path:path.join(out,size+"-retiro.png")});
await Promise.all([page.waitForResponse(r=>r.url().includes("/rpc/create_work_material_withdrawal")&&r.status()===200),page.getByRole("button",{name:"Guardar borrador",exact:true}).click()]);
assert.equal(f.creations.length,1);assert.equal(f.issues.length,0);
await page.getByRole("button",{name:"Emitir",exact:true}).waitFor();
await page.reload({waitUntil:"domcontentloaded"});
await page.getByRole("button",{name:"Emitir",exact:true}).click();
await page.getByRole("button",{name:"Emitir retiro",exact:true}).waitFor();
await page.screenshot({path:path.join(out,size+"-emitir.png")});
await Promise.all([page.waitForResponse(r=>r.url().includes("/rpc/issue_document")&&r.status()===200),page.getByRole("button",{name:"Emitir retiro",exact:true}).click()]);
assert.equal(f.issues.length,1);
await page.getByText("Filtro secador · Marca QA · Diámetro: 1/4",{exact:true}).filter({visible:true}).first().waitFor();assert.equal(await page.getByText("LEGADO OCULTO QA",{exact:false}).count(),0);
await page.goto(origin+"/technicians?tab=materials",{waitUntil:"domcontentloaded"});await page.getByText("Caño cobre 1/4″",{exact:true}).filter({visible:true}).first().waitFor({timeout:20000});
await page.screenshot({path:path.join(out,size+"-tecnicos.png"),fullPage:true});
assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.equal(errors.length,0);results.push({size,errors,consumptionWrites:f.requests.length,drafts:f.creations.length,issues:f.issues.length,overflow:false});
await f.ctx.close();}
console.log(results);fs.writeFileSync(path.join(out,"result.json"),JSON.stringify(results,null,2));
}finally{await browser.close();server.close()}})().catch(e=>{console.error(e);process.exitCode=1;server.close()});
