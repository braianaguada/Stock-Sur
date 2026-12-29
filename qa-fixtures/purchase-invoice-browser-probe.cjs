const {chromium}=require("playwright"), fs=require("node:fs"),http=require("node:http"),path=require("node:path"),assert=require("node:assert/strict");
const dist=path.resolve("dist"),out=path.resolve("../purchase-invoice-captures-20261229");fs.mkdirSync(out,{recursive:true});
const types={'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.json':'application/json'};
const server=http.createServer((req,res)=>{let file=path.resolve(dist,'.'+new URL(req.url,'http://localhost').pathname);if(!file.startsWith(dist)||!fs.existsSync(file)||!fs.statSync(file).isFile())file=path.join(dist,'index.html');res.setHeader('content-type',types[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));});
const origin="http://127.0.0.1:4402";
const id=n=>"30000000-0000-4000-8000-"+String(n).padStart(12,"0");
const company=id(1),uid=id(2),supplier=id(3),orderId=id(4),item={id:id(5),sku:"10001",name:"Manguera QA",unit:"m"};
const user={id:uid,aud:"authenticated",role:"authenticated",email:"demo@stocksur.test",app_metadata:{provider:"email",providers:["email"]},user_metadata:{},created_at:"2026-12-28T00:00:00Z"};
const exp=Math.floor(Date.now()/1000)+3600,enc=o=>Buffer.from(JSON.stringify(o)).toString("base64url");
const session={access_token:enc({alg:"HS256",typ:"JWT"})+"."+enc({sub:uid,aud:"authenticated",role:"authenticated",exp,iat:exp-3600,email:user.email})+".fake",refresh_token:"fake",expires_at:exp,expires_in:3600,token_type:"bearer",user};
const docPdf=()=>{
 const txt="BT /F1 16 Tf 50 760 Td (FACTURA 0001-00000088) Tj 0 -30 Td (FECHA 29/12/2026) Tj 0 -40 Td (QA001 Manguera cristal 4 1200 4800) Tj ET";
 const objects=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R] /Count 1 >>","<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>","<< /Length "+txt.length+" >>\nstream\n"+txt+"\nendstream","<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];let body="%PDF-1.4\n",offsets=[0];objects.forEach((o,i)=>{offsets.push(Buffer.byteLength(body));body+=(i+1)+" 0 obj\n"+o+"\nendobj\n";});const xref=Buffer.byteLength(body);body+="xref\n0 6\n0000000000 65535 f \n"+offsets.slice(1).map(o=>String(o).padStart(10,"0")+" 00000 n \n").join("")+"trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n"+xref+"\n%%EOF\n";return Buffer.from(body);
};
async function fixture(browser,viewport){
 let evidence=null,uploads=0,requests=[],post=null,priceWrites=0,writes=[],base=900;
 const row={id:id(30),item_id:item.id,sku:item.sku,name:item.name,unit:"m",stock_quantity:500,original_unit_cost:null,received_at:"2026-12-29T12:00:00Z",reference:"QA Remito",receipt_id:id(31),intake_id:id(32),order_number:104,lot_id:id(33),remaining_qty:500,invoice_id:null,invoice_number:null,current_revision:null,net_unit_cost:null,landed_unit_cost:null,valuation_event_id:null,base_cost:base,is_latest_purchase:true};
 const ctx=await browser.newContext({viewport,locale:"es-AR",isMobile:viewport.width<500,hasTouch:viewport.width<500,reducedMotion:"reduce"});
 await ctx.addInitScript(s=>{if(!sessionStorage.getItem("qa-costs")){localStorage.setItem("sb-stock-sur-tests-auth-token",JSON.stringify(s));sessionStorage.setItem("qa-costs","1");}},session);
 await ctx.route("**/*",async route=>{
  const req=route.request(),u=new URL(req.url());if(u.hostname==="127.0.0.1")return route.continue();if(u.hostname!=="stock-sur-tests.invalid")return route.abort();
  const h={"content-type":"application/json","access-control-allow-origin":"*","access-control-allow-methods":"GET,POST,OPTIONS","access-control-allow-headers":"authorization,apikey,content-type,x-client-info,accept,range,prefer,x-upsert","content-range":"0-0/0"};if(req.method()==="OPTIONS")return route.fulfill({status:204,headers:h,body:""});
  if(u.pathname.includes("/storage/v1/object/purchase-evidence/")){uploads++;return route.fulfill({status:200,headers:h,body:JSON.stringify({Key:u.pathname.split("/object/")[1],Id:id(98)})});}
  const res=u.pathname.split("/").at(-1),select=u.searchParams.get("select");let value=[];let a={};if(u.pathname.includes("/rpc/"))a=req.postDataJSON();if(req.method()!=="GET"&&u.pathname.includes("/rest/v1/"))writes.push(res);
  switch(res){
   case "user_roles":value=[{role:"admin"}];break;case "company_users":value=select==="id"?{id:"member-1"}:[{id:"member-1",company_id:company}];break;
   case "companies":value=[{id:company,name:"Stock Sur QA",slug:"qa",status:"ACTIVE"}];break;case "company_settings":value={company_id:company,id:1,app_name:"Stock Sur",legal_name:"Stock Sur QA",quick_price_floating_enabled:false};break;case "user":value=user;break;
   case "suppliers":value=[{id:supplier,name:"Proveedor QA",is_active:true}];break;case "supplier_purchase_orders":value=[];break;
   case "list_purchase_cost_candidates":value={total:1,rows:[{...row,base_cost:base,...(post?{invoice_id:id(40),invoice_number:"0001-00000088",current_revision:1,net_unit_cost:1000,landed_unit_cost:1020,valuation_event_id:post.p_request_id}:{})}]};break;
   case "create_purchase_cost_evidence":assert.equal(a.p_company_id,company);assert.equal(a.p_supplier_id,supplier);evidence=evidence??{id:a.p_id,company_id:company,supplier_id:supplier,source_path:company+"/costs/"+a.p_id+"/original.pdf",file_name:a.p_name,file_confirmed:false};value={receipt_intake_id:null,evidence,replayed:false};break;
   case "confirm_purchase_cost_evidence":evidence={...evidence,file_confirmed:true};value=evidence;break;
   case "post_purchase_cost_invoice":
    requests.push(a);assert.equal(a.p_net,500000);assert.equal(a.p_vat,105000);assert.equal(a.p_lines[0].net_ars,500000);assert.equal(a.p_lines[0].outside_charges_ars,10000);
    if(!post){post=a;return route.fulfill({status:503,headers:h,body:JSON.stringify({message:"Respuesta perdida simulada"})});}
    assert.deepEqual(a,post);value={invoice_id:id(40),event_id:post.p_request_id,revision:1,replayed:true};break;
   case "apply_confirmed_purchase_base_cost":priceWrites++;assert.equal(a.p_expected_cost,900);assert.equal(a.p_event_id,post.p_request_id);base=1000;value={item_id:item.id,previous_cost:900,base_cost:1000,event_id:a.p_event_id};break;
   default:value=u.pathname.includes("/rpc/")?{}:[];
  }return route.fulfill({status:200,headers:h,body:JSON.stringify(value)});
 });
 return {ctx,report:()=>({uploads,requests,post,priceWrites,writes,base})};
}
(async()=>{await new Promise(r=>server.listen(4402,"127.0.0.1",r));const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});const results=[];try{
 for(const [name,viewport] of Object.entries({desktop:{width:1440,height:900},mobile:{width:390,height:844}})){
 const f=await fixture(browser,viewport),page=await f.ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.goto(origin+"/purchase-orders?intake=costs&supplier="+supplier,{waitUntil:"domcontentloaded"});
 await page.getByLabel(/Elegir Manguera QA/).check();
 await page.getByLabel("Cargar factura privada").setInputFiles({name:"factura-QA.pdf",mimeType:"application/pdf",buffer:docPdf()});
 await page.getByText("factura-QA.pdf",{exact:true}).waitFor({timeout:20000});
 await page.getByLabel("Número de factura").fill("0001-00000088");await page.getByLabel("Fecha",{exact:true}).fill("2026-12-29");
 await page.getByLabel("Mercadería neta (ARS)").fill("500000");await page.getByLabel("IVA recuperable (ARS)").fill("105000");
 await page.getByRole("button",{name:"Agregar gasto"}).click();await page.getByLabel("Referencia",{exact:true}).fill("FLETE-901");await page.getByLabel("Pagadero a").fill("QA Transporte");await page.getByLabel("Importe neto ARS").fill("10000");await page.getByLabel("Neto mercadería",{exact:true}).fill("500000");
 await page.getByRole("button",{name:"Distribuir cargos por neto"}).click();await page.getByText("Imputación coincide con factura y gastos.").waitFor();
 assert.equal(f.report().requests.length,0);
 await page.screenshot({path:path.join(out,name+"-review.png")});
 page.once("dialog",d=>void d.accept());await page.reload({waitUntil:"domcontentloaded"});
 await page.getByText("Imputación coincide con factura y gastos.").waitFor({timeout:20000});
 assert.equal(await page.getByLabel("Neto mercadería",{exact:true}).inputValue(),"500000");
 await page.getByRole("button",{name:"Confirmar factura y costos"}).click();await page.getByRole("button",{name:"Confirmar costos",exact:true}).click();await page.getByText("Respuesta perdida simulada",{exact:true}).waitFor();
 assert.equal(f.report().uploads,1);assert.equal(f.report().requests.length,1);
 await page.getByRole("button",{name:"Confirmar factura y costos"}).click();await page.getByRole("button",{name:"Confirmar costos",exact:true}).click();
 await page.getByText(/Factura conciliada\. Revisión 1 registrada/).waitFor({timeout:20000});
 await page.getByRole("button",{name:"Actualizar costo base"}).click();await page.getByRole("button",{name:"Actualizar listas"}).click();await page.getByText(/Costo base actualizado/).waitFor();
 await page.screenshot({path:path.join(out,name+"-confirmed.png")});
 const info=f.report();assert.equal(info.requests.length,2);assert.equal(info.uploads,1);assert.equal(info.priceWrites,1);assert.equal(info.base,1000);assert(!info.writes.some(x=>["stock_movements","stock_cost_lots","cash_sales","cash_expenses","price_list_items"].includes(x)));assert.equal(errors.length,0);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);results.push({name,uploads:info.uploads,invoiceRequests:info.requests.length,invoices:1,baseUpdates:1,f5:true,errors});await f.ctx.close();
 }console.log(JSON.stringify(results));fs.writeFileSync(path.join(out,"results.json"),JSON.stringify(results,null,2));
 }finally{await browser.close();server.close();}})().catch(e=>{console.error(e);process.exitCode=1});
