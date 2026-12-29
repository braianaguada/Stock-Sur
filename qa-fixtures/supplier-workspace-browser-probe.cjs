
const {launch}=require("puppeteer-core"),fs=require("node:fs"),http=require("node:http"),path=require("node:path"),assert=require("node:assert/strict");
const dist=path.resolve("dist"),out=path.resolve("../supplier-workspace-captures");
fs.mkdirSync(out,{recursive:true});
const types={".js":"text/javascript",".css":"text/css",".html":"text/html",".svg":"image/svg+xml",".png":"image/png",".woff2":"font/woff2",".json":"application/json",".mjs":"text/javascript"};
const origin="http://127.0.0.1:4414";
const server=http.createServer((req,res)=>{let f=path.resolve(dist,"."+new URL(req.url,origin).pathname);if(!f.startsWith(dist)||!fs.existsSync(f)||!fs.statSync(f).isFile())f=path.join(dist,"index.html");res.setHeader("content-type",types[path.extname(f)]||"application/octet-stream");res.end(fs.readFileSync(f));});
const company="11111111-1111-4111-8111-111111111111",uid="22222222-2222-4222-8222-222222222222";
const user={id:uid,aud:"authenticated",role:"authenticated",email:"demo@stocksur.test",app_metadata:{provider:"email",providers:["email"]},user_metadata:{},created_at:"2026-12-28T00:00:00Z"};
const exp=Math.floor(Date.now()/1000)+3600,enc=o=>Buffer.from(JSON.stringify(o)).toString("base64url");
const session={access_token:enc({alg:"HS256",typ:"JWT"})+"."+enc({sub:uid,aud:"authenticated",role:"authenticated",exp,iat:exp-3600,email:user.email})+".fake",refresh_token:"fake",expires_at:exp,expires_in:3600,token_type:"bearer",user};
const id=n=>"30000000-0000-4000-8000-"+String(n).padStart(12,"0");
const supplier=(n,name)=>({id:id(n),name,company_id:company,contact_name:"Contacto Demo",email:"proveedor@example.invalid",whatsapp:"5491100000000",is_active:true,vat_rate:21,freight_rate:0});
const suppliers=[supplier(1,"Norte Refrigeración"),supplier(2,"Insumos del Sur"),supplier(3,"Sin catálogo")];
const cats=[{id:id(10),supplier_id:id(1),title:"Lista Norte",status:"ACTIVE",created_at:"2026-11-01"},{id:id(11),supplier_id:id(2),title:"Lista Insumos",status:"ACTIVE",created_at:"2026-11-01"}];
const version=(n,s,c,title,date)=>({id:id(n),supplier_id:id(s),catalog_id:id(c),supplier_document_id:id(n+10),title,imported_at:date});
const versions=[version(20,1,10,"Norte actual","2026-12-29T10:00:00Z"),version(21,1,10,"Norte anterior","2026-11-12T10:00:00Z"),version(22,2,11,"Insumos actual","2026-12-28T10:00:00Z")];
const docs=versions.map(v=>({id:v.supplier_document_id,supplier_id:v.supplier_id,file_name:v.title+".xlsx",file_type:"xlsx"}));
const item={id:id(100),name:"Manguera cristal",sku:"MG1",unit:"m",supplier:null,brand:null,model:null,attributes:null,category:null,demand_profile:"LOW",demand_monthly_estimate:null};
const line=(n,v,description,code,cost,currency="ARS",extra={})=>({id:id(n),supplier_catalog_version_id:id(v),supplier_code:code,raw_description:description,normalized_description:description.toLowerCase(),product_name:description,additional_description:null,presentation_raw:null,package_quantity:null,content_value:null,content_unit:null,semantic_detection:{source:"NOT_DETECTED",confidence:0,evidence:[],warnings:[]},cost,currency,tax_treatment:"EXCLUDED",matched_item_id:null,row_index:n,...extra});
const lines=[line(200,20,"Manguera cristal","MG1",120,"ARS",{matched_item_id:item.id,content_value:50,content_unit:"M",presentation_raw:"Rollo 50 m",tax_treatment:"INCLUDED"}),line(201,22,"Manguera cristal","MG1",3,"ARS",{matched_item_id:item.id,content_value:1,content_unit:"M",presentation_raw:"Por metro"}),line(203,22,"Manguera cristal","MG-USD",0.003,"USD",{matched_item_id:item.id,content_value:1,content_unit:"M",presentation_raw:"Por metro"}),line(202,21,"Manguera cristal","MG1",100,"ARS",{matched_item_id:item.id,content_value:50,content_unit:"M",presentation_raw:"Rollo 50 m",tax_treatment:"INCLUDED"}),...Array.from({length:305},(_,i)=>line(300+i,20,i===304?"FILTRO OBJETIVO 305":"Repuesto "+String(i+1).padStart(3,"0"),"R"+i,100+i))];
const base={supplier_id:id(1),company_id:company,id:id(900),order_number:104,status:"SENT",receipt_status:"PARTIAL",supplier_name_snapshot:"Norte Refrigeración",notes:null,vat_rate_snapshot:21,freight_rate_snapshot:0,totals_by_currency:{ARS:500},created_at:"2026-12-29T10:30:00Z",updated_at:"2026-12-29T10:30:00Z",created_by:uid};
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function text(page,value,timeout=18000){try{await page.waitForFunction(v=>document.body.innerText.includes(v),{timeout},value);}catch(e){console.error("WAIT",value,page.url(),await page.evaluate(()=>document.body.innerText.slice(0,1800)));await page.screenshot({path:path.join(out,"failed.png")});throw e;}}
async function button(page,label,index=0){await page.waitForFunction((v,i)=>[...document.querySelectorAll("button")].filter(b=>(b.getAttribute("aria-label")||b.innerText.trim())===v && !b.disabled&&b.getClientRects().length).length>i,{timeout:18000},label,index);await page.evaluate((v,i)=>[...document.querySelectorAll("button")].filter(b=>(b.getAttribute("aria-label")||b.innerText.trim())===v && !b.disabled&&b.getClientRects().length)[i].click(),label,index);}
async function fill(page,label,value){const selector=await page.evaluate(label=>{const fields=[...document.querySelectorAll("input,textarea")];const f=fields.find(el=>el.getAttribute("aria-label")===label||el.id===label);if(!f)return null;f.setAttribute("data-qa-input","chosen");return '[data-qa-input="chosen"]';},label);if(!selector)throw new Error("missing field "+label); await page.click(selector);await page.keyboard.down("Control");await page.keyboard.press("A");await page.keyboard.up("Control");await page.keyboard.press("Backspace");await page.type(selector,value);await page.evaluate(()=>document.querySelector('[data-qa-input="chosen"]')?.removeAttribute("data-qa-input"));}
async function mock(page,viewer=false) {
 const writes=[],errors=[],purchaseOrders=[base];
 await page.evaluateOnNewDocument(s=>{if(!sessionStorage.getItem("supplier-qa-seeded")){localStorage.setItem("sb-stock-sur-tests-auth-token",JSON.stringify(s));sessionStorage.setItem("supplier-qa-seeded","1");}},session);
 await page.setRequestInterception(true);
 page.on("pageerror",err=>{errors.push(err.message);console.error("PAGEERROR",err.message)});page.on("console",message=>{if(message.type()==="error") console.error("CONSOLE",message.text());});
 page.on("request",async req=>{
  try {
   const u=new URL(req.url());
   if(u.hostname==="127.0.0.1")return req.continue();
   if(u.hostname!=="stock-sur-tests.invalid"){return req.abort();}
   const headers={"access-control-allow-origin":"*","access-control-allow-methods":"GET,HEAD,POST,OPTIONS","access-control-allow-headers":req.headers()["access-control-request-headers"]||"authorization,apikey,content-type,x-client-info,accept,range,prefer,accept-profile,content-profile,x-supabase-api-version","access-control-expose-headers":"content-range"};
   if(req.method()==="OPTIONS")return req.respond({status:204,headers,body:""});
   const resource=u.pathname.split("/").at(-1),select=u.searchParams.get("select");let payload=[];
   const table={suppliers,supplier_catalogs:cats,supplier_catalog_versions:versions,supplier_documents:docs,supplier_catalog_lines:lines,items:[item],stock_movements:[{item_id:item.id,type:"IN",quantity:500,created_at:"2026-11-12T10:00:00Z",items:{name:item.name,sku:item.sku,unit:item.unit,demand_profile:"LOW"}}],supplier_purchase_orders:purchaseOrders};
   switch(resource){
    case "user_roles":payload=viewer?[{role:"user"}]:[{role:"admin"}];break;
    case "company_user_roles":payload=viewer?[]:[{role_id:"role-demo"}];break;case "roles":payload=viewer?[]:[{id:"role-demo",code:"admin"}];break;case "company_users":payload=select==="id"?{id:"member-1"}:[{id:"member-1",company_id:company}];break;
    case "companies":payload=[{id:company,name:"Stock Sur Demo",slug:"demo",status:"ACTIVE"}];break;
    case "company_user_permissions":payload=viewer?[{permission_id:"view",effect:"ALLOW"}]:[];break;
    case "permissions":payload=[{id:"view",code:"suppliers.view"}];break;
    case "company_settings":payload={company_id:company,id:1,app_name:"Stock Sur",legal_name:"Stock Sur Demo",logo_url:null,quick_price_floating_enabled:true,primary_color:"#176b54",secondary_color:"#bc343c",accent_color:"#edf6f2"};break;
    case "user":payload=user;break;
    case "create_supplier_purchase_order":writes.push(req.postData());payload={...base,status:"DRAFT",receipt_status:"NONE",order_number:105,id:id(901)};purchaseOrders.push(payload);break;
    default:payload=table[resource]??(u.pathname.includes("/rpc/")?{}:[]);
   }
   if(table[resource]){
    payload=payload.filter(row=>[...u.searchParams].every(([key,value])=>{
      if(key==="company_id")return true;
      if(value.startsWith("eq."))return String(row[key])===value.slice(3);
      if(value.startsWith("in.("))return value.slice(4,-1).split(",").includes(String(row[key]));
      return true;
    }));
    const count=payload.length;
    if(resource==="supplier_catalog_lines"&&u.searchParams.has("or"))payload=payload.filter(row=>row.raw_description.toLowerCase().includes("manguera"));
    const start=Number(u.searchParams.get("offset")??0),limit=Number(u.searchParams.get("limit")??1000);
    payload=payload.slice(start,start+limit);
    headers["content-range"]=count===0?"*/0":start+"-"+(start+payload.length-1)+"/"+count;
    if(req.method()==="HEAD")return req.respond({status:200,headers,body:""});
    if(req.headers().accept?.includes("vnd.pgrst.object"))payload=payload[0]??null;
   }
   if(req.method()!=="GET"&&req.method()!=="HEAD"&&resource!=="create_supplier_purchase_order"&&!["user","token"].includes(resource)&&!u.pathname.includes("/rpc/"))writes.push(resource);
   return req.respond({status:200,contentType:"application/json",headers,body:JSON.stringify(payload)});
  } catch(err){console.warn("fixture interception",String(err));try{await req.abort()}catch{/* closed */}}
 });
 return {writes,errors};
}
(async()=>{
 await new Promise(r=>server.listen(4414,"127.0.0.1",r));
 const browser=await launch({executablePath:process.env.CHROMIUM_PATH||"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true,args:["--disable-gpu","--no-sandbox"]});
 const results=[];
 try {
  for(const [mode,viewport] of Object.entries({desktop:{width:1440,height:1000},mobile:{width:390,height:844,isMobile:true,hasTouch:true}})){
   console.log("start",mode);
   const ctx=await browser.createBrowserContext(),page=await ctx.newPage();await page.setViewport(viewport);const state=await mock(page);
   await page.goto(origin+"/suppliers",{waitUntil:"domcontentloaded"});await text(page,"Norte Refrigeración");
   await page.screenshot({path:path.join(out,mode+"-directory.png")});
   await button(page,"Catálogos",0); // Suppliers alphabetically ordered by real query; fixture order Norte first, next Insumos. Use explicit route below if needed.
   await page.goto(origin+"/suppliers?supplier="+id(1),{waitUntil:"domcontentloaded"});
   await text(page,"Norte actual");await text(page,"Manguera cristal");
   await fill(page,"Buscar catálogo","FILTRO OBJETIVO 305");await text(page,"FILTRO OBJETIVO 305");
   await page.reload({waitUntil:"domcontentloaded"});await text(page,"FILTRO OBJETIVO 305");assert.equal(await page.evaluate(()=>document.querySelector('input[aria-label="Buscar catálogo"]').value),"FILTRO OBJETIVO 305");
   await fill(page,"Buscar catálogo","Manguera");await text(page,"Manguera cristal");await page.screenshot({path:path.join(out,mode+"-catalog.png")});
   await page.goto(origin+"/suppliers?view=comparison",{waitUntil:"domcontentloaded"});await text(page,"Norte actual");
   await button(page,"Norte Refrigeración Norte actual");await button(page,"Insumos del Sur Insumos actual");await fill(page,"Buscar producto en las listas","Manguera");
   await text(page,"Confirmar equivalencia");assert.equal(await page.evaluate(()=>document.body.innerText.includes("Menor neto")),false);
   await button(page,"Revisar unidad",0);await button(page,"Confirmar producto y equivalencia",0);
   await button(page,"Revisar unidad",0);await button(page,"Confirmar producto y equivalencia",0);
   await button(page,"Revisar unidad",0);await button(page,"Confirmar producto y equivalencia",0);
   await text(page,"Menor neto ARS por m");
   await button(page,"Moneda y filtros");await fill(page,"supplier-comparison-fx","1450");await text(page,"Menor neto por m");
   await page.evaluate(()=>[...document.querySelectorAll("summary")].find(el=>el.innerText.includes("Estimar gasto")).click());await fill(page,"estimate-item:"+item.id,"51");await text(page,"Diferencia neta estimada");
   await page.reload({waitUntil:"domcontentloaded"});await text(page,"Menor neto por m");await text(page,"1450 ARS por USD");
   await page.screenshot({path:path.join(out,mode+"-comparison.png")});await button(page,"Agregar",0);
   await page.goto(origin+"/suppliers?view=cart",{waitUntil:"domcontentloaded"});await text(page,"Preparar mensaje");
   await page.reload({waitUntil:"domcontentloaded"});await text(page,"Preparar mensaje");
   const before=state.writes.length;assert.equal(before,0);await text(page,"Abrir WhatsApp");
   const links=await page.evaluate(()=>[...document.querySelectorAll("a[href^='https://wa.me/']")].map(a=>a.getAttribute("href")));
   assert(links.some(link=>decodeURIComponent(link).includes("Manguera cristal")));
   const draft=await page.$("textarea[id^='supplier-message-']");assert(draft);await draft.click();await page.keyboard.down("Control");await page.keyboard.press("A");await page.keyboard.up("Control");await page.keyboard.press("Backspace");await draft.type("Consulta de compra ficticia");
   const refreshed=await page.evaluate(()=>[...document.querySelectorAll("a[href^='https://wa.me/']")].map(a=>decodeURIComponent(a.getAttribute("href"))));assert(refreshed.some(link=>link.includes("Consulta de compra ficticia")));
   await page.screenshot({path:path.join(out,mode+"-cart.png")});
   const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2);
   assert.equal(overflow,false);
   assert.equal(state.errors.length,0);
   await button(page,"Guardar borrador para Norte Refrigeración");await button(page,"Confirmar borrador");await text(page,"Borrador creado");assert.equal(state.writes.length,1);const args=JSON.parse(state.writes[0]);assert.equal(args.p_lines[0].quantity,1);assert.equal(args.p_lines[0].catalog_line_id,id(200));await page.reload({waitUntil:"domcontentloaded"});await text(page,"Carrito vacío");
   results.push({mode,fullCatalog:true,F5Catalog:true,F5Comparison:true,F5Cart:true,manualWhatsAppPreview:true,draftWrites:state.writes.length,overflow});
   await ctx.close();
  }
  const ctx=await browser.createBrowserContext(),page=await ctx.newPage();await page.setViewport({width:1440,height:900});const state=await mock(page,true);await page.goto(origin+"/suppliers?supplier="+id(1),{waitUntil:"domcontentloaded"});await text(page,"Norte actual");assert.equal(await page.evaluate(()=>[...document.querySelectorAll("button")].some(b=>b.innerText.trim()==="Agregar")),false);
  results.push({viewer:"no write actions",writes:state.writes.length});await ctx.close();
  fs.writeFileSync(path.join(out,"result.json"),JSON.stringify(results,null,2));console.log(results);
 }finally{await browser.close();server.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
