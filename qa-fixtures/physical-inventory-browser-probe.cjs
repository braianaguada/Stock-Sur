const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const fs = require("node:fs"), http = require("node:http"), path = require("node:path"), assert = require("node:assert/strict");
const dist=path.resolve("dist"), out=path.resolve(process.env.PHYSICAL_QA_OUT || "/tmp/physical-inventory-browser");
fs.mkdirSync(out,{recursive:true});
const port=4328, origin=`http://127.0.0.1:${port}`;
const types={".js":"text/javascript",".css":"text/css",".html":"text/html",".svg":"image/svg+xml",".png":"image/png",".woff2":"font/woff2",".json":"application/json",".ico":"image/x-icon"};
const server=http.createServer((req,res)=>{
  let file=path.resolve(dist,"."+new URL(req.url,origin).pathname);
  if(!file.startsWith(dist)||!fs.existsSync(file)||!fs.statSync(file).isFile()) file=path.join(dist,"index.html");
  res.setHeader("content-type",types[path.extname(file)]||"application/octet-stream");res.end(fs.readFileSync(file));
});
const company="11111111-1111-4111-8111-111111111111",uid="22222222-2222-4222-8222-222222222222";
const user={id:uid,aud:"authenticated",role:"authenticated",email:"demo@stocksur.test",app_metadata:{provider:"email",providers:["email"]},user_metadata:{},created_at:"2026-12-28T00:00:00Z"};
const exp=Math.floor(Date.now()/1000)+3600,enc=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
const session={access_token:enc({alg:"HS256",typ:"JWT"})+"."+enc({sub:uid,aud:"authenticated",role:"authenticated",exp,iat:exp-3600,email:user.email})+".fake",refresh_token:"fake",expires_at:exp,expires_in:3600,token_type:"bearer",user};
const date="2026-12-29T12:00:00Z";
const catalog=[
 ["Compresor 3/4 HP","0001","un",3],["Caño de cobre 3/8","0002","m",1.25],["Motor ventilador","0003","un",1],
 ["Capacitor 35 µF","0004","un",5],["Válvula de servicio","0005","un",3],["Aislación térmica","0006","m",2],
].map(([name,sku,unit,total],i)=>({item_id:"30000000-0000-4000-8000-"+String(i+1).padStart(12,"0"),item_name:name,item_sku:sku,item_unit:unit,item_supplier:"Proveedor ficticio",item_brand:null,item_model:null,item_attributes:null,item_category:"Refrigeración",total,avg_daily_out_30d:1,avg_daily_out_90d:1,avg_daily_out_365d:1,demand_daily:1,days_of_cover:total,months_of_cover_low_rotation:null,health:"GREEN",low_rotation:false,demand_profile:"MEDIUM",demand_monthly_estimate:null}));
const variants={desktop:{viewport:{width:1440,height:900}},mobile:{viewport:{width:390,height:844},isMobile:true,hasTouch:true}};
const initialCount=()=>({id:"40000000-0000-4000-8000-000000000001",title:"Inventario parcial · Depósito",blind:false,status:"DRAFT",revision:0,created_at:date,updated_at:date,closed_at:null,reason:null,lines:catalog.map(row=>({item_id:row.item_id,item_name:row.item_name,item_sku:row.item_sku,unit:row.item_unit,baseline_quantity:String(row.total),counted_quantity:null,difference:null,counted_at:null,baseline_at:date,stale:false,item_available:true,movement_id:null}))});
async function fixture(browser,variant,role="admin",initial=null,failCreate=false){
 const state={count:initial,requests:[],writes:[],createFail:failCreate,applyFail:false,listFail:false};
 const ctx=await browser.newContext({...variant,locale:"es-AR",reducedMotion:"reduce"});
 await ctx.addInitScript(s=>{if(!sessionStorage.getItem("qa-physical-seeded")){localStorage.setItem("sb-stock-sur-tests-auth-token",JSON.stringify(s));sessionStorage.setItem("qa-physical-seeded","1")}},session);
 await ctx.route("**/*",async route=>{
  const req=route.request(),u=new URL(req.url());if(u.hostname==="127.0.0.1")return route.continue();if(u.hostname!=="stock-sur-tests.invalid")return route.abort();
  const h={"content-type":"application/json","access-control-allow-origin":"*","access-control-allow-methods":"GET,POST,OPTIONS","access-control-allow-headers":"authorization,apikey,content-type,x-client-info,accept,range,prefer","content-range":"0-0/0"};
  if(req.method()==="OPTIONS")return route.fulfill({status:204,headers:h,body:""});
  const res=u.pathname.split("/").at(-1),sel=u.searchParams.get("select");let body=[];
  const args=req.method()==="POST"?req.postDataJSON():null;
  if(u.pathname.includes("/rpc/"))state.requests.push({res,args});
  const fail=(status,message,code)=>route.fulfill({status,headers:h,body:JSON.stringify({message,code})});
  switch(res){
   case "user_roles":body=role==="admin"?[{role:"admin"},{role:"superadmin"}]:[{role:"user"}];break;
   case "company_user_permissions":body=role==="reader"?[{permission_id:"stock-view",effect:"ALLOW"}]:[];break;
   case "permissions":body=[{id:"stock-view",code:"stock.view"}];break;
   case "company_users":body=sel==="id"?{id:"fixture-member"}:[{id:"fixture-member",company_id:company}];break;
   case "companies":body=[{id:company,name:"Empresa Demo",slug:"empresa-demo",status:"ACTIVE"}];break;
   case "company_settings":body={company_id:company,id:1,app_name:"Stock Sur",legal_name:"Empresa Demo",logo_url:null,quick_price_floating_enabled:false,primary_color:"#2353a6",secondary_color:"#c62828",accent_color:"#eef3fb"};break;
   case "get_stock_overview":body=catalog;break;
   case "list_stock_movements_page":body={items:[],page:1,total:0};break;
   case "list_physical_inventory_counts":{
    if(state.listFail)return fail(503,"Fixture: sin conexión","PGRST202");
    const c=state.count;body={items:c?[{id:c.id,title:c.title,blind:c.blind,status:c.status,revision:c.revision,created_at:c.created_at,updated_at:c.updated_at,closed_at:c.closed_at,total:c.lines.length,counted:c.lines.filter(x=>x.counted_quantity!==null).length}]:[],page:1,total:c?1:0};break;
   }
   case "get_physical_inventory_count":body=state.count;if(!body||args.p_count_id!==body.id)return fail(403,"Conteo no disponible","42501");break;
   case "create_physical_inventory_count":{
    state.writes.push({res,args});if(!state.count){state.count={...initialCount(),id:args.p_count_id,title:args.p_title,blind:args.p_blind,lines:initialCount().lines.filter(x=>args.p_item_ids.includes(x.item_id))};}
    assert.equal(state.count.id,args.p_count_id);body=state.count.id;
    if(state.createFail){state.createFail=false;return fail(503,"Respuesta perdida tras crear","fixture_response_lost")}break;
   }
   case "save_physical_inventory_count":{
    state.writes.push({res,args});assert.equal(state.count.revision,args.p_revision);for(const [id,q] of Object.entries(args.p_quantities)){const l=state.count.lines.find(x=>x.item_id===id);l.counted_quantity=q;l.difference=q===null?null:String(Number(q)-Number(l.baseline_quantity));l.counted_at=q===null?null:date;}
    body=++state.count.revision;break;
   }
   case "refresh_physical_inventory_baselines":{
    state.writes.push({res,args});assert.equal(state.count.revision,args.p_revision);for(const l of state.count.lines.filter(x=>x.stale)){l.stale=false;l.counted_quantity=null;l.difference=null;l.baseline_quantity=String(Number(l.baseline_quantity)+1);}body=++state.count.revision;break;
   }
   case "apply_physical_inventory_count":{
    state.writes.push({res,args});assert(state.count.lines.every(x=>!x.stale&&x.counted_quantity!==null));assert.equal(state.count.revision,args.p_revision);
    state.count.status="APPLIED";state.count.closed_at=date;state.count.reason=args.p_reason;state.count.revision++;
    const changed=state.count.lines.filter(x=>Number(x.difference)!==0);changed.forEach(x=>x.movement_id=x.item_id);
    body={adjusted:changed.length,already_applied:false};
    if(state.applyFail){state.applyFail=false;return fail(503,"Respuesta perdida tras aplicar","fixture_response_lost")}break;
   }
   case "user":body=user;break;
   default:body=u.pathname.includes("/rpc/")?{}:[];
  }
  if(req.method()!=="GET"&&u.pathname.includes("/rest/v1/")&&!u.pathname.includes("/rpc/"))state.writes.push({res,args});
  return route.fulfill({status:200,headers:h,body:JSON.stringify(body)});
 });
 return {ctx,state};
}
async function screenshot(page,name){await page.evaluate(()=>{document.activeElement?.blur(); window.scrollTo(0,0);}); await page.waitForTimeout(120); await page.screenshot({path:path.join(out,name+".png"),fullPage:true});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,"horizontal overflow");}
(async()=>{await new Promise(resolve=>server.listen(port,"127.0.0.1",resolve));const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/tmp/chromium",headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});const results=[];
try {
 for(const [name,variant] of Object.entries(variants)){
  const {ctx,state}=await fixture(browser,variant,"admin",null,true);const page=await ctx.newPage();let errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.goto(origin+"/stock?itemId="+catalog[0].item_id+"&tab=current",{waitUntil:"domcontentloaded"});
  await page.getByRole("tab",{name:"Inventario físico",exact:true}).click({timeout:20000});
  await page.waitForURL(origin+"/stock");
  await page.getByRole("button",{name:"Nuevo conteo",exact:true}).click();
  await page.getByLabel("Nombre del lote").fill("Inventario parcial · Depósito");
  await page.getByLabel("Conteo ciego (sin mostrar stock al contar)").click();
  for(const row of catalog){
    await page.getByRole("textbox",{name:"Buscar producto para conteo"}).fill(row.item_sku);
    await page.getByRole("button",{name:"Agregar SKU exacto"}).click();
  }
  await page.getByRole("button",{name:"Crear borrador",exact:true}).click();
  await page.getByRole("button",{name:"Reintentar creación",exact:true}).waitFor();
  await page.reload({waitUntil:"domcontentloaded"});
  await page.getByText("Se recuperó una solicitud pendiente",{exact:false}).waitFor();
  await page.getByRole("button",{name:"Reintentar creación",exact:true}).click();
  await page.getByRole("button",{name:"Guardar borrador",exact:true}).waitFor({timeout:15000});
  const creates=state.writes.filter(x=>x.res==="create_physical_inventory_count");assert.equal(creates.length,2);assert.deepEqual(creates[0].args,creates[1].args);
  assert.equal(state.count.lines.length,6);
  const physical=sku=>page.getByRole("textbox",{name:"Cantidad física "+sku,exact:true});
  await page.getByRole("textbox",{name:"Buscar producto del conteo"}).fill("0001");
  await page.getByRole("textbox",{name:"Buscar producto del conteo"}).press("Enter");
  await physical("0001").fill("0");
  await page.getByRole("textbox",{name:"Buscar producto del conteo"}).fill("");
  await physical("0002").fill("1,75");await physical("0003").fill("1");await physical("0004").fill("5");await physical("0005").fill("4");await physical("0006").fill("2");
  await page.getByRole("button",{name:"Guardar borrador",exact:true}).click();
  await page.waitForFunction(()=>!Array.from(document.querySelectorAll("button")).find(x=>x.textContent.includes("Revisar diferencias"))?.disabled);
  assert.equal(state.count.lines[0].counted_quantity,"0");assert.equal(state.count.lines[1].counted_quantity,"1.75");
  assert(!state.writes.some(x=>x.res==="apply_physical_inventory_count"));
  await page.reload({waitUntil:"domcontentloaded"});
  assert.equal(page.url(),origin+"/stock");
  assert.equal(await page.getByRole("dialog",{name:"Nuevo movimiento"}).count(),0);
  await physical("0001").waitFor({timeout:15000});assert.equal(await physical("0001").inputValue(),"0");
  assert.equal(await physical("0002").inputValue(),"1,75");await screenshot(page,name+"-conteo");
  state.count.lines[0].stale=true;
  await page.getByRole("button",{name:"Revisar diferencias",exact:true}).click();
  await page.getByText("1 productos cambiaron desde la referencia inicial.",{exact:false}).waitFor();
  assert(await page.getByRole("button",{name:"Confirmar aplicación",exact:true}).isDisabled());
  await page.getByRole("button",{name:"Actualizar referencias de los afectados",exact:true}).click();
  await page.getByRole("button",{name:"Actualizar y recontar",exact:true}).click();
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('input[data-inventory-item]')).some(x=>x.getClientRects().length&&!x.disabled&&x.value===""));
  assert.equal(state.count.lines[0].counted_quantity,null);assert.equal(state.count.lines[1].counted_quantity,"1.75");
  await physical("0001").fill("0");await page.getByRole("button",{name:"Guardar borrador",exact:true}).click();
  await page.waitForFunction(()=>!Array.from(document.querySelectorAll("button")).find(x=>x.textContent.includes("Revisar diferencias"))?.disabled);
  await page.getByRole("button",{name:"Revisar diferencias",exact:true}).click();
  await page.getByLabel("Motivo de cierre").fill("Conteo de prueba");
  await screenshot(page,name+"-revision");
  await page.getByRole("button",{name:"Confirmar aplicación",exact:true}).click();
  assert.equal(state.writes.filter(x=>x.res==="apply_physical_inventory_count").length,0);
  state.applyFail=true;await page.getByRole("button",{name:"Aplicar ajustes",exact:true}).click();
  await page.getByText("3 ajustes asociados.",{exact:false}).waitFor({timeout:15000});
  await page.reload({waitUntil:"domcontentloaded"});await page.getByText("3 ajustes asociados.",{exact:false}).waitFor({timeout:15000});
  assert.equal(state.writes.filter(x=>x.res==="apply_physical_inventory_count").length,1);
  assert(!state.writes.some(x=>["stock_movements","cash_sales","documents","item_pricing_base","price_list_items"].includes(x.res)));
  assert.deepEqual(errors,[]);
  results.push({name,pass:true,overflow:false,createRequests:creates.length,uniqueCreated:1,applyRequests:1,realWrites:0,errors});await ctx.close();
 }
 for(const role of ["reader","denied"]){
  const {ctx,state}=await fixture(browser,variants.desktop,role,initialCount());
  const page=await ctx.newPage();await page.goto(origin+"/stock",{waitUntil:"domcontentloaded"});
  await page.getByRole("heading",{name:"Productos para revisar"}).waitFor({timeout:15000});
  if(role==="reader"){
   await page.getByRole("tab",{name:"Inventario físico",exact:true}).click();await page.getByRole("button",{name:"Ver detalle",exact:true}).click();
   await page.getByText("Control del conteo",{exact:true}).waitFor();assert.equal(await page.getByRole("button",{name:"Guardar borrador",exact:true}).count(),0);
  }else{assert.equal(await page.getByRole("tab",{name:"Inventario físico",exact:true}).count(),0);assert(!state.requests.some(x=>x.res.includes("physical_inventory")));}
  assert.equal(state.writes.length,0);results.push({role,pass:true,writes:0});await ctx.close();
 }
 const {ctx,state}=await fixture(browser,variants.desktop);state.listFail=true;const page=await ctx.newPage();await page.goto(origin+"/stock");await page.getByRole("tab",{name:"Inventario físico",exact:true}).click();
 await page.getByText("No se pudieron consultar los conteos",{exact:true}).waitFor();assert(await page.getByRole("button",{name:"Nuevo conteo",exact:true}).isDisabled());assert.equal(state.writes.length,0);await ctx.close();results.push({failure:true,pass:true,writes:0});
 {
 const {ctx:blockedCtx,state:blockedState}=await fixture(browser,variants.desktop);
 await blockedCtx.addInitScript(()=>{const original=Storage.prototype.setItem;Storage.prototype.setItem=function(key,value){if(key.endsWith(":pending-create"))throw new Error("fixture: storage blocked");return original.call(this,key,value);}});
 const blockedPage=await blockedCtx.newPage();await blockedPage.goto(origin+"/stock");await blockedPage.getByRole("tab",{name:"Inventario físico",exact:true}).click();
 await blockedPage.getByRole("button",{name:"Nuevo conteo",exact:true}).click();await blockedPage.getByLabel("Nombre del lote").fill("Lote bloqueado");
 await blockedPage.getByRole("checkbox",{name:"Incluir 0001"}).click();await blockedPage.getByRole("button",{name:"Crear borrador",exact:true}).click();
 await blockedPage.getByText("No se envió una nueva creación",{exact:false}).waitFor();assert.equal(blockedState.writes.filter(x=>x.res==="create_physical_inventory_count").length,0);
 results.push({storageBlocked:true,pass:true,writes:0});await blockedCtx.close();
 }
 fs.writeFileSync(path.join(out,"results.json"),JSON.stringify(results,null,2));console.log(JSON.stringify(results,null,2));
}finally{await browser.close();server.close();}})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
