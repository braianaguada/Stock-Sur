const {chromium}=require("playwright"), fs=require("node:fs"),http=require("node:http"),path=require("node:path"),assert=require("node:assert/strict");
const dist=path.resolve("dist"),out=path.resolve("../purchase-intake-captures-20261229");fs.mkdirSync(out,{recursive:true});
const types={'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.json':'application/json'};
const server=http.createServer((req,res)=>{let file=path.resolve(dist,'.'+new URL(req.url,'http://localhost').pathname);if(!file.startsWith(dist)||!fs.existsSync(file)||!fs.statSync(file).isFile())file=path.join(dist,'index.html');res.setHeader('content-type',types[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));});
const origin="http://127.0.0.1:4399";
const id=n=>"30000000-0000-4000-8000-"+String(n).padStart(12,"0");
const company=id(1),uid=id(2),supplier=id(3),orderId=id(4),item={id:id(5),sku:"10001",name:"Manguera QA",unit:"m"};
const user={id:uid,aud:"authenticated",role:"authenticated",email:"demo@stocksur.test",app_metadata:{provider:"email",providers:["email"]},user_metadata:{},created_at:"2026-12-28T00:00:00Z"};
const exp=Math.floor(Date.now()/1000)+3600,enc=o=>Buffer.from(JSON.stringify(o)).toString("base64url");
const session={access_token:enc({alg:"HS256",typ:"JWT"})+"."+enc({sub:uid,aud:"authenticated",role:"authenticated",exp,iat:exp-3600,email:user.email})+".fake",refresh_token:"fake",expires_at:exp,expires_in:3600,token_type:"bearer",user};
const docPdf=()=>{
 const txt="BT /F1 16 Tf 50 760 Td (REMITO 0001-00000088) Tj 0 -30 Td (FECHA 29/12/2026) Tj 0 -40 Td (QA001 Manguera cristal 4 1200 4800) Tj ET";
 const objects=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R] /Count 1 >>","<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>","<< /Length "+txt.length+" >>\nstream\n"+txt+"\nendstream","<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];let body="%PDF-1.4\n",offsets=[0];objects.forEach((o,i)=>{offsets.push(Buffer.byteLength(body));body+=(i+1)+" 0 obj\n"+o+"\nendobj\n";});const xref=Buffer.byteLength(body);body+="xref\n0 6\n0000000000 65535 f \n"+offsets.slice(1).map(o=>String(o).padStart(10,"0")+" 00000 n \n").join("")+"trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n"+xref+"\n%%EOF\n";return Buffer.from(body);
};
async function fixture(browser,viewport){
 let intake=null,uploads=0,confirms=0,receipts=0,writes=[],order={id:orderId,company_id:company,supplier_id:supplier,status:"SENT",receipt_status:"NONE",order_number:104,supplier_name_snapshot:"Proveedor QA",totals_by_currency:{ARS:10800},created_at:"2026-12-28T12:00:00Z",updated_at:"2026-12-28T12:00:00Z"};
 const ctx=await browser.newContext({viewport,locale:"es-AR",isMobile:viewport.width<500,hasTouch:viewport.width<500,reducedMotion:"reduce"});await ctx.addInitScript(s=>{if(!sessionStorage.getItem("qa-intake")){localStorage.setItem("sb-stock-sur-tests-auth-token",JSON.stringify(s));sessionStorage.setItem("qa-intake","1");}},session);
 await ctx.route("**/*",async route=>{
  const req=route.request(),u=new URL(req.url());if(u.hostname==="127.0.0.1")return route.continue();if(u.hostname!=="stock-sur-tests.invalid")return route.abort();
  const h={"content-type":"application/json","access-control-allow-origin":"*","access-control-allow-methods":"GET,POST,OPTIONS","access-control-allow-headers":"authorization,apikey,content-type,x-client-info,accept,range,prefer,x-upsert","content-range":"0-0/0"};if(req.method()==="OPTIONS")return route.fulfill({status:204,headers:h,body:""});
  if(u.pathname.includes("/storage/v1/object/purchase-evidence/")){uploads++;return route.fulfill({status:200,headers:h,body:JSON.stringify({Key:u.pathname.split("/object/")[1],Id:id(98)})});}
  const resource=u.pathname.split("/").at(-1),select=u.searchParams.get("select");let value=[];let a={};if(u.pathname.includes("/rpc/"))a=req.postDataJSON();
  if(req.method()!=="GET"&&u.pathname.includes("/rest/v1/"))writes.push(resource);
  switch(resource){
    case "user_roles":value=[{role:"admin"}];break;case "company_users":value=select==="id"?{id:"member-1"}:[{id:"member-1",company_id:company}];break;
    case "companies":value=[{id:company,name:"Stock Sur QA",slug:"qa",status:"ACTIVE"}];break;case "company_settings":value={company_id:company,id:1,app_name:"Stock Sur",legal_name:"Stock Sur QA",quick_price_floating_enabled:false};break;case "user":value=user;break;
    case "suppliers":value=[{id:supplier,name:"Proveedor QA",is_active:true}];break;case "supplier_purchase_orders":value=[order];break;
    case "supplier_purchase_order_lines":value=[{id:id(10),company_id:company,purchase_order_id:orderId,line_order:1,product_name_snapshot:"Manguera QA",raw_description_snapshot:"Manguera QA",supplier_code_snapshot:"QA001",quantity:9,received_quantity:receipts?4:0,currency:"ARS",unit_cost:1200,line_total:10800,created_at:order.created_at}];break;
    case "purchase_order_receipts":case "purchase_order_receipt_lines":value=[];break;
    case "list_purchase_intakes":value={rows:intake&&intake.purchase_order_id===a.p_order_id?[intake]:[],total:intake&&intake.purchase_order_id===a.p_order_id?1:0};break;
    case "get_purchase_intake":assert.equal(a.p_intake_id,intake.id);value=intake;break;
    case "create_purchase_intake":{
      assert.equal(a.p_company_id,company);assert.equal(a.p_supplier_id,supplier);
      const exists=!!intake;if(!intake)intake={id:a.p_intake_id,company_id:company,supplier_id:supplier,purchase_order_id:a.p_order_id,status:"DRAFT",revision:0,file_name:a.p_file_name,file_mime:a.p_mime,file_size:a.p_size,file_confirmed:false,document_type:null,document_number:null,document_date:null,receipt_id:null,created_at:"2026-12-29T12:00:00Z",updated_at:"2026-12-29T12:00:00Z",received_at:null,source_path:company+"/"+a.p_intake_id+"/original.pdf",file_sha256:a.p_sha256,extracted_text:null,extraction_complete:false,reviewed_lines:[]};
      value={intake,replayed:exists,same_context:intake.purchase_order_id===a.p_order_id};break;
    }
    case "confirm_purchase_evidence":intake={...intake,file_confirmed:true};value=intake;break;
    case "suggest_purchase_intake_items":value=[{code:"qa001",item_id:item.id,sku:item.sku,name:item.name,unit:item.unit}];break;
    case "search_items":value=[item];break;
    case "save_purchase_intake_review":{
      assert.equal(a.p_revision,intake.revision);intake={...intake,revision:intake.revision+1,document_type:a.p_document_type,document_number:a.p_document_number||null,document_date:a.p_document_date,extracted_text:a.p_extracted_text,extraction_complete:a.p_extraction_complete,reviewed_lines:a.p_lines};value=intake;break;
    }
    case "confirm_purchase_intake":{
      confirms++;assert.equal(intake.status,"DRAFT");assert.equal(a.p_revision,intake.revision);assert.equal(intake.reviewed_lines.length,1);assert.equal(intake.reviewed_lines[0].verified,true);assert.equal(intake.reviewed_lines[0].quantity,4);receipts++;intake={...intake,status:"RECEIVED",revision:intake.revision+1,receipt_id:id(99),received_at:"2026-12-29T15:00:00Z"};order={...order,receipt_status:"PARTIAL"};
      return route.fulfill({status:503,headers:h,body:JSON.stringify({message:"Lost response synthetic"})});
    }
    default:value=u.pathname.includes("/rpc/")?{}:[];
  }return route.fulfill({status:200,headers:h,body:JSON.stringify(value)});
 });
 return {ctx,report:()=>({uploads,confirms,receipts,writes,intake})};
}
(async()=>{await new Promise(r=>server.listen(4399,"127.0.0.1",r));const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});const results=[];try{
 for(const [name,viewport] of Object.entries({desktop:{width:1440,height:900},mobile:{width:390,height:844}})){
  const fixtureState=await fixture(browser,viewport),page=await fixtureState.ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));
  const direct=name==="desktop";const url=origin+"/purchase-orders"+(direct?"?intake=direct&supplier="+supplier:"?order="+orderId);
  await page.goto(url,{waitUntil:"domcontentloaded"});
  if(!direct){await page.getByRole("button",{name:"Cargar o ver comprobantes"}).click();}
  await page.getByRole("button",{name:"Cargar PDF o foto"}).waitFor({timeout:20000});
  await page.getByLabel("Cargar comprobante").setInputFiles({name:"remito-QA.pdf",mimeType:"application/pdf",buffer:docPdf()});
  await page.getByText(/Lectura local terminada/).waitFor({timeout:30000});
  await page.getByRole("button",{name:"Confirmar ingreso de stock"}).waitFor();
  assert.equal(fixtureState.report().receipts,0);assert.equal(fixtureState.report().uploads,1);
  const selected=page.locator("fieldset").filter({hasText:/Manguera/}).first();
  await selected.getByText(/Manguera QA.*10001/).waitFor();
  if(await page.getByLabel("Número / referencia").inputValue()==="")await page.getByLabel("Número / referencia").fill("0001-00000088");
  await selected.getByRole("checkbox").last().check();
  await page.getByRole("button",{name:"Guardar revisión"}).click();
  await page.getByText("Revisión guardada. Todavía no se cargó stock.").waitFor();
  assert.equal(fixtureState.report().receipts,0);
  await page.screenshot({path:path.join(out,name+"-review.png")});
  await page.reload({waitUntil:"domcontentloaded"});if(!direct)await page.getByRole("button",{name:"Cargar o ver comprobantes"}).click();
  await page.getByRole("button",{name:/REMITO 0001-00000088/}).click();
  await page.getByRole("button",{name:"Confirmar ingreso de stock"}).click();await page.getByRole("button",{name:"Recibir mercadería"}).click();
  await page.getByText(/Recepción confirmada\. El original/).waitFor({timeout:20000});
  await page.screenshot({path:path.join(out,name+"-received.png")});
  const report=fixtureState.report();assert.equal(report.uploads,1);assert.equal(report.confirms,1);assert.equal(report.receipts,1);assert.equal(errors.length,0);
  assert(!report.writes.some(x=>["stock_movements","stock_cost_lots","cash_sales","price_list_items"].includes(x)));
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  results.push({name,uploads:report.uploads,receipts:report.receipts,lostResponseRecovered:true,f5:true,errors});await fixtureState.ctx.close();
 }console.log(JSON.stringify(results));fs.writeFileSync(path.join(out,"results.json"),JSON.stringify(results,null,2));
 }finally{await browser.close();server.close();}})().catch(e=>{console.error(e);process.exitCode=1});
