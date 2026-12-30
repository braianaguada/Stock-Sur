const {chromium}=require("playwright"), fs=require("node:fs"),http=require("node:http"),path=require("node:path"),assert=require("node:assert/strict");
const dist=path.resolve("dist"),out=path.resolve("../supplier-account-return-captures-20261229");fs.mkdirSync(out,{recursive:true});
const types={'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.json':'application/json'};
const server=http.createServer((req,res)=>{let file=path.resolve(dist,'.'+new URL(req.url,'http://localhost').pathname);if(!file.startsWith(dist)||!fs.existsSync(file)||!fs.statSync(file).isFile())file=path.join(dist,'index.html');res.setHeader('content-type',types[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));});
const origin="http://127.0.0.1:4411";
const id=n=>"30000000-0000-4000-8000-"+String(n).padStart(12,"0");
const company=id(1),uid=id(2),supplier=id(3),orderId=id(4),item={id:id(5),sku:"10001",name:"Manguera QA",unit:"m"};
const user={id:uid,aud:"authenticated",role:"authenticated",email:"demo@stocksur.test",app_metadata:{provider:"email",providers:["email"]},user_metadata:{},created_at:"2026-12-28T00:00:00Z"};
const exp=Math.floor(Date.now()/1000)+3600,enc=o=>Buffer.from(JSON.stringify(o)).toString("base64url");
const session={access_token:enc({alg:"HS256",typ:"JWT"})+"."+enc({sub:uid,aud:"authenticated",role:"authenticated",exp,iat:exp-3600,email:user.email})+".fake",refresh_token:"fake",expires_at:exp,expires_in:3600,token_type:"bearer",user};
const docPdf=()=>{
 const txt="BT /F1 16 Tf 50 760 Td (FACTURA 0001-00000088) Tj 0 -30 Td (FECHA 29/12/2026) Tj 0 -40 Td (QA001 Manguera cristal 4 1200 4800) Tj ET";
 const objects=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R] /Count 1 >>","<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>","<< /Length "+txt.length+" >>\nstream\n"+txt+"\nendstream","<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];let body="%PDF-1.4\n",offsets=[0];objects.forEach((o,i)=>{offsets.push(Buffer.byteLength(body));body+=(i+1)+" 0 obj\n"+o+"\nendobj\n";});const xref=Buffer.byteLength(body);body+="xref\n0 6\n0000000000 65535 f \n"+offsets.slice(1).map(o=>String(o).padStart(10,"0")+" 00000 n \n").join("")+"trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n"+xref+"\n%%EOF\n";return Buffer.from(body);
};
async function setup(browser,viewport,viewer=false,inactive=false){
 const invoice={invoice_id:id(40),invoice_number:"QA-F001",issue_date:"2026-12-29",currency:"ARS",gross:600000,paid:0,credits:0,balance:600000,revision:1};
 const invoice2={...invoice,invoice_id:id(41),invoice_number:"QA-F002",gross:200000,balance:200000};
 const expense={invoice_id:invoice.invoice_id,invoice_number:invoice.invoice_number,expense_key:"qa transporte:flete001",reference:"FLETE001",payee:"QA Transporte",category:"Flete",gross_ars:10000,paid_ars:0,balance_ars:10000,revision:1};
 const lot={id:id(30),item_id:item.id,sku:item.sku,name:item.name,unit:"m",stock_quantity:400,original_unit_cost:1200,received_at:"2026-12-29T12:00:00Z",reference:"QA Remito",receipt_id:id(31),intake_id:id(32),order_number:104,lot_id:id(33),remaining_qty:300,invoice_id:invoice.invoice_id,invoice_number:invoice.invoice_number,current_revision:1,net_unit_cost:1200,landed_unit_cost:1220,valuation_event_id:id(44),base_cost:1200,is_latest_purchase:true};
 let payments=[],credits=[],returns=[],paymentRequests=[],returnRequests=[],writes=[];
 const ctx=await browser.newContext({viewport,locale:"es-AR",isMobile:viewport.width<500,hasTouch:viewport.width<500,reducedMotion:"reduce"});
 await ctx.addInitScript(s=>{if(!sessionStorage.getItem("qa-payables")){localStorage.setItem("sb-stock-sur-tests-auth-token",JSON.stringify(s));sessionStorage.setItem("qa-payables","1");}},session);
 if(viewer) await ctx.addInitScript(({key,value})=>sessionStorage.setItem(key,JSON.stringify(value)),{key:"purchase-account-draft:"+company+":"+supplier+":"+uid,value:{version:1,target:{kind:"SUPPLIER",invoice},date:"2026-12-29",value:"50000",reference:"QA-REVOCADO",currency:"ARS",method:"TRANSFERENCIA",rate:"1",checked:true,pending:true}});
 await ctx.route("**/*",async route=>{
 const req=route.request(),u=new URL(req.url());if(u.hostname==="127.0.0.1")return route.continue();if(u.hostname!=="stock-sur-tests.invalid")return route.abort();
 const h={"content-type":"application/json","access-control-allow-origin":"*","access-control-allow-methods":"GET,POST,OPTIONS","access-control-allow-headers":"authorization,apikey,content-type,x-client-info,accept,range,prefer","content-range":"0-0/0"};if(req.method()==="OPTIONS")return route.fulfill({status:204,headers:h,body:""});
 const res=u.pathname.split("/").at(-1),select=u.searchParams.get("select");let a={},value=[];if(u.pathname.includes("/rpc/"))a=req.postDataJSON();if(req.method()!=="GET"&&u.pathname.includes("/rest/v1/"))writes.push(res);
 switch(res){
 case "user_roles":value=[{role:viewer?"user":"admin"}];break;case "company_user_permissions":value=viewer?[{permission_id:"view",effect:"ALLOW"},{permission_id:"account",effect:"ALLOW"}]:[];break;case "permissions":value=[{id:"view",code:"suppliers.view"},{id:"account",code:"suppliers.account.view"}];break;case "company_users":value=select==="id"?{id:"member-1"}:[{id:"member-1",company_id:company}];break;
 case "companies":value=[{id:company,name:"Stock Sur QA",slug:"qa",status:"ACTIVE"}];break;case "company_settings":value={company_id:company,id:1,app_name:"Stock Sur",legal_name:"Stock Sur QA",quick_price_floating_enabled:false};break;case "user":value=user;break;
 case "suppliers":value=inactive&&u.searchParams.get("is_active")==="eq.true"?[]:[{id:supplier,name:"Proveedor QA",is_active:!inactive}];break;case "supplier_purchase_orders":value=[];break;
 case "get_supplier_purchase_account":{
 const paid=payments.filter(p=>p.party_kind==="SUPPLIER").reduce((a,p)=>a+p.balance_amount,0),credit=credits.reduce((a,p)=>a+p.amount,0),externalPaid=payments.filter(p=>p.party_kind==="EXTERNAL_EXPENSE").reduce((a,p)=>a+p.balance_amount,0);
 value={summary:[{currency:"ARS",gross:600000,paid,credits:credit,due:600000-paid-credit,credit_balance:0}],invoices:[{...invoice,paid,credits:credit,balance:invoice.gross-paid-credit},invoice2],invoice_count:2,
 external:[{...expense,paid_ars:externalPaid,balance_ars:expense.gross_ars-externalPaid}],external_count:1,external_due_ars:expense.gross_ars-externalPaid,external_credit_ars:0,payments,payment_count:payments.length,credits,credit_count:credits.length};break;}
 case "list_purchase_cash_payment_candidates":value=[{id:id(77),business_date:a.p_date,spent_at:"2026-12-29T16:00:00Z",amount_total:a.p_amount,description:"Gasto real QA ya registrado",receipt_reference:"QA-EXISTENTE"}];break;
 case "register_purchase_payment":{
 paymentRequests.push(a);const prior=payments.find(p=>p.id===a.p_id);
 if(prior){assert.deepEqual(a,paymentRequests.find(p=>p.p_id===a.p_id));value={payment:prior,replayed:true};break;}
 const payment={id:a.p_id,company_id:company,supplier_id:supplier,party_kind:a.p_party_kind,payee_snapshot:a.p_party_kind==="SUPPLIER"?"Proveedor QA":"QA Transporte",payment_date:a.p_date,method:a.p_method,
 payment_currency:a.p_payment_currency,payment_amount:a.p_payment_amount,balance_currency:"ARS",balance_amount:a.p_allocations.reduce((sum,x)=>sum+x.amount,0),exchange_rate:a.p_rate,reference:a.p_reference,cash_expense_id:a.p_existing_cash_expense,cash_link_origin:a.p_existing_cash_expense?"LINKED":null,cancelled_at:null,cancel_reason:null,allocations:a.p_allocations.map(x=>({invoice_id:x.invoice_id,invoice_number:x.invoice_id===invoice.invoice_id?invoice.invoice_number:invoice2.invoice_number,amount:x.amount,expense_key:a.p_expense_key}))};
 payments.push(payment);
 if(a.p_party_kind==="SUPPLIER"){assert.equal(a.p_existing_cash_expense,id(77));return route.fulfill({status:503,headers:h,body:JSON.stringify({message:"Respuesta perdida simulada"})});}
 value={payment,replayed:false};break;}
 case "register_purchase_credit_note":{const n={id:a.p_id,invoice_id:a.p_invoice_id,credit_reference:a.p_reference,credit_date:a.p_date,currency:"ARS",amount:a.p_amount,note:a.p_note,cancelled_at:null,cancel_reason:null};credits.push(n);value=n;break;}
 case "list_purchase_cost_candidates":value={total:1,rows:[{...lot,remaining_qty:lot.remaining_qty-returns.reduce((s,r)=>s+r.lines[0].quantity,0)}]};break;
 case "list_supplier_purchase_returns":value={total:returns.length,rows:returns};break;
 case "issue_purchase_supplier_return":{
 returnRequests.push(a);const prior=returns.find(p=>p.id===a.p_id);if(prior){assert.deepEqual(a,returnRequests.find(p=>p.p_id===a.p_id));value={return:prior,replayed:true};break;}
 const rt={id:a.p_id,reference:a.p_reference,return_date:a.p_date,reason:a.p_reason,status:"ISSUED",cancel_reason:null,lines:[{id:id(90),receipt_line_id:a.p_lines[0].receipt_line_id,item_id:lot.item_id,sku:lot.sku,item_name:lot.name,stock_unit:lot.unit,quantity:a.p_lines[0].quantity,effective_unit_cost:1220}],credits:[]};returns.push(rt);
 return route.fulfill({status:503,headers:h,body:JSON.stringify({message:"Respuesta perdida simulada"})});}
 case "list_supplier_return_credit_candidates":value=credits.map(x=>({id:x.id,credit_reference:x.credit_reference,credit_date:x.credit_date,currency:x.currency,amount:x.amount,invoice_number:invoice.invoice_number}));break;
 case "link_supplier_return_credit":{const returnRow=returns.find(r=>r.id===a.p_return_id),credit=credits.find(c=>c.id===a.p_credit_id);returnRow.credits.push({id:credit.id,reference:credit.credit_reference,currency:credit.currency,amount:credit.amount,cancelled_at:null});value={return_id:a.p_return_id,credit_id:a.p_credit_id};break;}
 default:value=u.pathname.includes("/rpc/")?{}:[];
 }return route.fulfill({status:200,headers:h,body:JSON.stringify(value)});
 });
 return {ctx,report:()=>({payments,credits,returns,paymentRequests,returnRequests,writes})};
}
(async()=>{await new Promise(r=>server.listen(4411,"127.0.0.1",r));const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});const rows=[];
 try{for(const[name,viewport]of Object.entries({desktop:{width:1440,height:900},mobile:{width:390,height:844}})){
 const f=await setup(browser,viewport,false,name==="mobile"),page=await f.ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.goto(origin+"/purchase-orders?intake=payables&supplier="+supplier,{waitUntil:"domcontentloaded"});await page.getByRole("button",{name:"Registrar pago",exact:true}).first().click();
 if(name==="mobile")assert(await page.getByRole("combobox").filter({hasText:"Proveedor QA (inactivo)"}).count()>0);
 await page.getByLabel("Fecha real del pago").fill("2026-12-29");await page.getByLabel("Imputar (ARS)").fill("50000");await page.getByLabel("Medio de pago",{exact:true}).selectOption("EFECTIVO_CAJA");await page.getByLabel("Referencia del pago").fill("QA-PAY001");if(name==="mobile"){await page.getByRole("button",{name:"Buscar facturas pendientes"}).click();await page.getByLabel("Otra factura").selectOption(id(41));await page.getByRole("button",{name:"Agregar",exact:true}).click();await page.getByLabel("Importe",{exact:true}).fill("10000");}await page.getByRole("button",{name:"Buscar gasto ya cargado"}).click();await page.getByLabel(/Gasto real QA ya registrado/).check();await page.getByLabel(/Confirmo que el pago sucedió/).check();
 await page.getByRole("button",{name:"Registrar pago confirmado"}).click();await page.getByText("Respuesta perdida simulada",{exact:true}).waitFor();page.once("dialog",d=>void d.accept());await page.reload({waitUntil:"domcontentloaded"});
 await page.getByText(/Gasto seleccionado: Gasto real QA/).waitFor({timeout:20000});await page.getByRole("button",{name:"Reintentar mismo pago"}).click();await page.getByText(/Pago real y gasto de Caja vinculados/).waitFor();
 assert.equal(f.report().payments.length,1);assert.equal(f.report().paymentRequests.length,2);assert.equal(f.report().paymentRequests[0].p_allocations.length,name==="mobile"?2:1);
 await page.getByRole("button",{name:"Gastos externos"}).click();await page.getByRole("button",{name:"Registrar pago",exact:true}).first().click();await page.getByLabel("Fecha real del pago").fill("2026-12-29");await page.getByLabel("Imputar (ARS)").fill("10000");await page.getByLabel("Referencia del pago").fill("QA-EXT001");await page.getByLabel(/Confirmo que el pago sucedió/).check();await page.getByRole("button",{name:"Registrar pago confirmado"}).click();await page.getByText(/Pago registrado\. No modifica el efectivo/).waitFor();
 await page.getByRole("button",{name:"Facturas",exact:true}).click();await page.getByRole("button",{name:"Nota de crédito",exact:true}).first().click();await page.getByLabel("Referencia nota").fill("NC-QA");await page.getByLabel("Fecha nota").fill("2026-12-29");await page.getByLabel("Importe ARS").fill("10000");await page.getByLabel(/Confirmo la nota de crédito/).check();await page.getByRole("button",{name:"Registrar nota de crédito"}).click();await page.getByText(/Nota de crédito registrada/).waitFor();
 await page.screenshot({path:path.join(out,name+"-account.png")});
 await page.goto(origin+"/purchase-orders?intake=returns&supplier="+supplier,{waitUntil:"domcontentloaded"});await page.getByLabel(/Devolver Manguera QA/).check();await page.getByLabel("Referencia de devolución").fill("QA-RET001");await page.getByLabel("Fecha",{exact:true}).fill("2026-12-29");await page.getByLabel("Motivo",{exact:true}).fill("Devolución real QA");await page.getByLabel(/Cantidad a devolver/).fill("50");await page.getByLabel(/Confirmo la salida física/).check();await page.getByRole("button",{name:"Confirmar salida al proveedor"}).click();await page.getByText("Respuesta perdida simulada",{exact:true}).waitFor();
 page.once("dialog",d=>void d.accept());await page.reload({waitUntil:"domcontentloaded"});await page.getByRole("button",{name:"Reintentar misma devolución"}).click();await page.getByText(/Devolución registrada en las partidas/).waitFor();
 await page.getByRole("button",{name:"Vincular nota de crédito"}).click();await page.getByLabel("Nota de crédito del proveedor").selectOption(f.report().credits[0].id);
 await page.getByRole("button",{name:"Vincular",exact:true}).click();await page.getByText(/Nota vinculada sin modificar/).waitFor();assert.equal(await page.getByRole("button",{name:"Anular devolución"}).isDisabled(),true);
 await page.screenshot({path:path.join(out,name+"-return.png")});
 const report=f.report();assert.equal(report.payments.length,2);assert.equal(report.credits.length,1);assert.equal(report.returns.length,1);assert.equal(report.returnRequests.length,2);assert(!report.writes.some(x=>["stock_movements","cash_expenses","cash_sales","price_list_items"].includes(x)));assert.equal(errors.length,0);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 rows.push({name,actualFixturePayments:2,creditNotes:1,returnCount:1,duplicateRequestsRecovered:2,errors});await f.ctx.close();
 }
 const readOnly=await setup(browser,{width:1440,height:900},true),page=await readOnly.ctx.newPage();
 await page.goto(origin+"/purchase-orders?intake=payables&supplier="+supplier,{waitUntil:"domcontentloaded"});
 await page.getByText("Factura QA-F001",{exact:true}).waitFor();
 assert.equal(await page.getByRole("button",{name:"Registrar pago confirmado"}).count(),0);
 assert.equal(await page.getByRole("button",{name:"Reintentar mismo pago"}).count(),0);
 assert.equal(await page.getByRole("button",{name:"Registrar pago",exact:true}).count(),0);
 assert.equal(readOnly.report().paymentRequests.length,0);
 assert(await page.evaluate(({key})=>Boolean(sessionStorage.getItem(key)),{key:"purchase-account-draft:"+company+":"+supplier+":"+uid}));
 rows.push({viewer:"restored pending write hidden and retained, zero mutations"});await readOnly.ctx.close();
 console.log(JSON.stringify(rows));fs.writeFileSync(path.join(out,"results.json"),JSON.stringify(rows,null,2));}finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
