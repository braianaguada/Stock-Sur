const {chromium}=require('playwright');
const fs=require('fs');
const http=require('http'); const path=require('path');
const dist=path.resolve('dist');
const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.json':'application/json','.ico':'image/x-icon'};
const server=http.createServer((req,res)=>{let f=path.resolve(dist,'.'+new URL(req.url,'http://localhost').pathname);if(!f.startsWith(dist)||!fs.existsSync(f)||!fs.statSync(f).isFile())f=path.join(dist,'index.html');res.setHeader('content-type',types[path.extname(f)]||'application/octet-stream');res.end(fs.readFileSync(f));});
const origin='http://127.0.0.1:4235';
const company='11111111-1111-4111-8111-111111111111',company2='99999999-9999-4999-8999-999999999999',uid='22222222-2222-4222-8222-222222222222';
const user={id:uid,aud:'authenticated',role:'authenticated',email:'demo@stocksur.test',app_metadata:{provider:'email',providers:['email']},user_metadata:{},created_at:'2026-12-28T00:00:00Z'};
const exp=Math.floor(Date.now()/1000)+3600,enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const session={access_token:enc({alg:'HS256',typ:'JWT'})+'.'+enc({sub:uid,aud:'authenticated',role:'authenticated',exp,iat:exp-3600,email:user.email})+'.fake',refresh_token:'fake',expires_at:exp,expires_in:3600,token_type:'bearer',user};
const item={id:'30000000-0000-4000-8000-000000000001',company_id:company,sku:'10001',name:'Caño de cobre 3/8',supplier:'Proveedor Demo',brand:'Demo',model:null,unit:'m',category:'Cañería',attributes:null,is_active:true,demand_profile:'MEDIUM',demand_monthly_estimate:0,stock:1.5,base_cost:10000,main_price_original:20630.5,main_price_list_name:'Consumidor Final',main_price_override:19900,main_price_manual_enabled:true,main_price_freight_pct:10,main_price_tax_pct:21,main_price_pending:false};
const routes=['/','/items','/combos','/stock','/market-radar','/suppliers','/purchase-orders/new','/purchase-orders/30000000-0000-4000-8000-000000000001/edit','/purchase-orders','/price-lists','/imports','/quotes','/documents','/documents/follow-up','/services/documents','/service-jobs','/print/service-document/30000000-0000-4000-8000-000000000001','/cash','/cash-totals','/settlements','/billing','/print/billing/30000000-0000-4000-8000-000000000001','/customers','/customers/occasional','/customer-account','/technicians','/users','/settings','/items/catalog/import-legacy','/legacy-catalog-import','/public/document/qa-invalid-token','/public/service-document/qa-invalid-token','/ruta-que-no-existe'];
const variants={desktop:{width:1366,height:768},mobile:{width:390,height:844,isMobile:true,hasTouch:true}};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let stored=null, savedLines=[], savedRequests=[], writeResources=[], currentPrice=19900, priceFail=false, baseKnown=true, lostResponse=false, receipt=null;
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
   case 'companies':payload=[{id:company,name:'Empresa Demo',slug:'empresa-demo',status:'ACTIVE'},{id:company2,name:'Empresa Segunda',slug:'segunda',status:'ACTIVE'}];break;
   case 'company_settings':payload={company_id:company,id:1,app_name:'Stock Sur',legal_name:'Empresa Demo',logo_url:null,quick_price_floating_enabled:true,primary_color:'#173b55',secondary_color:'#167a80',accent_color:'#eef6f6',price_rounding_enabled:true,price_rounding_increment:500};break;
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
 await new Promise(r=>server.listen(4235,'127.0.0.1',r));
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:['--no-sandbox']});
 const results=[];
 try {
 for(const [viewport,variant] of Object.entries(variants)){
  const ctx=await mockContext(browser,variant);const page=await ctx.newPage();let errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/documents',{waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'Nuevo presupuesto'}).waitFor({timeout:15000});
  assert.equal(await page.getByRole('button',{name:'Presupuesto rápido'}).count(),0);
  await page.getByRole('button',{name:'Nuevo presupuesto'}).click();
  const editor=page.getByRole('dialog');
  await editor.getByRole('combobox',{name:'Lista de precios'}).waitFor({timeout:10000});
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('[role=combobox]')).some(el=>el.textContent.includes('Principal')));
  const search=page.getByPlaceholder(/Buscar por SKU, nombre, alias/);
  await search.fill('Caño de cobre');
  await page.getByRole('button',{name:'Agregar',exact:true}).click({timeout:12000});
  await search.fill('Termostato externo QA');
  await page.getByRole('button',{name:'Agregar línea manual'}).click();
  const manual=page.getByRole('textbox',{name:'Descripción línea manual 2'});
  await manual.waitFor();
  assert.equal(await manual.inputValue(),'Termostato externo QA');
  await page.getByRole('spinbutton',{name:'Cantidad línea manual 2'}).fill('2');
  await page.getByRole('spinbutton',{name:'Precio unitario línea manual 2'}).fill('121');
  await page.getByRole('button',{name:'Simple',exact:true}).click();
  assert.equal(await page.getByRole('button',{name:'Simple',exact:true}).getAttribute('aria-pressed'),'true');
  if(process.env.QA_SCREENSHOT_DIR){await editor.locator("[data-dialog-body], .overflow-y-auto").first().evaluate(el=>el.scrollTop=0).catch(()=>{});await page.screenshot({path:path.join(process.env.QA_SCREENSHOT_DIR,`composer-${viewport}.png`),fullPage:true});}
  await page.getByRole('tab',{name:'Vista previa'}).click();
  await page.getByTitle('Vista previa del borrador').waitFor();
  assert.equal(await page.getByTitle('Vista previa del borrador').getAttribute('sandbox'),'');
  assert.equal(savedRequests.length,0);
  await page.getByRole('button',{name:'Volver a editar'}).click();
  assert.equal(await page.getByRole('spinbutton',{name:'Precio unitario línea manual 2'}).inputValue(),'121');
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.getByRole('button',{name:'Guardar borrador'}).click();
  await page.waitForFunction(()=>new URL(location.href).searchParams.has('document_id'));
  assert.equal(savedRequests.length,1);
  assert.equal(savedRequests[0].p_header.total,20142);
  assert.equal(savedRequests[0].p_header.subtotal,16646.28);
  assert.equal(savedRequests[0].p_header.tax_total,3495.72);
  assert.equal(savedRequests[0].p_lines[0].unit_price,19900);
  assert.equal(savedRequests[0].p_lines[0].base_cost_snapshot,10000);
  assert.equal(savedRequests[0].p_lines[1].item_id,null);
  assert.equal(await page.evaluate(id=>localStorage.getItem('stock-sur:document-vat-display:11111111-1111-4111-8111-111111111111:'+id),docId),'compact');
  currentPrice=22100;
  await page.reload({waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'Editar borrador'}).waitFor({timeout:15000});
  await page.getByRole('button',{name:'Editar borrador'}).click();
  await page.getByText('Hay precios vigentes distintos a los de este borrador',{exact:true}).waitFor({timeout:10000});
  assert(await page.getByRole('button',{name:'Guardar borrador'}).isDisabled());
  if(viewport==='desktop'){
    await page.getByRole('button',{name:'Conservar precios cotizados'}).click();
  }else{
    await page.getByRole('combobox',{name:'Lista de precios'}).click();
    await page.getByRole('option',{name:'Segunda lista'}).click();
    await page.getByRole('button',{name:'Cambiar lista',exact:true}).click();
    await page.getByText('Hay precios vigentes distintos a los de este borrador',{exact:true}).waitFor({timeout:10000});
    await page.getByRole('button',{name:'Actualizar precios vigentes'}).click();
  }
  assert.equal(await page.getByRole('textbox',{name:'Descripción línea manual 2'}).inputValue(),'Termostato externo QA');
  await page.getByRole('button',{name:'Guardar borrador'}).click();
  await page.waitForFunction(()=>!document.querySelector('[aria-label="Descripción línea manual 2"]'));
  assert.equal(savedRequests.length,2);
  assert.equal(savedRequests[1].p_document_id,docId);
  assert.equal(savedRequests[1].p_lines.length,2);
  assert.equal(savedRequests[1].p_header.total,viewport==='desktop'?20142:23242);
  assert.equal(savedRequests[1].p_lines[0].pricing_mode,viewport==='desktop'?'MANUAL_PRICE':'LIST_PRICE');
  assert.equal(savedRequests[1].p_lines[1].unit_price,121);
  assert.deepEqual(errors,[]);
  assert(!writeResources.some(resource=>['issue_document','approve_budget_create_remito','stock_movements','register_cash_sale_from_remito'].includes(resource)));
  results.push({viewport,mixed:true,preview:true,vatPresentation:true,priceReview:viewport==='desktop'?'keep':'update after list change',total:stored.total,saveCount:savedRequests.length,errors});
  await ctx.close();
  // Regress the same real catalog query in Nuevo remito -> Entrega comercial.
  const remitoCtx=await mockContext(browser,variant);
  baseKnown=false; // Particular remains valid, but estimated margin cannot invent a free cost.
  const remitoPage=await remitoCtx.newPage();const remitoErrors=[];remitoPage.on('pageerror',e=>remitoErrors.push(e.message));
  await remitoPage.goto(origin+'/documents',{waitUntil:'domcontentloaded'});
  await remitoPage.getByRole('button',{name:'Nuevo remito',exact:true}).click({timeout:15000});
  await remitoPage.getByRole('button',{name:/Entrega comercial/}).click({timeout:15000});
  await remitoPage.waitForFunction(()=>Array.from(document.querySelectorAll('[role=combobox]')).some(el=>el.textContent.includes('Principal')));
  const remitoSearch=remitoPage.getByPlaceholder(/Buscar por SKU, nombre, alias/);
  await remitoSearch.fill('Caño de cobre');
  await remitoPage.getByRole('button',{name:'Agregar',exact:true}).click({timeout:15000});
  await remitoPage.getByRole('button',{name:'Guardar borrador'}).click();
  await remitoPage.waitForFunction(()=>new URL(location.href).searchParams.has('document_id'));
  assert.equal(savedRequests.length,1);
  assert.equal(savedRequests[0].p_header.doc_type,'REMITO');
  assert.equal(savedRequests[0].p_header.total,19900);
  assert.equal(savedRequests[0].p_lines[0].unit_price,19900);
  assert.equal(savedRequests[0].p_lines[0].item_id,item.id);
  assert.equal(savedRequests[0].p_lines[0].base_cost_snapshot,null);
  assert(!writeResources.some(resource=>['issue_document','stock_movements','register_cash_sale_from_remito'].includes(resource)));
  assert.deepEqual(remitoErrors,[]);
  results.push({viewport,remito:true,total:19900,costSnapshot:null,stockCashWrites:0,errors:remitoErrors});
  await remitoCtx.close();
  const recoveryCtx=await mockContext(browser,variant);
  const recoveryPage=await recoveryCtx.newPage();const recoveryErrors=[];recoveryPage.on('pageerror',e=>recoveryErrors.push(e.message));
  await recoveryPage.goto(origin+'/documents',{waitUntil:'domcontentloaded'});
  await recoveryPage.getByRole('button',{name:'Nuevo presupuesto'}).click({timeout:15000});
  await recoveryPage.waitForFunction(()=>Array.from(document.querySelectorAll('[role=combobox]')).some(el=>el.textContent.includes('Principal')));
  await recoveryPage.getByPlaceholder(/Buscar por SKU, nombre, alias/).fill('Caño de cobre');
  await recoveryPage.getByRole('button',{name:'Agregar',exact:true}).click({timeout:12000});
  lostResponse=true;
  await recoveryPage.getByRole('button',{name:'Guardar borrador'}).click();
  await recoveryPage.waitForFunction(()=>Object.keys(localStorage).some(k=>k.startsWith('stock-sur:document-save:v1:')));
  await recoveryPage.waitForTimeout(400);
  assert.equal(savedRequests.length,1);
  await recoveryPage.reload({waitUntil:'domcontentloaded'});
  await recoveryPage.getByText('Guardado pendiente de verificar',{exact:true}).waitFor({timeout:15000});
  await recoveryPage.getByRole('button',{name:'Verificar intento'}).click();
  await recoveryPage.waitForFunction(()=>new URL(location.href).searchParams.get('document_id')!==null);
  assert.equal(savedRequests.length,1);
  assert.equal(await recoveryPage.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('stock-sur:document-save:v1:')).length),0);
  assert.deepEqual(recoveryErrors,[]);
  results.push({viewport,recoveryAfterLostResponse:true,saveCount:savedRequests.length,errors:recoveryErrors});
  await recoveryCtx.close();
 }
 console.log(JSON.stringify(results,null,2));
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
