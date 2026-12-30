// Synthetic QA only. Build with VITE_SUPABASE_URL=https://stock-sur-tests.invalid and a fixture key.
// Intercepts all non-local requests and never loads live credentials or records.

const {launch}=require("puppeteer-core"),fs=require("node:fs"),http=require("node:http"),path=require("node:path"),assert=require("node:assert/strict"),ts=require("typescript");
const out=path.resolve(process.env.VISUAL_QA_OUTPUT||"../stock-sur-visual-qa-20261230"),dist=path.resolve("dist");
fs.mkdirSync(out,{recursive:true});
const origin="http://127.0.0.1:4479";
const types={".js":"text/javascript",".mjs":"text/javascript",".css":"text/css",".html":"text/html",".svg":"image/svg+xml",".png":"image/png",".woff2":"font/woff2",".json":"application/json"};
const server=http.createServer((req,res)=>{let f=path.resolve(dist,"."+new URL(req.url,origin).pathname);if(!f.startsWith(dist+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile())f=path.join(dist,"index.html");res.setHeader("content-type",types[path.extname(f)]||"application/octet-stream");res.end(fs.readFileSync(f));});
const company="11111111-1111-4111-8111-111111111111",company2="99999999-9999-4999-8999-999999999999",uid="22222222-2222-4222-8222-222222222222";
const companyName="Empresa de Refrigeración Industrial y Servicios Patagonia Austral";
const user={id:uid,aud:"authenticated",role:"authenticated",email:"demo@stocksur.test",app_metadata:{provider:"email",providers:["email"]},user_metadata:{},created_at:"2026-12-28T00:00:00Z"};
const exp=Math.floor(Date.now()/1000)+3600,enc=o=>Buffer.from(JSON.stringify(o)).toString("base64url");
const session={access_token:enc({alg:"HS256",typ:"JWT"})+"."+enc({sub:uid,aud:"authenticated",role:"authenticated",exp,iat:exp-3600,email:user.email})+".fake",refresh_token:"fake",expires_at:exp,expires_in:3600,token_type:"bearer",user};
const id=n=>"30000000-0000-4000-8000-"+String(n).padStart(12,"0");
const item={id:id(1),company_id:company,sku:"81040501116849999999999999",name:"Manguera QA",supplier:"Proveedor QA",brand:"Marca QA",model:"X200",unit:"m",category:"Cañería",attributes:"2 mm",description:"Descripción de prueba",is_active:true,demand_profile:"MEDIUM",demand_monthly_estimate:0,stock:1.5,base_cost:1000,cost_known:true,main_price_original:2000,main_price_list_name:"Consumidor Final",main_price_override:2000,main_price_manual_enabled:true,main_price_freight_pct:10,main_price_tax_pct:21,main_price_pending:false};
const order={id:id(2),company_id:company,supplier_id:id(3),source_catalog_version_id:null,order_number:104,status:"SENT",receipt_status:"PARTIAL",supplier_name_snapshot:"Proveedor QA",notes:null,vat_rate_snapshot:21,freight_rate_snapshot:0,totals_by_currency:{ARS:1800},created_at:"2026-12-29T10:30:00Z",updated_at:"2026-12-29T10:30:00Z",created_by:uid};
const pricing={item_id:item.id,sku:item.sku,name:item.name,brand:item.brand,attributes:item.attributes,model:item.model,category:item.category,unit:item.unit,previous_base_cost:900,base_cost:1000,cost_known:true,cost_variation_pct:11.1,updated_at:"2026-12-29T10:30:00Z",updated_by:uid,stock:1.5,calculated_price:2000,final_price_override:null,manual_price_enabled:false,needs_recalculation:false};
const moduleExports={};new Function("exports",ts.transpileModule(fs.readFileSync("src/lib/companyTheme.ts","utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(moduleExports);
const theme=dark=>moduleExports.buildCompanyThemePayload(dark?"premium-dark":"professional",dark?"#4f7cff":"#2353a6");
async function mock(page,dark=false,restricted=false){
 const errors=[],writes=[];
 await page.evaluateOnNewDocument(s=>{if(!sessionStorage.getItem("visual-qa-seeded")){localStorage.setItem("sb-stock-sur-tests-auth-token",JSON.stringify(s));sessionStorage.setItem("visual-qa-seeded","yes");}},session);
 await page.setRequestInterception(true);page.on("pageerror",e=>errors.push(e.message));
 page.on("request",async req=>{
  try{
   const url=new URL(req.url());if(url.hostname==="127.0.0.1")return req.continue();
   if(url.hostname!=="stock-sur-tests.invalid")return req.abort();
   const headers={"access-control-allow-origin":"*","access-control-allow-methods":"GET,HEAD,POST,OPTIONS","access-control-allow-headers":req.headers()["access-control-request-headers"]||"authorization,apikey,content-type,x-client-info,accept,range,prefer","access-control-expose-headers":"content-range","content-range":"0-0/0"};
   if(req.method()==="OPTIONS")return req.respond({status:204,headers,body:""});
   const resource=url.pathname.split("/").at(-1),select=url.searchParams.get("select");
   let payload=[];
   const permissions=restricted?[{id:"p1",code:"cash.view"},{id:"p2",code:"documents.view"}]:[];
   switch(resource){
    case "user_roles":payload=restricted?[{role:"user"}]:[{role:"admin"}];break;
    case "company_users":payload=select==="id"?{id:"member-1"}:[{id:"member-1",company_id:company},{id:"member-2",company_id:company2}];break;
    case "companies":payload=[{id:company,name:companyName,slug:"demo",status:"ACTIVE"},{id:company2,name:"Empresa segunda",slug:"segunda",status:"ACTIVE"}];break;
    case "user":payload=user;break;
    case "company_user_permissions":payload=permissions.map(x=>({permission_id:x.id,effect:"ALLOW"}));break;
    case "permissions":payload=permissions;break;
    case "company_settings":payload={company_id:company,id:1,app_name:"Stock Sur",legal_name:companyName,logo_url:null,quick_price_floating_enabled:true,...theme(dark)};break;
    case "supplier_purchase_orders":payload=[order];headers["content-range"]="0-0/1";break;
    case "suppliers":payload=[{id:order.supplier_id,company_id:company,name:order.supplier_name_snapshot,is_active:true}];break;
    case "list_items_page":payload={items:[item],total:1,page:1,totalItems:1,totalPages:1,stats:{total:1,active:1,inStock:1,noStock:0},categories:["Cañería"],suppliers:["Proveedor QA"]};break;
    case "get_stock_overview":payload=[{item_id:item.id,item_name:item.name,item_sku:item.sku,item_unit:item.unit,item_brand:item.brand,item_model:item.model,item_attributes:item.attributes,item_category:item.category,total:item.stock,avg_daily_out_30d:0,avg_daily_out_90d:0,avg_daily_out_365d:0,demand_daily:0,days_of_cover:null,months_of_cover_low_rotation:null,health:"GRAY",low_rotation:false,demand_profile:"MEDIUM",demand_monthly_estimate:0}];break;
    case "list_stock_movements_page":payload={items:[{id:id(4),item_id:item.id,type:"IN",quantity:1.5,reference:"QA movimiento",created_by:uid,created_by_name:"QA operador",created_at:"2026-12-28T12:00:00Z",items:{name:item.name,sku:item.sku,unit:item.unit,attributes:item.attributes}}],total:1,page:1,totalItems:1,totalPages:1};break;
    case "list_pricing_items_page":payload={items:[pricing],total:1,page:1,totalItems:1,totalPages:1};break;
    case "price_lists":payload=[];break;
    case "get_dashboard_operational_overview":payload={actions:[],metrics:{},capabilities:{cash:true,stock:!restricted,customers:!restricted}};break;
    case "get_dashboard_business_insights":payload={};break;
    case "get_dashboard_timeseries":payload={metricVersion:2,buckets:[],paymentMethods:[]};break;
    case "get_remito_workflow_capability":payload={version:1,can_create:!restricted,can_edit:!restricted,can_issue:!restricted};break;
    case "list_documents_page":payload={rows:[],total:0,page:1};break;
    default:payload=url.pathname.includes("/rpc/")?{}:[];break;
   }
   if(["PATCH","DELETE","PUT"].includes(req.method())||(req.method()==="POST"&&(url.pathname.includes("/rpc/")?/^(register|create|save|delete|update|apply|reserve|transition|cancel|close|set|submit)_/.test(resource):resource!=="user"&&resource!=="token"))){writes.push(resource);}
   if(req.method()==="HEAD")return req.respond({status:200,headers,body:""});
   return req.respond({status:200,contentType:"application/json",headers,body:JSON.stringify(payload)});
  }catch(e){errors.push(String(e));try{await req.abort()}catch{}}
 });
 return {errors,writes};
}
async function visibleText(page,t){try{await page.waitForFunction(t=>document.body.innerText.includes(t),{timeout:15000},t)}catch(e){console.error("WAIT",t,page.url(),await page.evaluate(()=>document.body.innerText.slice(0,1200)));throw e}}
async function button(page,label){await page.waitForFunction(label=>[...document.querySelectorAll("button")].some(e=>(e.getAttribute("aria-label")||e.innerText.trim())===label&&!e.disabled&&e.getClientRects().length),{timeout:15000},label);await page.evaluate(label=>[...document.querySelectorAll("button")].find(e=>(e.getAttribute("aria-label")||e.innerText.trim())===label&&!e.disabled&&e.getClientRects().length).click(),label)}
async function tab(page,label){await page.waitForFunction(label=>[...document.querySelectorAll('[role="tab"]')].some(e=>e.innerText.trim()===label&&e.getClientRects().length),{timeout:15000},label);await page.evaluate(label=>[...document.querySelectorAll('[role="tab"]')].find(e=>e.innerText.trim()===label&&e.getClientRects().length).setAttribute("data-qa-tab","target"),label);await page.click('[data-qa-tab="target"]');await page.evaluate(()=>document.querySelector('[data-qa-tab="target"]')?.removeAttribute("data-qa-tab"))}
async function assertNoOverflow(page,label){const geometry=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth}));assert(geometry.scroll<=geometry.width+1,label+" "+JSON.stringify(geometry));}
async function screenshot(page,name){await new Promise(r=>setTimeout(r,230));await page.screenshot({path:path.join(out,name+".png")})}
(async()=>{
 await new Promise(r=>server.listen(4479,"127.0.0.1",r));
 const browser=await launch({executablePath:process.env.CHROMIUM_PATH||"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true,args:["--disable-gpu","--no-sandbox","--disable-background-networking"]});
 try{
  for(const [mode,viewport,dark] of [["desktop-light",{width:1440,height:900},false],["desktop-dark",{width:1280,height:800},true],["tablet-light",{width:768,height:1000},false],["mobile-dark",{width:390,height:844,isMobile:true,hasTouch:true},true],["mobile-320",{width:320,height:740,isMobile:true,hasTouch:true},false]]){
   if(process.env.VISUAL_QA_MODE && process.env.VISUAL_QA_MODE !== mode)continue;console.log("starting",mode);const ctx=await browser.createBrowserContext(),page=await ctx.newPage();await page.setViewport(viewport);const state=await mock(page,dark,false);
   await page.goto(origin+"/items",{waitUntil:"domcontentloaded"});await visibleText(page,"Manguera QA");
   await page.waitForFunction(()=>document.querySelector('[aria-label="Empresa activa"]')?.textContent.includes("Empresa de Refrigeración"));
   assert.equal(await page.evaluate(()=>document.documentElement.classList.contains("dark")),dark);
   await assertNoOverflow(page,mode+" items");
   assert.equal(await page.evaluate(()=>{const span=document.querySelector('[aria-label="Empresa activa"] span');return span.scrollHeight>span.clientHeight+1}),false);
   if(viewport.isMobile){
    const result=await page.evaluate(()=>{const card=document.querySelector('[data-testid="item-mobile-card"]'),selector=document.querySelector('[aria-label="Empresa activa"]'),span=selector.querySelector("span");return {low:card.innerText.match(/Stock bajo/g)?.length??0,companyWidth:selector.getBoundingClientRect().width,companyText:span.textContent,companyCut:span.scrollHeight>span.clientHeight+1};});
    assert.equal(result.low,1);assert.equal(result.companyText,companyName);assert.equal(result.companyCut,false);assert(result.companyWidth>viewport.width-35);
   }
   const pills=await page.evaluate(()=>[...document.querySelectorAll('.ui-pill')].filter(p=>p.getClientRects().length&&p.innerText==="Stock bajo").map(p=>({height:p.getBoundingClientRect().height,radius:getComputedStyle(p).borderRadius,tone:p.dataset.pillTone})));
   assert(pills.length>0);assert(pills.every(p=>Math.abs(p.height-24)<0.1&&p.radius==="7px"&&p.tone==="warning"),JSON.stringify(pills));
   await screenshot(page,mode+"-items");
   if(viewport.isMobile){await page.evaluate(()=>document.querySelector('[data-testid="item-mobile-card"]').scrollIntoView({block:"center"}));await screenshot(page,mode+"-items-card");}
   await page.goto(origin+"/settings?section=brand-settings",{waitUntil:"domcontentloaded"});await visibleText(page,"Apariencia");
   await page.waitForFunction(()=>[...document.querySelectorAll('[role="tab"]')].some(e=>e.innerText==="Apariencia"&&e.getAttribute("aria-selected")==="true"));
   await assertNoOverflow(page,mode+" settings appearance");
   assert.deepEqual(await page.evaluate(()=>{const panel=document.querySelector('[data-testid="settings-visual-preview"]');const bound=panel.getBoundingClientRect();return [...panel.querySelectorAll("div,p")].filter(e=>{const r=e.getBoundingClientRect();return r.right>bound.right+1||r.left<bound.left-1}).map(e=>e.textContent.slice(0,80))}),[],mode+" settings preview internal overflow");
   if(viewport.isMobile){
    const tabs=await page.evaluate(()=>[...document.querySelectorAll('[role="tab"]')].map(e=>({label:e.innerText,left:e.getBoundingClientRect().left,right:e.getBoundingClientRect().right})));
    assert(tabs.every(t=>t.left>=0&&t.right<=viewport.width),JSON.stringify(tabs));
   }
   await screenshot(page,mode+"-settings");
   if(viewport.isMobile){await page.evaluate(()=>[...document.querySelectorAll("p,h3")].find(e=>e.innerText.trim()==="Vista previa del sistema")?.scrollIntoView({block:"center"}));await screenshot(page,mode+"-settings-preview");}
   await tab(page,"Operación");await page.waitForFunction(()=>new URL(location.href).searchParams.get("section")==="operation-settings");
   await page.reload({waitUntil:"domcontentloaded"});await page.waitForFunction(()=>[...document.querySelectorAll('[role="tab"]')].some(e=>e.innerText==="Operación"&&e.getAttribute("aria-selected")==="true"));
   await page.goto(origin+"/purchase-orders",{waitUntil:"domcontentloaded"});await visibleText(page,"OC #104");await assertNoOverflow(page,mode+" purchase list");await screenshot(page,mode+"-purchases");
   const compact=await page.evaluate(()=>Array.from(document.querySelectorAll(".page-actions button")).filter(e=>e.getClientRects().length).map(e=>e.getAttribute("aria-label")||e.innerText));
   assert.deepEqual(compact,["Nueva orden de compra","Más acciones de compras"]);
   await button(page,"Más acciones de compras");await visibleText(page,"Facturas y costos");await visibleText(page,"Cuenta de proveedor");await visibleText(page,"Devoluciones a proveedor");await screenshot(page,mode+"-purchase-actions");await button(page,"Facturas y costos");await page.waitForFunction(()=>new URL(location.href).searchParams.get("intake")==="costs");await page.waitForFunction(()=>[...document.querySelectorAll('[role="dialog"]')].some(e=>e.innerText.includes("Conciliá una factura")));await button(page,"Cerrar");await page.waitForFunction(()=>!new URL(location.href).searchParams.has("intake"));
   await page.goto(origin+"/stock",{waitUntil:"domcontentloaded"});await tab(page,"Movimientos");await visibleText(page,"QA movimiento");await assertNoOverflow(page,mode+" movements");await screenshot(page,mode+"-movements");
   await page.goto(origin+"/price-lists",{waitUntil:"domcontentloaded"});await tab(page,"Precios base");await visibleText(page,"Manguera QA");await assertNoOverflow(page,mode+" price list");await screenshot(page,mode+"-price");
   assert.deepEqual(state.errors,[]);assert.deepEqual(state.writes,[]);console.log(JSON.stringify({mode,settingsRefresh:true,purchaseActions:compact,stockPills:pills,overflow:false,writes:state.writes,errors:state.errors}));await ctx.close();
  }
  const ctx=await browser.createBrowserContext(),page=await ctx.newPage();await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true});const state=await mock(page,true,true);await page.goto(origin+"/settings",{waitUntil:"domcontentloaded"});await visibleText(page,"Sin permisos");await page.waitForFunction(()=>document.querySelector('[aria-label^="Abrir módulos"]'));
  const label=await page.evaluate(()=>document.querySelector('[aria-label^="Abrir módulos"]').getAttribute("aria-label"));await button(page,label);await visibleText(page,"COMERCIAL");const links=await page.evaluate(()=>[...document.querySelectorAll('[role="dialog"] a')].map(a=>a.getAttribute("href")));assert(links.includes("/cash")&&links.includes("/documents"));assert(!links.includes("/stock")&&!links.includes("/suppliers")&&!links.includes("/price-lists"));await screenshot(page,"restricted-modules");assert.deepEqual(state.errors,[]);assert.deepEqual(state.writes,[]);console.log(JSON.stringify({restricted:true,links}));await ctx.close();
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;server.close()});
