const {chromium}=require('playwright');
const fs=require('fs');
const http=require('http'); const path=require('path');
const dist=path.resolve('dist');
const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.json':'application/json','.ico':'image/x-icon'};
const server=http.createServer((req,res)=>{let f=path.resolve(dist,'.'+new URL(req.url,'http://localhost').pathname);if(!f.startsWith(dist)||!fs.existsSync(f)||!fs.statSync(f).isFile())f=path.join(dist,'index.html');res.setHeader('content-type',types[path.extname(f)]||'application/octet-stream');res.end(fs.readFileSync(f));});
const origin='http://127.0.0.1:4227';
const company='11111111-1111-4111-8111-111111111111',company2='99999999-9999-4999-8999-999999999999',uid='22222222-2222-4222-8222-222222222222';
const user={id:uid,aud:'authenticated',role:'authenticated',email:'demo@stocksur.test',app_metadata:{provider:'email',providers:['email']},user_metadata:{},created_at:'2026-12-28T00:00:00Z'};
const exp=Math.floor(Date.now()/1000)+3600,enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const session={access_token:enc({alg:'HS256',typ:'JWT'})+'.'+enc({sub:uid,aud:'authenticated',role:'authenticated',exp,iat:exp-3600,email:user.email})+'.fake',refresh_token:'fake',expires_at:exp,expires_in:3600,token_type:'bearer',user};
const item={id:'30000000-0000-4000-8000-000000000001',company_id:company,sku:'10001',name:'Caño de cobre 3/8',supplier:'Proveedor Demo',brand:'Demo',model:null,unit:'m',category:'Cañería',attributes:null,is_active:true,demand_profile:'MEDIUM',demand_monthly_estimate:0,stock:1.5,base_cost:10000,main_price_original:20630.5,main_price_list_name:'Consumidor Final',main_price_override:19900,main_price_manual_enabled:true,main_price_freight_pct:10,main_price_tax_pct:21,main_price_pending:false};
const routes=['/','/items','/combos','/stock','/market-radar','/suppliers','/purchase-orders/new','/purchase-orders/30000000-0000-4000-8000-000000000001/edit','/purchase-orders','/price-lists','/imports','/quotes','/documents','/documents/follow-up','/services/documents','/service-jobs','/print/service-document/30000000-0000-4000-8000-000000000001','/cash','/cash-totals','/settlements','/billing','/print/billing/30000000-0000-4000-8000-000000000001','/customers','/customers/occasional','/customer-account','/technicians','/users','/settings','/items/catalog/import-legacy','/legacy-catalog-import','/public/document/qa-invalid-token','/public/service-document/qa-invalid-token','/ruta-que-no-existe'];
const variants={desktop:{width:1366,height:768},mobile:{width:390,height:844,isMobile:true,hasTouch:true}};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let stored=null, savedLines=[], savedRequests=[], writeResources=[];
let listRequests=[], outputRequests=[], failPdf=false, slowPrint=false;
const remitoId='50000000-0000-4000-8000-000000000002';
const listId='40000000-0000-4000-8000-000000000001', docId='50000000-0000-4000-8000-000000000001';
async function mockContext(browser,variant){
 const base={point_of_sale:7,document_number:566,issue_date:'2026-12-28',customer_id:null,customer_name:'Álvarez QA',customer_tax_id:'99-00000000-0',customer_kind:'GENERAL',technician_id:null,internal_remito_type:null,notes:'QA synthetic',subtotal:100,tax_total:21,total:121,created_at:'2026-12-28T12:00:00Z',source_document_id:null,source_document_type:null,source_document_number_snapshot:null,external_invoice_number:null,external_invoice_status:null,external_invoice_date:null};
 stored={...base,id:docId,doc_type:'PRESUPUESTO',status:'ENVIADO'};
 const remito={...base,id:remitoId,document_number:567,doc_type:'REMITO',status:'EMITIDO'};
 const docs=[stored,remito];
 savedLines=[{id:'line-1',document_id:docId,item_id:null,line_order:1,sku_snapshot:'SKU-QA-566',description:'Manguera QA',unit:'m',quantity:1,unit_price:121,line_total:121,pricing_mode:'MANUAL_PRICE',suggested_unit_price:121}];
 savedRequests=[];writeResources=[];listRequests=[];outputRequests=[];failPdf=false;slowPrint=false;
 const context=await browser.newContext({viewport:{width:variant.width,height:variant.height},isMobile:variant.isMobile??false,hasTouch:variant.hasTouch??false,acceptDownloads:true});
 await context.addInitScript(s=>{
   window.__qaPrintEvents=[];
   window.addEventListener("beforeprint",()=>window.__qaPrintEvents.push({type:"beforeprint",text:document.querySelector("#stock-sur-doc-print")?.textContent||""}));
   window.addEventListener("afterprint",()=>window.__qaPrintEvents.push({type:"afterprint"}));
   window.showSaveFilePicker=()=>{window.__qaPickerCalled=true;throw Error("download must use browser manager")};
   if(!sessionStorage.getItem("ux-qa-seeded")){localStorage.setItem("sb-stock-sur-tests-auth-token",JSON.stringify(s));sessionStorage.setItem("ux-qa-seeded","yes")}
 },session);
 await context.route('**/*',async route=>{
  const r=route.request(),u=new URL(r.url());if(u.hostname==='127.0.0.1' && u.pathname==='/api/render-pdf'){
   outputRequests.push(r.postDataJSON());
   if(failPdf)return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Simulated PDF failure'})});
   return route.fulfill({status:200,contentType:'application/pdf',body:Buffer.from('%PDF-1.4\n% QA synthetic download\n%%EOF')});
  }if(u.hostname==='127.0.0.1')return route.continue();
  if(u.hostname!=='stock-sur-tests.invalid')return route.abort();
  const h={'content-type':'application/json','access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'authorization,apikey,content-type,x-client-info,accept,range,prefer','content-range':'0-0/0'};
  if(r.method()==='OPTIONS')return route.fulfill({status:204,headers:h,body:''});
  const resource=u.pathname.split('/').at(-1),select=u.searchParams.get('select');let payload=[];
  if(r.method()!=='GET' && u.pathname.includes('/rest/v1/')) writeResources.push(resource);
  switch(resource){
   case 'user_roles':payload=[{role:'admin'},{role:'superadmin'}];break;
   case 'company_users':payload=select==='id'?{id:'member-1'}:[{id:'member-1',company_id:company},{id:'member-2',company_id:company2}];break;
   case 'companies':payload=[{id:company,name:'Empresa Demo',slug:'empresa-demo',status:'ACTIVE'},{id:company2,name:'Empresa Segunda',slug:'segunda',status:'ACTIVE'}];break;
   case 'company_settings':payload={company_id:company,id:1,app_name:'Stock Sur',legal_name:'Empresa Demo',logo_url:null,quick_price_floating_enabled:true,primary_color:'#2353a6',secondary_color:'#c62828',accent_color:'#eef3fb'};break;
   case 'items':payload=[item];break;
   case 'list_items_page':payload={items:[item],total:1,page:1,stats:{total:1,active:1,inStock:1,noStock:0},categories:['Cañería'],suppliers:['Proveedor Demo']};break;
   case 'suppliers':payload=[{id:'supplier-demo',company_id:company,name:'Proveedor Demo',is_active:true}];break;
   case 'price_lists':payload=[{id:listId,name:'Principal',flete_pct:10,utilidad_pct:55,impuesto_pct:21,round_mode:'none',round_to:null}];break;
   case 'item_pricing_base':payload=[{item_id:item.id,base_cost:10000,cost_known:true}];break;
   case 'price_list_items':payload=[{item_id:item.id,is_active:true,base_cost:10000,calculated_price:19900,flete_pct:10,utilidad_pct:55,impuesto_pct:21,final_price_override:null,manual_price_enabled:false}];break;
   case 'list_document_salespeople':case 'documents_page_cash_usage':payload=[];break;
   case 'list_documents_page':{
    const args=r.postDataJSON();listRequests.push(args);
    const term=(args.p_search??'').toLowerCase();const match=d=>!term||term.includes(String(d.document_number))||term.includes('alvarez')||term.includes('manguera');
    const rows=docs.filter(d=>match(d)&&(args.p_type==='ALL'||args.p_type===d.doc_type));payload={rows,total:rows.length,page:1};break;
   }
   case 'save_document_attempt_v1':case 'save_document_draft_atomic':{
    const args=r.postDataJSON().p_payload??r.postDataJSON();savedRequests.push(args);stored={...args.p_header,id:docId,status:'BORRADOR',issue_date:'2026-12-28',document_number:1,created_at:'2026-12-28T12:00:00Z',source_document_id:null,source_document_type:null,source_document_number_snapshot:null,external_invoice_number:null,external_invoice_status:null,external_invoice_date:null};
    savedLines=args.p_lines.map((line,i)=>({...line,id:'line-'+i,document_id:docId}));payload=docId;break;
   }
   case 'documents':{if(slowPrint&&u.searchParams.get('id')?.startsWith('eq.'))await sleep(6000);const selected=docs.find(d=>u.searchParams.get('id')==='eq.'+d.id);payload=r.headers().accept?.includes('vnd.pgrst.object')?(selected??null):(selected?[selected]:docs);break;}
   case 'cash_sales':payload=[{id:'qa-sale',document_id:remitoId,sold_at:'2026-12-28T14:00:00Z',amount_total:121,payment_method:'EFECTIVO_REMITO',receipt_kind:'REMITO',receipt_reference:null,status:'REGISTRADA',business_date:'2026-12-28'}];break;
   case 'cash_expenses':case 'cash_adjustments':payload=[];break;
   case 'document_lines':payload=savedLines.map(line=>({...line,document_id:u.searchParams.get('document_id')?.slice(3)}));break;
   case 'document_events':payload=[];break;
   case 'transition_document_status':if(stored)stored.status=r.postDataJSON().p_target_status;payload=null;break;
   case 'list_stock_movements_page':payload={items:[],movements:[],total:0,page:1};break;
   case 'list_pricing_items_page':payload={items:[],total:0,page:1};break;
   case 'get_stock_overview':payload=[{item_id:item.id,item_name:item.name,item_sku:item.sku,item_unit:item.unit,item_supplier:item.supplier,item_brand:item.brand,item_model:null,item_attributes:null,item_category:item.category,total:1.5,avg_daily_out_30d:0,avg_daily_out_90d:0,avg_daily_out_365d:0,demand_daily:0,days_of_cover:null,months_of_cover_low_rotation:null,health:'GRAY',low_rotation:false,demand_profile:'MEDIUM',demand_monthly_estimate:0}];break;
   case 'get_dashboard_operational_overview':payload={actions:[],metrics:{},capabilities:{cash:true,stock:true,customers:true}};break;
   case 'get_dashboard_business_insights':payload={};break;
   case 'get_dashboard_timeseries':payload={metricVersion:2,buckets:[],paymentMethods:[]};break;
   case 'get_dashboard_period_product_insights':payload={metricVersion:2,products:[],totals:{},topItems:[]};break;
   case 'list_users_with_access':payload=[];break;
      case 'get_public_document_payload':{
    const token=r.postDataJSON()?.p_token;
    payload=token==='qa-presentation-token'?{status:'ok',registered_customer:true,document:{...stored,customer_name:'Empresa pública demo'},lines:savedLines,company:{app_name:'Marca QA',legal_name:'Empresa QA',address:'Dirección ilustrativa',phone:'1111',whatsapp:'2222',email:'ventas@example.invalid',primary_color:'#15354d',secondary_color:'#267b7f',document_tagline:null}}:{status:'not_found'};
    break;
   }
   case 'get_public_service_document_payload':payload={status:'not_found'};break;
   case 'user':payload=user;break;
   default:payload=u.pathname.includes('/rpc/')?{}:[];
  }
  // Every API response is a mock. No real network connection is permitted.
  return route.fulfill({status:200,headers:h,body:JSON.stringify(payload)});
 });
 return context;
}

const assert=require('node:assert/strict');
(async()=>{
 if(!process.env.QA_USE_VITE_SERVER)await new Promise(r=>server.listen(4227,'127.0.0.1',r));
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:['--no-sandbox']});
 const results=[];
 try {
 for(const [viewport,variant] of Object.entries(variants)){
  const ctx=await mockContext(browser,variant);let page=await ctx.newPage();let errors=[];page.on('pageerror',e=>errors.push(e.message));
  const search=page.getByRole('textbox',{name:'Buscar documentos'});
  await page.goto(origin+'/documents',{waitUntil:'domcontentloaded'});
  await search.waitFor({timeout:20000}).catch(async e=>{ console.error('UI:',page.url(),(await page.locator('body').innerText()).slice(0,1200),errors); throw e; });
  const budgetResponse=page.waitForResponse(response=>response.url().includes('/rpc/list_documents_page')&&response.request().postDataJSON()?.p_search==='PRESUPUESTO-0007-00000566.pdf');
  await search.fill('PRESUPUESTO-0007-00000566.pdf');
  await budgetResponse;
  await page.getByText('0007-00000566',{exact:true}).filter({visible:true}).waitFor({timeout:10000});
  assert(listRequests.some(r=>r.p_search==='PRESUPUESTO-0007-00000566.pdf'&&r.p_page===1));
  await search.fill('0007-00000567');
  await page.getByText('0007-00000567',{exact:true}).filter({visible:true}).waitFor({timeout:10000});
  await page.waitForFunction(()=>!Array.from(document.querySelectorAll('td,p')).some(x=>x.textContent==='0007-00000566'&&x.getClientRects().length));
  assert(listRequests.some(r=>r.p_search==='0007-00000567'&&r.p_page===1));
  const print=page.getByRole('button',{name:'Imprimir',exact:true}).first();
  await print.waitFor();
  await print.click();
  let printDialog=page.getByRole("dialog",{name:"Imprimir documento"});
  let printNow=printDialog.getByRole("button",{name:"Imprimir ahora"});
  await printDialog.waitFor({timeout:12000});
  await printNow.waitFor();
  await page.waitForFunction(()=>!document.querySelector('[role="dialog"] button:disabled')?.textContent?.includes("Imprimir ahora"),{},{timeout:10000});
  await page.waitForFunction(()=>window.__qaPrintEvents.some(e=>e.type==="beforeprint"),{},{timeout:10000}).catch(()=>{});
  const autoPrintCount=await page.evaluate(()=>window.__qaPrintEvents.filter(e=>e.type==="beforeprint").length);
  assert(autoPrintCount>0,"list click never invoked Chromium native print");
  assert.equal(ctx.pages().length,1,"unexpected popup");
  const printed=await page.evaluate(()=>window.__qaPrintEvents.find(e=>e.type==="beforeprint"&&e.text.includes("Manguera QA")));
  assert(printed && printed.text.includes("0007-00000567"));
  await printDialog.getByRole("button",{name:"Cerrar",exact:true}).click();
  await printDialog.waitFor({state:"hidden"});
  assert.equal(await page.locator("#stock-sur-doc-print").count(),0);
  // Chromium headless leaves the native preview pending (Page.printToPDF
  // reports "already being printed"), unlike desktop where the user closes
  // the preview. Use a fresh tab to test future outputs without replacing print.
  await page.close();
  page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
  printDialog=page.getByRole("dialog",{name:"Imprimir documento"});printNow=printDialog.getByRole("button",{name:"Imprimir ahora"});
  await page.goto(origin+'/documents',{waitUntil:'domcontentloaded'});
  await page.getByRole('textbox',{name:'Buscar documentos'}).fill('0007-00000567');
  await page.getByText('0007-00000567',{exact:true}).filter({visible:true}).waitFor({timeout:10000});
  await page.getByRole('button',{name:'Descargar PDF',exact:true}).first().waitFor();
  const nativePromise=page.waitForEvent('download');
  await page.getByRole('button',{name:'Descargar PDF',exact:true}).first().click();
  const downloaded=await nativePromise;
  assert.equal(downloaded.suggestedFilename(),'REMITO-0007-00000567.pdf');
  assert((fs.readFileSync(await downloaded.path()).toString()).startsWith('%PDF-1.4'));
  assert(!await page.evaluate(()=>window.__qaPickerCalled));
  assert.equal(outputRequests.length,1);
  assert.equal(outputRequests[0].proof.documentId,remitoId);
  await page.getByRole('button',{name:'Ver detalle',exact:true}).first().click();
  await page.getByRole('button',{name:'Abrir impresion'}).waitFor({timeout:10000});
  await page.reload({waitUntil:'domcontentloaded'});
  const detailPrint=page.getByRole('button',{name:'Abrir impresion'});
  await detailPrint.waitFor({timeout:12000});
  // Slow preparation expires transient user activation; native retry remains
  // available even with popup creation unavailable, without overriding print.
  await page.evaluate(()=>{window.open=()=>null;});
  slowPrint=true;
  await detailPrint.click();
  await printDialog.waitFor();
  await printNow.waitFor();
  await page.waitForFunction(()=>!Array.from(document.querySelectorAll('button')).find(b=>b.textContent?.includes("Imprimir ahora"))?.disabled,{},{timeout:18000});
  const prior=await page.evaluate(()=>window.__qaPrintEvents.filter(e=>e.type==="beforeprint").length);
  assert.equal(prior,0,"slow preparation should not auto print after activation expires");
  const pdf=await page.pdf({format:"A4",printBackground:true,preferCSSPageSize:true});
  const {getDocument}=await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdfDoc=await getDocument({data:new Uint8Array(pdf),useSystemFonts:true}).promise;
  assert.equal(pdfDoc.numPages,1);
  const dims=(await pdfDoc.getPage(1)).view;assert(Math.abs((dims[2]-dims[0])-595)<2 && Math.abs((dims[3]-dims[1])-842)<2,"not A4");
  const pageText=await (await pdfDoc.getPage(1)).getTextContent();
  const bodyText=pageText.items.map(x=>x.str||"").join(" ");
  assert(bodyText.includes("Manguera QA")&&bodyText.includes("0007-00000567"));
  assert(!bodyText.includes("Imprimir ahora")&&!bodyText.includes("Buscar documentos")&&!bodyText.includes("Configuración"));
  const footer=pageText.items.find(x=>/No reemplaza comprobante fiscal/i.test(x.str||""));
  assert(footer && footer.transform[5]<65, "footer not anchored");
  if(process.env.QA_OUTPUT){fs.mkdirSync(process.env.QA_OUTPUT,{recursive:true});fs.writeFileSync(path.join(process.env.QA_OUTPUT,'native-'+viewport+'.pdf'),pdf);await page.screenshot({path:path.join(process.env.QA_OUTPUT,'print-workspace-'+viewport+'.png')});}
  await pdfDoc.destroy();

  const beforeManual=await page.evaluate(()=>window.__qaPrintEvents.filter(e=>e.type==="beforeprint").length);
  await printNow.click();
  await page.waitForFunction(n=>window.__qaPrintEvents.filter(e=>e.type==="beforeprint").length>n,beforeManual,{timeout:10000});
  const targets=ctx.pages().map(current=>current.url()); console.log("native print targets",viewport,targets);
  assert.equal(targets.filter(url=>url.startsWith(origin)).length,1,"app opened another tab");

  slowPrint=false;
  await printDialog.getByRole("button",{name:"Cerrar",exact:true}).click();
  await printDialog.waitFor({state:"hidden"});
  await detailPrint.waitFor();
  failPdf=true;
  await page.getByRole('dialog').getByRole('button',{name:'Descargar PDF'}).click();
  await page.getByText('No se pudo descargar el PDF',{exact:true}).waitFor({timeout:10000});
  assert.equal(outputRequests.length,2);
  assert.equal(errors.length,0);
  assert(!writeResources.some(resource=>!['list_documents_page','documents_page_cash_usage','get_remito_workflow_capability','get_remito_return_status','get_stock_overview','list_document_salespeople','list_items_page','list_pricing_items_page'].includes(resource)&&/save|insert|update|issue|register|delete|approve|cancel/.test(resource)));
  await page.goto(origin+'/cash?date=2026-12-28&view=1',{waitUntil:'domcontentloaded'});
  const excelTrigger=page.getByRole('button',{name:'Excel del día',exact:true});
  await excelTrigger.waitFor({timeout:15000});
  await excelTrigger.click();
  const excelPromise=page.waitForEvent('download');
  await page.getByRole('dialog').getByRole('button',{name:'Excel del día',exact:true}).click();
  const excel=await excelPromise;
  assert.equal(excel.suggestedFilename(),'Caja-2026-12-28.xlsx');
  const bytes=fs.readFileSync(await excel.path());
  assert.equal(bytes.subarray(0,2).toString(),'PK');
  const XLSX=require('xlsx');const workbook=XLSX.read(bytes,{type:'buffer'});
  assert.deepEqual(XLSX.utils.sheet_to_json(workbook.Sheets.Caja,{header:1})[1],['REMITO','X',7,567,121,'EFECT REM']);
  assert(!writeResources.some(resource=>/get_or_create_cash_closure|save|insert|update|issue|register|delete|approve|cancel/.test(resource)));
  assert(!await page.evaluate(()=>window.__qaPickerCalled));
  assert.equal(errors.length,0);
  failPdf=false;
  await page.goto(origin+'/public/document/qa-presentation-token?iva=oculto',{waitUntil:'domcontentloaded'});
  await page.getByText('Empresa pública demo',{exact:true}).waitFor({timeout:12000});
  assert(await page.getByText('WhatsApp',{exact:true}).isVisible());
  assert(await page.getByText('Marca QA',{exact:true}).first().isVisible());
  assert.equal(await page.getByText('IVA incluido (21%)',{exact:true}).count(),0);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  const publicDownload=page.waitForEvent('download');
  await page.getByRole('button',{name:'Descargar PDF'}).focus();
  await page.keyboard.press('Enter');
  assert((await publicDownload).suggestedFilename().includes('0007-00000566'));
  assert.equal(outputRequests.at(-1).proof.mode,'public');
  await page.reload({waitUntil:'domcontentloaded'});
  await page.getByText('Empresa pública demo',{exact:true}).waitFor({timeout:12000});
  assert.equal(await page.getByText('IVA incluido (21%)',{exact:true}).count(),0);
  assert.equal(errors.length,0);
  results.push({viewport,search:true,nativeBeforePrint:true,autoPrintCount,noPopup:true,printOnlyPdf:true,popupBlockedWorks:true,nativeDownload:downloaded.suggestedFilename(),nativeExcel:excel.suggestedFilename(),f5DetailRecovery:true,pdf503Feedback:true,publicKeyboardDownload:true,publicF5Compact:true,pageErrors:errors});
  await ctx.close();
 }
 console.log(JSON.stringify(results,null,2));
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
