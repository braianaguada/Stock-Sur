const {chromium}=require('playwright');
const fs=require('fs');
const http=require('http'); const path=require('path');
const dist=path.resolve('dist');
const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.json':'application/json','.ico':'image/x-icon'};
const server=http.createServer((req,res)=>{let f=path.resolve(dist,'.'+new URL(req.url,'http://localhost').pathname);if(!f.startsWith(dist)||!fs.existsSync(f)||!fs.statSync(f).isFile())f=path.join(dist,'index.html');res.setHeader('content-type',types[path.extname(f)]||'application/octet-stream');res.end(fs.readFileSync(f));});
const origin='http://127.0.0.1:4238';
const company='11111111-1111-4111-8111-111111111111',company2='99999999-9999-4999-8999-999999999999',uid='22222222-2222-4222-8222-222222222222';
const user={id:uid,aud:'authenticated',role:'authenticated',email:'demo@stocksur.test',app_metadata:{provider:'email',providers:['email']},user_metadata:{},created_at:'2026-12-28T00:00:00Z'};
const exp=Math.floor(Date.now()/1000)+3600,enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const session={access_token:enc({alg:'HS256',typ:'JWT'})+'.'+enc({sub:uid,aud:'authenticated',role:'authenticated',exp,iat:exp-3600,email:user.email})+'.fake',refresh_token:'fake',expires_at:exp,expires_in:3600,token_type:'bearer',user};
const item={id:'30000000-0000-4000-8000-000000000001',company_id:company,sku:'10001',name:'Caño de cobre 3/8',supplier:'Proveedor Demo',brand:'Demo',model:null,unit:'m',category:'Cañería',attributes:null,is_active:true,demand_profile:'MEDIUM',demand_monthly_estimate:0,stock:1.5,base_cost:10000,main_price_original:20630.5,main_price_list_name:'Consumidor Final',main_price_override:19900,main_price_manual_enabled:true,main_price_freight_pct:10,main_price_tax_pct:21,main_price_pending:false};
const routes=['/','/items','/combos','/stock','/market-radar','/suppliers','/purchase-orders/new','/purchase-orders/30000000-0000-4000-8000-000000000001/edit','/purchase-orders','/price-lists','/imports','/quotes','/documents','/documents/follow-up','/services/documents','/service-jobs','/print/service-document/30000000-0000-4000-8000-000000000001','/cash','/cash-totals','/settlements','/billing','/print/billing/30000000-0000-4000-8000-000000000001','/customers','/customers/occasional','/customer-account','/technicians','/users','/settings','/items/catalog/import-legacy','/legacy-catalog-import','/public/document/qa-invalid-token','/public/service-document/qa-invalid-token','/ruta-que-no-existe'];
const variants={desktop:{width:1366,height:768},mobile:{width:390,height:844,isMobile:true,hasTouch:true}};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let stored=null, savedLines=[], savedRequests=[], writeResources=[], currentPrice=19900, priceFail=false, baseKnown=true, lostResponse=false, receipt=null;
const serviceDoc={id:'50000000-0000-4000-8000-000000000099',company_id:company,number:12,type:'QUOTE',status:'DRAFT',issue_date:'2026-12-30',currency:'ARS',pricing_mode:'DETAILED',include_tax:true,tax_rate:21,subtotal:1000,tax_total:210,total:1210,created_at:'2026-12-30T10:00:00Z',reference:'QA',customer_id:null,customers:{name:'Cliente QA'}};
const legacyQuote={id:'60000000-0000-4000-8000-000000000001',company_id:company,quote_number:42,status:'SENT',total:121,customer_name:'Cliente QA',created_at:'2026-12-30T10:00:00Z'};
const listId='40000000-0000-4000-8000-000000000001',list2='40000000-0000-4000-8000-000000000002', docId='50000000-0000-4000-8000-000000000001';
async function mockContext(browser,variant){
 stored=null;savedLines=[];savedRequests=[];writeResources=[];currentPrice=19900;priceFail=false;baseKnown=true;lostResponse=false;receipt=null;
 const context=await browser.newContext({viewport:{width:variant.width,height:variant.height},isMobile:variant.isMobile??false,hasTouch:variant.hasTouch??false});
 await context.addInitScript(s=>{if(window.top!==window)return;window.print=()=>{window.__qaPrintCalled=true;};if(!sessionStorage.getItem('ux-qa-seeded')){localStorage.setItem('sb-stock-sur-tests-auth-token',JSON.stringify(s));sessionStorage.setItem('ux-qa-seeded','yes')}},session);
 await context.route('**/*',async route=>{
  const r=route.request(),u=new URL(r.url());if(u.hostname==='127.0.0.1')return route.continue();
  if(u.hostname!=='stock-sur-tests.invalid')return route.abort();
  const h={'content-type':'application/json','access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'authorization,apikey,content-type,x-client-info,accept,range,prefer','content-range':'0-0/0'};
  if(r.method()==='OPTIONS')return route.fulfill({status:204,headers:h,body:''});
  const resource=u.pathname.split('/').at(-1),select=u.searchParams.get('select');let payload=[];
  if(r.method()!=='GET' && u.pathname.includes('/rest/v1/')) writeResources.push(resource);
  switch(resource){
   case 'user_roles':payload=[{role:'admin'},{role:'superadmin'}];break;
   case 'company_users':payload=select==='id'?{id:'member-1'}:[{id:'member-1',company_id:company},{id:'member-2',company_id:company2}];break;
   case 'company_user_roles':payload=[{role_id:'role-admin'}];break;
   case 'roles':payload=[{id:'role-admin',code:'admin'}];break;
   case 'service_documents':payload=[serviceDoc];break;
   case 'service_document_lines':payload=[{id:'service-line',document_id:serviceDoc.id,description:'Trabajo QA',quantity:2,unit:'u',unit_price:500,line_total:1000,sort_order:1,line_type:'ITEM'}];break;
   case 'service_document_attachments':case 'service_document_events':payload=[];break;
   case 'quotes':payload=[legacyQuote];break;
   case 'quote_lines':payload=[{id:'legacy-line',quote_id:legacyQuote.id,company_id:company,description:'Producto histórico QA',quantity:1,unit_price:121,subtotal:121}];break;
   case 'reserve_purchase_order_template_sheets':payload={firstNumber:31,secondNumber:32,sheetCount:1,lastNumber:31};break;
   case 'companies':payload=[{id:company,name:'Empresa Demo',slug:'empresa-demo',status:'ACTIVE'},{id:company2,name:'Empresa Segunda',slug:'segunda',status:'ACTIVE'}];break;
   case 'company_settings':payload={company_id:company,id:1,app_name:'Stock Sur',legal_name:'Empresa Demo',tax_id:'20-12345678-9',logo_url:null,quick_price_floating_enabled:true,primary_color:'#173b55',secondary_color:'#167a80',accent_color:'#eef6f6',price_rounding_enabled:true,price_rounding_increment:500};break;
   case 'items':payload=[item];break;
   case 'list_items_page':payload={items:[item],total:1,page:1,stats:{total:1,active:1,inStock:1,noStock:0},categories:['Cañería'],suppliers:['Proveedor Demo']};break;
   case 'suppliers':payload=[{id:'supplier-demo',company_id:company,name:'Proveedor Demo',is_active:true}];break;
   case 'price_lists':payload=[{id:listId,name:'Principal',flete_pct:10,utilidad_pct:55,impuesto_pct:21,round_mode:'none',round_to:null},{id:list2,name:'Segunda lista',flete_pct:10,utilidad_pct:55,impuesto_pct:21,round_mode:'none',round_to:null}];break;
   case 'item_pricing_base':if(u.searchParams.get('order')!=='item_id.asc')return route.fulfill({status:400,headers:h,body:JSON.stringify({code:'42703',message:'bad base catalog order'})});payload=[{item_id:item.id,base_cost:baseKnown?10000:0,cost_known:baseKnown}];break;
   case 'price_list_items':if(u.searchParams.get('order')!=='item_id.asc')return route.fulfill({status:400,headers:h,body:JSON.stringify({code:'42703',message:'column price_list_items.id does not exist'})});if(priceFail)return route.fulfill({status:503,headers:h,body:JSON.stringify({message:'Lista temporalmente no disponible'})});payload=[{item_id:item.id,is_active:true,base_cost:10000,calculated_price:20630.5,flete_pct:10,utilidad_pct:55,impuesto_pct:21,final_price_override:u.searchParams.get('price_list_id')==='eq.'+list2?23000:currentPrice,manual_price_enabled:true,needs_recalculation:false}];break;
   case 'list_document_salespeople':case 'documents_page_cash_usage':payload=[];break;
   case 'list_documents_page':payload={rows:stored?[stored]:[],total:stored?1:0,page:1};break;
   case 'save_document_attempt_v1':case 'save_document_draft_atomic':{
    const args=r.postDataJSON().p_payload??r.postDataJSON();savedRequests.push(args);stored={...args.p_header,id:docId,status:'BORRADOR',issue_date:'2026-12-28',document_number:null,created_at:'2026-12-28T12:00:00Z',source_document_id:null,source_document_type:null,source_document_number_snapshot:null,external_invoice_number:null,external_invoice_status:null,external_invoice_date:null};
    savedLines=args.p_lines.map((line,i)=>({...line,id:'line-'+i,document_id:docId}));payload=docId;
    receipt=r.postDataJSON().p_request_id;
    if(lostResponse){lostResponse=false;return route.fulfill({status:503,headers:h,body:JSON.stringify({message:'QA: respuesta perdida tras guardar'})});} break;
   }
   case 'recover_document_save_attempt_v1':
    assert.equal(r.postDataJSON().p_request_id,receipt);
    assert.equal(r.postDataJSON().p_close_if_absent,true);
    payload={status:'SAVED',documentId:docId};break;
   case 'documents':payload=r.headers().accept?.includes('vnd.pgrst.object')?stored:stored?[stored]:[];break;
   case 'document_lines':payload=savedLines;break;
   case 'document_events':payload=[];break;
   case 'transition_document_status':if(stored)stored.status=r.postDataJSON().p_target_status;payload=null;break;
   case 'list_stock_movements_page':payload={items:[],movements:[],total:0,page:1};break;
   case 'list_pricing_items_page':payload={items:[],total:0,page:1};break;
   case 'get_stock_overview':payload=[{item_id:item.id,item_name:item.name,item_sku:item.sku,item_unit:item.unit,item_supplier:item.supplier,item_brand:item.brand,item_model:null,item_attributes:null,item_category:item.category,total:1.5,avg_daily_out_30d:0,avg_daily_out_90d:0,avg_daily_out_365d:0,demand_daily:0,days_of_cover:null,months_of_cover_low_rotation:null,health:'GRAY',low_rotation:false,demand_profile:'MEDIUM',demand_monthly_estimate:0}];break;
   case 'get_remito_workflow_capability':payload={version:1,can_create:true,can_edit:true,can_issue:true,can_annul:true,can_refund:true};break;
   case 'get_internal_material_capability':payload={can_read:true,can_create:false,can_edit:false,can_issue:false,can_link:false};break;
   case 'get_dashboard_operational_overview':payload={actions:[],metrics:{},capabilities:{cash:true,stock:true,customers:true}};break;
   case 'get_dashboard_business_insights':payload={};break;
   case 'get_dashboard_timeseries':payload={metricVersion:2,buckets:[],paymentMethods:[]};break;
   case 'get_dashboard_period_product_insights':payload={metricVersion:2,products:[],totals:{},topItems:[]};break;
   case 'list_users_with_access':payload=[];break;
   case 'get_public_document_payload':case 'get_public_service_document_payload':payload={status:'not_found'};break;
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
 await new Promise(r=>server.listen(4238,'127.0.0.1',r));
 const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
 const results=[];
 try{
  for(const [viewport,variant] of Object.entries(variants)){
   const ctx=await mockContext(browser,variant);await ctx.addInitScript(()=>{if(window.top!==window)return;window.open=()=>{window.__popup=true;return null;};window.print=()=>{window.__nativeCalls=(window.__nativeCalls||0)+1;};});
   const page=await ctx.newPage();const errors=[];page.on('pageerror',error=>errors.push(error.message));
   const {getDocument}=await import("pdfjs-dist/legacy/build/pdf.mjs");
   async function assertPaper(label,landscape,expectedText){
    const print=page.getByRole("dialog",{name:"Imprimir documento"});
    await print.waitFor({timeout:15000});
    const now=print.getByRole("button",{name:"Imprimir ahora"});
    await page.waitForFunction(()=>Array.from(document.querySelectorAll("button")).some(button=>button.textContent.includes("Imprimir ahora")&&!button.disabled),{},{timeout:12000});
    const prior=await page.evaluate(()=>window.__nativeCalls||0);
    await now.click();assert((await page.evaluate(()=>window.__nativeCalls||0))>prior);
    assert.equal(ctx.pages().length,1);assert(!await page.evaluate(()=>window.__popup));
    const data=await page.pdf({printBackground:true,preferCSSPageSize:true});
    const pdf=await getDocument({data:new Uint8Array(data),useSystemFonts:true}).promise;
    assert.equal(pdf.numPages,1,label+" must use a single A4 page");
    const first=await pdf.getPage(1),dims=first.view,text=(await first.getTextContent()).items.map(item=>item.str||"").join(" ");
    const expected=landscape?[842,595]:[595,842];
    assert(Math.abs(dims[2]-dims[0]-expected[0])<2&&Math.abs(dims[3]-dims[1]-expected[1])<2,label+" wrong A4 dimensions");
    for(const value of expectedText)assert(text.includes(value),label+" missing "+value+" / "+text);
    assert(!text.includes("Imprimir ahora")&&!text.includes("Configuración"),label+" app chrome leaked");
    await pdf.destroy();await print.getByRole("button",{name:"Cerrar",exact:true}).click();
    await print.waitFor({state:"hidden"});
    results.push({viewport,label,dimensions:dims,pages:1,native:true});
   }
   await page.goto(origin+"/services/documents",{waitUntil:"domcontentloaded"});
   await page.getByRole("button",{name:"Imprimir",exact:true}).first().click({timeout:15000});
   await assertPaper("Servicio",false,["Trabajo QA","SERV-000012"]);
   await page.goto(origin+"/quotes",{waitUntil:"domcontentloaded"});
   await page.getByRole("button",{name:"Preparar PDF #42"}).first().click({timeout:15000});
   await assertPaper("Histórico",false,["Producto histórico QA","Presupuesto #42"]);
   await page.goto(origin+"/purchase-orders",{waitUntil:"domcontentloaded"});
   await page.getByText("Plantillas de orden A4",{exact:true}).click({timeout:15000});
   await page.getByRole("button",{name:"Imprimir plantillas"}).click({timeout:15000});
   await assertPaper("Orden A4",true,["ORDEN DE COMPRA","00000031","20-12345678-9"]);
   assert.deepEqual(errors,[]);await ctx.close();
  }
  console.log(JSON.stringify(results,null,2));
 }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);server.close();process.exitCode=1;});
