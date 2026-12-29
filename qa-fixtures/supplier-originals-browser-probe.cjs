
const {launch}=require("puppeteer-core"),fs=require("node:fs"),http=require("node:http"),path=require("node:path"),assert=require("node:assert/strict");
const dist=path.resolve("dist"),out=path.resolve("../supplier-originals-captures");
fs.mkdirSync(out,{recursive:true});
const types={".js":"text/javascript",".css":"text/css",".html":"text/html",".svg":"image/svg+xml",".png":"image/png",".woff2":"font/woff2",".json":"application/json",".mjs":"text/javascript"};
const origin="http://127.0.0.1:4415";
const server=http.createServer((req,res)=>{let f=path.resolve(dist,"."+new URL(req.url,origin).pathname);if(!f.startsWith(dist)||!fs.existsSync(f)||!fs.statSync(f).isFile())f=path.join(dist,"index.html");res.setHeader("content-type",types[path.extname(f)]||"application/octet-stream");res.end(fs.readFileSync(f));});
const company="11111111-1111-4111-8111-111111111111",uid="22222222-2222-4222-8222-222222222222";
const user={id:uid,aud:"authenticated",role:"authenticated",email:"demo@stocksur.test",app_metadata:{provider:"email",providers:["email"]},user_metadata:{},created_at:"2026-12-28T00:00:00Z"};
const exp=Math.floor(Date.now()/1000)+3600,enc=o=>Buffer.from(JSON.stringify(o)).toString("base64url");
const session={access_token:enc({alg:"HS256",typ:"JWT"})+"."+enc({sub:uid,aud:"authenticated",role:"authenticated",exp,iat:exp-3600,email:user.email})+".fake",refresh_token:"fake",expires_at:exp,expires_in:3600,token_type:"bearer",user};
const id=n=>"30000000-0000-4000-8000-"+String(n).padStart(12,"0");
const supplier=(n,name)=>({id:id(n),name,company_id:company,contact_name:"Contacto Demo",email:"proveedor@example.invalid",whatsapp:"5491100000000",is_active:true,vat_rate:21,freight_rate:0});
const csvBytes=Buffer.from(["Codigo;Producto;Precio;Moneda","QA-ORIGINAL;QA Archivo Original;120;ARS",""].join(String.fromCharCode(10)));const csvPath=path.join(out,"qa-original-lista.csv");fs.writeFileSync(csvPath,csvBytes);const fileSHA=require("node:crypto").createHash("sha256").update(csvBytes).digest("hex");const sourceId=id(990),sourcePath=company+"/"+id(1)+"/"+fileSHA;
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
 const writes=[],errors=[],purchaseOrders=[base];let uploaded=0,archives=0,receipt=null;
 await page.evaluateOnNewDocument(s=>{if(!sessionStorage.getItem("supplier-qa-seeded")){localStorage.setItem("sb-stock-sur-tests-auth-token",JSON.stringify(s));sessionStorage.setItem("supplier-qa-seeded","1");}},session);
 await page.setRequestInterception(true);
 page.on("pageerror",err=>{errors.push(err.message);console.error("PAGEERROR",err.message)});page.on("console",message=>{if(message.type()==="error") console.error("CONSOLE",message.text());});
 page.on("request",async req=>{
  try {
   const u=new URL(req.url());
   if(u.hostname==="127.0.0.1"||req.url().startsWith("blob:"+origin))return req.continue();
   if(u.hostname!=="stock-sur-tests.invalid"){return req.abort();}
   const headers={"access-control-allow-origin":"*","access-control-allow-methods":"GET,HEAD,POST,OPTIONS","access-control-allow-headers":req.headers()["access-control-request-headers"]||"authorization,apikey,content-type,x-client-info,accept,range,prefer,accept-profile,content-profile,x-supabase-api-version","access-control-expose-headers":"content-range"};
   if(req.method()==="OPTIONS")return req.respond({status:204,headers,body:""});
   if(u.pathname.includes("/storage/v1/object/")){assert(u.pathname.includes("supplier-catalog-originals"));if(req.method()==="POST"){uploaded++;assert.equal(uploaded,1);return req.respond({status:503,headers,contentType:"application/json",body:JSON.stringify({message:"upload response lost fixture"})});}if(req.method()==="GET")return req.respond({status:200,headers,contentType:"text/csv",body:csvBytes});}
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
    case "reserve_supplier_catalog_original":{const a=JSON.parse(req.postData());assert.equal(a.p_sha256,fileSHA);assert.equal(a.p_byte_size,csvBytes.length);payload={original_id:sourceId,object_path:sourcePath,uploaded:uploaded>0};break;}
case "archive_reviewed_supplier_import_with_original":{archives++;assert.equal(archives,1);const a=JSON.parse(req.postData());assert.equal(a.p_request.source_original_id,sourceId);assert.equal(a.p_request.source_sha256,fileSHA);receipt={document_id:id(33),version_id:id(23),inserted_count:1,source_original_id:sourceId};cats.push({id:id(12),supplier_id:id(1),title:"QA Original Importado",status:"ACTIVE",created_at:"2026-12-29"});versions.push(version(23,1,12,"QA Original Importado","2026-12-29T19:00:00Z"));docs.push({id:id(33),supplier_id:id(1),file_name:"qa-original-lista.csv",file_type:"csv"});lines.push(line(999,23,"QA Archivo Original","QA-ORIGINAL",120));return req.respond({status:503,headers,contentType:"application/json",body:JSON.stringify({message:"archive response lost fixture"})});}
case "get_reviewed_import_receipt":payload=receipt;break;
case "list_supplier_catalog_originals":payload=receipt?[{supplier_document_id:receipt.document_id,byte_size:csvBytes.length,mime_type:"text/csv",declared_sha256:fileSHA}]:[];break;
case "get_supplier_catalog_original":payload=receipt?{object_path:sourcePath,file_name:"qa-original-lista.csv",byte_size:csvBytes.length,declared_sha256:fileSHA,mime_type:"text/csv"}:null;break;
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
 return {writes,errors,uploadCount:()=>uploaded,archiveCount:()=>archives};
}

(async()=>{
 await new Promise(r=>server.listen(4415,"127.0.0.1",r));
 const browser=await launch({executablePath:process.env.CHROMIUM_PATH||"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true,args:["--disable-gpu","--no-sandbox"]});
 const results=[];
 try {
  for(const [mode,viewport] of Object.entries({desktop:{width:1440,height:1000},mobile:{width:390,height:844,isMobile:true,hasTouch:true}})){
   cats.splice(2);versions.splice(3);docs.splice(3);if(lines.at(-1)?.id===id(999))lines.pop();
   const downloadDir=path.join(out,mode+"-"+Date.now()+"-downloads");fs.mkdirSync(downloadDir,{recursive:true});
   const ctx=await browser.createBrowserContext({downloadBehavior:{policy:"allow",downloadPath:downloadDir}}),page=await ctx.newPage();await page.setViewport(viewport);const state=await mock(page);
   page.on("dialog",async dialog=>dialog.accept());
   console.log("original",mode);
   await page.goto(origin+"/suppliers?supplier="+id(1)+"&tab=carga",{waitUntil:"domcontentloaded"});
   await text(page,"Archivo a procesar");
   const input=await page.$("input[type=file]");assert(input);await input.uploadFile(csvPath);
   await button(page,"Procesar listado");await text(page,"Mapear columnas del archivo");
   const remember=await page.$("#remember-mapping");if(remember)await remember.click();
   await button(page,"Confirmar mapeo");await text(page,"Revisar importación");await page.waitForFunction(()=>[...document.querySelectorAll("input")].some(input=>input.value==="QA Archivo Original"),{timeout:12000});
   await page.screenshot({path:path.join(out,mode+"-before-archive.png")});
   const needs=await page.evaluate(()=>[...document.querySelectorAll("button")].some(b=>b.innerText.trim()==="Confirmar ARS"));
   if(needs)await button(page,"Confirmar ARS");

   await button(page,"Archivar 1 oferta");
   await text(page,"Intento anterior pendiente de confirmar");
   for(let i=0;i<80&&state.archiveCount()===0;i++)await sleep(100);assert.equal(state.uploadCount(),1);assert.equal(state.archiveCount(),1);
   await page.reload({waitUntil:"domcontentloaded"});await text(page,"Hay una oferta pendiente de confirmar");
   await button(page,"Consultar intento");await text(page,"QA Original Importado");await text(page,"Descargar original");
   assert.equal(state.archiveCount(),1);assert.equal(state.uploadCount(),1);
   await page.screenshot({path:path.join(out,mode+"-restored.png")});
   await button(page,"Descargar original");await text(page,"Descarga iniciada");
   const filename=path.join(downloadDir,"qa-original-lista.csv");
   for(let i=0;i<80&&!fs.existsSync(filename);i++)await sleep(100);
   assert(fs.existsSync(filename),"native download missing");
   assert.deepEqual(fs.readFileSync(filename),csvBytes);
   assert.equal(state.archiveCount(),1);
   assert.equal(state.uploadCount(),1);
   assert.equal(state.errors.length,0);
   results.push({mode,sourceUpload:1,archive:1,F5Recovery:true,nativeDownload:true,shaVerified:true});
   await ctx.close();
  }
  fs.writeFileSync(path.join(out,"result.json"),JSON.stringify(results,null,2));console.log(results);
 }finally{await browser.close();server.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
