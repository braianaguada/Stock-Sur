/* Exact staging entrypoints with mocked Auth/REST; no real requests. */
const puppeteer=require("puppeteer-core"),fs=require("node:fs"),http=require("node:http"),path=require("node:path"),assert=require("node:assert/strict");
const dist=path.resolve("dist"),port=4228,origin="http://127.0.0.1:"+port;
const server=http.createServer((req,res)=>{let p=path.resolve(dist,"."+new URL(req.url,origin).pathname);if(!p.startsWith(dist)||!fs.existsSync(p)||!fs.statSync(p).isFile())p=path.join(dist,"index.html");res.setHeader("Content-Type",({".js":"text/javascript",".css":"text/css",".html":"text/html",".svg":"image/svg+xml",".png":"image/png",".woff2":"font/woff2"})[path.extname(p)]||"application/octet-stream");res.end(fs.readFileSync(p))});
const co="11111111-1111-4111-8111-111111111111",uid="22222222-2222-4222-8222-222222222222",list="33333333-3333-4333-8333-333333333333",version="44444444-4444-4444-8444-444444444444";
const user={id:uid,aud:"authenticated",role:"authenticated",email:"fixture@example.invalid",app_metadata:{provider:"email"},user_metadata:{},created_at:"2026-12-28T00:00:00Z"};
const now=Math.floor(Date.now()/1000),enc=x=>Buffer.from(JSON.stringify(x)).toString("base64url"),session={access_token:enc({alg:"HS256",typ:"JWT"})+"."+enc({sub:uid,aud:"authenticated",role:"authenticated",exp:now+3600,iat:now,email:user.email})+".fake",refresh_token:"fake",expires_at:now+3600,expires_in:3600,token_type:"bearer",user};
const out=path.resolve("../imports-next-captures");fs.mkdirSync(out,{recursive:true});const csv=path.join(out,"price-fixture.csv"),legacy=path.join(out,"legacy-fixture.csv");fs.writeFileSync(csv,"Código;Producto;Importe\n001;Filtro de prueba;150,00\n002;Caño de cobre;80,00\n003;Sin vínculo;45,00\nDUP;Duplicado uno;1,00\nDUP;Duplicado dos;2,00\nBAD;Error de precio;abc\n");fs.writeFileSync(legacy,"Codigo;Articulo;Medida;Rubro;Marca\n001;Ya existente;un;Refrigeración;Demo\n0007;Alta de prueba;m;Cañería;Demo\nDUP;Duplicada uno;un;Otros;Demo\nDUP;Duplicada dos;un;Otros;Demo\nERR;Unidad desconocida;paquete;Otros;Demo\n");
const xlsx=require("xlsx");const workbook=xlsx.utils.book_new();const first=xlsx.utils.aoa_to_sheet([["Código","Descripción","Precio","Moneda"],["A","No elegida",100,"ARS"]]);const second=xlsx.utils.aoa_to_sheet([["Código","Descripción","Precio","Moneda","IVA","Presentación"],["001","Filtro demo",150,"ARS","Sin IVA","Unidad"],["002","Caño demo",80,"USD","Sin IVA","Unidad"],["HIDE","Fila oculta",999,"ARS","Sin IVA","Unidad"]]);second["!rows"]=[{},{},{},{hidden:true}];xlsx.utils.book_append_sheet(workbook,first,"Primera");xlsx.utils.book_append_sheet(workbook,second,"Elegida");const excel=path.join(out,"supplier-fixture.xlsx");xlsx.writeFile(workbook,excel);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function clickText(p,text,selector="button"){
 await p.waitForFunction((t,s)=>Array.from(document.querySelectorAll(s)).some(e=>e.getBoundingClientRect().width>0&&!e.disabled&&e.textContent.trim().includes(t)),{timeout:8000},text,selector);
 const els=await p.$$(selector);for(const e of els){const yes=await e.evaluate((el,t)=>el.getBoundingClientRect().width>0&&!el.disabled&&el.textContent.trim().includes(t),text);if(yes){await e.click();return}}throw Error("Not visible "+text);
}
async function select(p,trigger,text){await p.click(trigger);await clickText(p,text,'[role="option"]')}
async function waitText(p,text){await p.waitForFunction(t=>document.body.innerText.includes(t),{timeout:10000},text)}
async function context(browser,width,height,mobile){
 const ctx=await browser.createBrowserContext(),p=await ctx.newPage();await p.setViewport({width,height,isMobile:mobile,hasTouch:mobile});
 await p.evaluateOnNewDocument(s=>{if(!sessionStorage.getItem("fixture-seeded")){localStorage.setItem("sb-stock-sur-tests-auth-token",JSON.stringify(s));sessionStorage.setItem("fixture-seeded","1")}},session);
 const history=[],writes=[],errors=[];let receipt=null,legacyReceipt=null,costReceipt=null;
 p.on("pageerror",e=>errors.push(e.message)); p.on("requestfailed",r=>{if(r.url().includes("stock-sur-tests.invalid"))console.log("REQUEST FAILED",r.method(),r.url(),r.failure())}); p.on("console",m=>{if(m.type()==="error")console.log("BROWSER",m.text())});await p.setRequestInterception(true);
 p.on("request",async r=>{try{
 const url=new URL(r.url());if(url.origin===origin){await r.continue();return}if(url.hostname!=="stock-sur-tests.invalid"){await r.abort();return}
 console.log("MOCK",r.method(),url.pathname);const headers={"content-type":"application/json","access-control-allow-origin":"*","access-control-allow-methods":"GET,POST,OPTIONS","access-control-allow-headers":r.headers()["access-control-request-headers"]||"authorization,apikey,content-type,x-client-info,accept,range,prefer,accept-profile,content-profile,x-supabase-api-version","content-range":"0-0/0"};
 if(r.method()==="OPTIONS"){await r.respond({status:204,headers});return}const resource=url.pathname.split("/").at(-1),select=url.searchParams.get("select");let payload=url.pathname.includes("/rpc/")?{}:[],status=200;let args={};try{args=JSON.parse(r.postData()||"{}")}catch{}
 switch(resource){
 case "user":payload=user;break;case "user_roles":payload=[{role:"admin"},{role:"superadmin"}];break;case "company_user_roles":payload=[{role_id:"role-demo"}];break;case "roles":payload=[{id:"role-demo",code:"admin"}];break;case "company_users":payload=select==="id"?{id:"member-1"}:[{id:"member-1",company_id:co}];break;case "companies":payload=[{id:co,name:"Empresa Demo",slug:"demo",status:"ACTIVE"}];break;case "company_settings":payload={company_id:co,app_name:"Stock Sur",legal_name:"Empresa Demo",primary_color:"#2353a6",secondary_color:"#c62828",accent_color:"#eef3fb"};break;
 case "suppliers":payload=[{id:"supplier-fixture",company_id:co,name:"Proveedor demo",is_active:true,default_currency:"ARS",contact_name:"Fixture"}];break;
 case "supplier_catalogs":payload=[];break;case "supplier_catalog_versions":payload=[];break;case "supplier_import_mappings":payload=null;break;
 case "archive_reviewed_supplier_import":writes.push({name:resource,args});payload={version_id:"supplier-version",inserted_count:args.p_request.p_lines.length,rejected_count:args.p_request.rejected_count,operation_id:args.p_operation_id};break;
 case "price_lists":payload=[{id:list,name:"Consumidor Final",supplier_id:null}];break;
 case "price_list_versions":payload=history;break;case "price_list_lines":payload=[{id:"line-1",raw_description:"Filtro de prueba",supplier_code:"001",price:150,currency:"ARS",match_status:"MATCHED"}];break;
 case "review_price_list_import":payload={previous_version_id:"previous-1",token:"fixture-token",rows:args.p_rows.map((row,i)=>({...row,item_id:i<2?"item-"+i:null,item_name:i<2?"Ítem "+(i+1):null,match:i<2?"MATCHED":"PENDING",change:i===0?"UPDATED":i===1?"UNCHANGED":i===2?"NEW":"DUPLICATE",previous_price:i===0?100:i===1?80:null}))};break;
 case "archive_price_list_import":writes.push({name:resource,args});receipt={version_id:version,total:3,matched:2,rejected:3,semantics:args.p_semantics,currency:args.p_currency,operation_id:args.p_operation_id};history.push({id:version,version_date:"2026-12-29",created_at:"2026-12-29",import_file_name:"price-fixture.csv",import_semantics:args.p_semantics,import_currency:"ARS",import_row_count:3});payload={message:"Respuesta perdida (fixture)"};status=503;break;
 case "get_reviewed_import_receipt":payload=args.p_kind==="PRICE_ARCHIVE"?receipt:args.p_kind==="LEGACY_CATALOG"?legacyReceipt:costReceipt;break;
 case "review_import_costs":payload=[{line_id:"line-1",item_id:"item-1",name:"Filtro de prueba",unit:"un",current_cost:100,new_cost:150,updated_at:"2026-12-29T12:00:00Z",protected_prices:1,affected_lists:1,prices:[{list_id:list,list_name:"Consumidor Final",freight:10,margin:55,tax:21,manual:true,override:600,current:600,projected:600}]}];break;
 case "apply_reviewed_import_costs":writes.push({name:resource,args});costReceipt={version_id:version,operation_id:args.p_operation_id,applied:1};payload=costReceipt;break;
 case "review_legacy_catalog_import":payload=args.p_rows.map((row,i)=>({row_index:row.row_index,state:["EXISTING","NEW","DUPLICATE","DUPLICATE","INVALID"][i]}));break;
 case "create_legacy_catalog_import":writes.push({name:resource,args});legacyReceipt={operation_id:args.p_operation_id,created:1,selected:1,skipped:0};payload=legacyReceipt;break;
 default:break;
 }
 await r.respond({status,headers,body:JSON.stringify(payload)});
 }catch(e){errors.push(String(e));try{await r.abort()}catch{}}});
 return {p,ctx,writes,errors};
}
async function snap(p,name){await sleep(250);const info=await p.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth,heading:document.querySelector("h1")?.innerText}));assert.equal(info.overflow,false,name);await p.screenshot({path:path.join(out,name+".png"),fullPage:false});return info}
(async()=>{await new Promise(r=>server.listen(port,"127.0.0.1",r));const browser=await puppeteer.launch({executablePath:"/tmp/chromium",headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});const results=[];
 for(const [mode,w,h] of [["desktop",1366,768],["mobile",390,844]]){
  const {p,ctx,writes,errors}=await context(browser,w,h,mode==="mobile");try{
  await p.goto(origin+"/suppliers",{waitUntil:"domcontentloaded"});await waitText(p,"Proveedor demo");
  await p.click('[aria-label="Catálogos"]');await clickText(p,"Fuentes",'[role="tab"]');await waitText(p,"Archivo a procesar");const input=await p.$('input[type="file"]');await input.uploadFile(excel);await p.waitForSelector("#supplier-excel-sheet");await select(p,"#supplier-excel-sheet","Elegida");await clickText(p,"Procesar listado");
  await sleep(800); const body=await p.evaluate(()=>document.body.innerText);
  if(body.includes("Mapear columnas")||body.includes("Mapeo de columnas")||body.includes("Confirmar columnas")){await snap(p,mode+"-supplier-mapping");await clickText(p,"Confirmar mapeo");}
  await waitText(p,"Revisar importación");await snap(p,mode+"-supplier-review");const values=await p.evaluate(()=>Array.from(document.querySelectorAll("input")).map(e=>e.value));assert(values.includes("Filtro demo"));assert(!values.includes("Fila oculta"));assert(!values.includes("No elegida"));
  const boxes=await p.$$('button[role="checkbox"]');for(const box of boxes){const txt=await box.evaluate(e=>e.parentElement.innerText);if(txt.includes("Confirmo"))await box.click();}
  await clickText(p,"Archivar 2 ofertas");await sleep(650);assert.equal(writes.filter(x=>x.name==="archive_reviewed_supplier_import").length,1);assert.equal(writes.find(x=>x.name==="archive_reviewed_supplier_import").args.p_request.p_lines.length,2);assert.equal(errors.length,0);
  results.push({mode,passed:true,writeResources:writes.map(x=>x.name),errors});
  }catch(e){results.push({mode,error:e.message,errors});await p.screenshot({path:path.join(out,mode+"-supplier-failure.png")});}finally{await ctx.close()}fs.writeFileSync(path.join(out,"supplier-results.json"),JSON.stringify(results,null,2));console.log(results.at(-1));}
 await browser.close();server.close();if(results.some(x=>!x.passed))process.exitCode=1;
})().catch(e=>{console.error(e);process.exit(1)});
