const {chromium}=require("playwright"),http=require("node:http"),fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const root=path.resolve("dist"),origin="http://127.0.0.1:4443";
const mime={".html":"text/html",".js":"text/javascript",".mjs":"text/javascript",".css":"text/css",".svg":"image/svg+xml",".png":"image/png",".woff2":"font/woff2"};
const server=http.createServer((req,res)=>{let f=path.resolve(root,"."+new URL(req.url,origin).pathname);if(!f.startsWith(root)||!fs.existsSync(f)||!fs.statSync(f).isFile())f=path.join(root,"index.html");res.setHeader("content-type",mime[path.extname(f)]||"application/octet-stream");res.end(fs.readFileSync(f));});
const id=n=>"30000000-0000-4000-8000-"+String(n).padStart(12,"0"),company=id(1),uid=id(2),supplier=id(3),orderId=id(4);
const user={id:uid,email:"demo@stocksur.test",aud:"authenticated",role:"authenticated",app_metadata:{provider:"email",providers:["email"]},user_metadata:{},created_at:"2026-12-28T00:00:00Z"};
const exp=Math.floor(Date.now()/1000)+3600,enc=o=>Buffer.from(JSON.stringify(o)).toString("base64url");
const session={access_token:enc({alg:"HS256",typ:"JWT"})+"."+enc({sub:uid,aud:"authenticated",role:"authenticated",exp,iat:exp-3600,email:user.email})+".fake",refresh_token:"fake",expires_at:exp,expires_in:3600,token_type:"bearer",user};
const supplierRow={id:supplier,company_id:company,name:"Proveedor QA",address:"Depósito QA",is_active:true};
async function fixture(browser,viewport){
 const ctx=await browser.newContext({viewport,locale:"es-AR",isMobile:viewport.width<500,hasTouch:viewport.width<500,reducedMotion:"reduce"});let requests=[],orders=[],lines=[],lost=true,updated=0;
 await ctx.addInitScript(s=>{if(!sessionStorage.getItem("qa-manual-order")){localStorage.setItem("sb-stock-sur-tests-auth-token",JSON.stringify(s));sessionStorage.setItem("qa-manual-order","yes");}},session);
 await ctx.route("**/*",async route=>{
 const req=route.request(),u=new URL(req.url());if(u.hostname==="127.0.0.1")return route.continue();if(u.hostname!=="stock-sur-tests.invalid")return route.abort();
 const h={"content-type":"application/json","access-control-allow-origin":"*","access-control-allow-methods":"GET,POST,OPTIONS","access-control-allow-headers":"authorization,apikey,content-type,x-client-info,accept,range,prefer","content-range":"0-0/0"};
 if(req.method()==="OPTIONS")return route.fulfill({status:204,headers:h,body:""});let data=[];const res=u.pathname.split("/").at(-1),select=u.searchParams.get("select");
 switch(res){
 case "user":data=user;break;case "user_roles":data=[{role:"admin"}];break;case "company_users":data=select==="id"?{id:"member-1"}:[{id:"member-1",company_id:company}];break;
 case "companies":data=[{id:company,name:"Stock Sur QA",slug:"qa",status:"ACTIVE"}];break;case "company_settings":data={company_id:company,id:1,app_name:"Stock Sur",legal_name:"Stock Sur QA",quick_price_floating_enabled:false};break;
 case "suppliers":data=u.searchParams.has("id")?supplierRow:[supplierRow];break;
 case "supplier_purchase_orders":data=orders;break;case "supplier_purchase_order_lines":data=lines;break;
 case "save_manual_purchase_order":{
 const a=req.postDataJSON();requests.push(a);assert.equal(a.p_company_id,company);assert.equal(a.p_supplier_id,supplier);
 if(!orders.length){orders=[{id:orderId,company_id:company,supplier_id:supplier,source_catalog_version_id:null,order_number:101,status:"DRAFT",receipt_status:"NONE",supplier_name_snapshot:supplierRow.name,notes:a.p_form.notes??null,form_data:a.p_form,request_id:a.p_request_id,totals_by_currency:{ARS:a.p_lines[0].unit_cost*a.p_lines[0].quantity},created_at:"2026-12-28T12:00:00Z",updated_at:"2026-12-28T12:00:00Z",created_by:uid}];lines=a.p_lines.map((l,i)=>({id:id(10+i),company_id:company,purchase_order_id:orderId,line_order:i,product_name_snapshot:l.description,raw_description_snapshot:l.description,supplier_code_snapshot:l.code,quantity:l.quantity,received_quantity:0,currency:l.currency,unit_cost:l.unit_cost,line_total:l.unit_cost*l.quantity,created_at:"2026-12-28T12:00:00Z"}));}
 data=orders[0];if(lost){lost=false;return route.fulfill({status:503,headers:h,body:JSON.stringify({message:"Respuesta perdida después de commit sintético"})});}break;
 }
 case "update_supplier_purchase_order_draft":{updated++;const a=req.postDataJSON();orders[0]={...orders[0],notes:a.p_notes,updated_at:"2026-12-30T12:00:00Z"};lines=lines.map(l=>({...l,quantity:a.p_lines.find(x=>x.line_id===l.id).quantity}));data=orders[0];break;}
 default:data=u.pathname.includes("/rpc/")?{}:[];
 }
 return route.fulfill({status:200,headers:h,body:JSON.stringify(data)});
 });
 return {ctx,requests,orders:()=>orders,changeRemote:()=>{orders[0]={...orders[0],notes:"Cambio remoto QA",updated_at:"2026-12-30T12:00:00Z"};},updated:()=>updated};
}
(async()=>{await new Promise(r=>server.listen(4443,"127.0.0.1",r));const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",headless:true,args:["--no-sandbox"]});try{
 for(const [name,viewport] of [["desktop",{width:1440,height:900}],["mobile",{width:390,height:844}]]){
  const f=await fixture(browser,viewport),p=await f.ctx.newPage(),errors=[];p.on("pageerror",e=>errors.push(e.message));p.on("dialog",d=>d.accept());
  await p.clock.install();await p.goto(origin+"/purchase-orders/new");
  await p.getByRole("combobox",{name:"Proveedor registrado"}).click();await p.getByRole("option",{name:"Proveedor QA"}).click();
  await p.getByLabel("Descripción 1").fill("Manguera manual QA");await p.getByLabel("Cantidad",{exact:true}).fill("2");await p.getByLabel("Costo unitario").fill("1200");await p.getByLabel("Observaciones").fill("Orden original QA");
  await p.getByRole("button",{name:"Guardar borrador",exact:true}).first().click();
  await p.getByText(/Confirmación pendiente/).waitFor();await p.getByText(/No se pudo confirmar el guardado/).waitFor();assert.equal(f.requests.length,1);assert.equal(f.orders().length,1);
  assert(await p.getByLabel("Descripción 1").isDisabled());await p.reload();await p.getByText(/Confirmación pendiente/).waitFor();assert.equal(await p.getByLabel("Descripción 1").inputValue(),"Manguera manual QA");
  await p.getByRole("button",{name:"Reintentar misma orden",exact:true}).first().click();await p.getByRole("dialog",{name:"Orden de compra #101"}).waitFor();
  assert.equal(f.requests.length,2);assert.deepEqual(f.requests[0],f.requests[1]);assert.equal(f.orders().length,1);
  await p.getByLabel("Notas de la orden").fill("Edición local QA");
  f.changeRemote();await p.clock.fastForward(31000);
  await p.evaluate(()=>{window.dispatchEvent(new Event("offline"));window.dispatchEvent(new Event("online"));});
  await p.getByText(/La orden cambió en el servidor mientras editabas/).waitFor({timeout:15000});
  assert.equal(await p.getByLabel("Notas de la orden").inputValue(),"Edición local QA");
  assert(await p.getByRole("button",{name:"Guardar cambios",exact:true}).isDisabled());
  await p.getByRole("button",{name:"Descartar cambios y cargar versión actual",exact:true}).click();
  await p.getByRole("button",{name:"Descartar cambios",exact:true}).click();
  assert.equal(await p.getByLabel("Notas de la orden").inputValue(),"Cambio remoto QA");
  assert.equal(f.updated(),0);assert.deepEqual(errors,[]);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  console.log(JSON.stringify({name,manualRequests:2,createdOrders:1,exactRetry:true,f5:true,localDraftPreserved:true,errors}));
  await f.ctx.close();
 }
 }finally{await browser.close();server.close();}})().catch(e=>{console.error(e);process.exitCode=1;server.close();});
