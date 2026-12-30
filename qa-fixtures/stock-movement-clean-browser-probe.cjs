// Synthetic browser QA only; build with VITE_SUPABASE_URL=https://stock-sur-tests.invalid and a fixture key.
// Set CHROMIUM_PATH and optionally PLAYWRIGHT_PACKAGE to an isolated playwright-core installation.
// All non-local network requests are intercepted; never use live credentials.
const {chromium}=require(process.env.PLAYWRIGHT_PACKAGE || 'playwright-core');
const fs=require('fs');
const http=require('http'); const path=require('path');
const dist=path.resolve('dist');
const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.json':'application/json','.ico':'image/x-icon'};
const server=http.createServer((req,res)=>{let f=path.resolve(dist,'.'+new URL(req.url,'http://localhost').pathname);if(!f.startsWith(dist)||!fs.existsSync(f)||!fs.statSync(f).isFile())f=path.join(dist,'index.html');res.setHeader('content-type',types[path.extname(f)]||'application/octet-stream');res.end(fs.readFileSync(f));});
const origin='http://127.0.0.1:4276';
const company='11111111-1111-4111-8111-111111111111',company2='99999999-9999-4999-8999-999999999999',uid='22222222-2222-4222-8222-222222222222';
const user={id:uid,aud:'authenticated',role:'authenticated',email:'demo@stocksur.test',app_metadata:{provider:'email',providers:['email']},user_metadata:{},created_at:'2026-12-28T00:00:00Z'};
const exp=Math.floor(Date.now()/1000)+3600,enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const session={access_token:enc({alg:'HS256',typ:'JWT'})+'.'+enc({sub:uid,aud:'authenticated',role:'authenticated',exp,iat:exp-3600,email:user.email})+'.fake',refresh_token:'fake',expires_at:exp,expires_in:3600,token_type:'bearer',user};
const original={id:'30000000-0000-4000-8000-000000000001',company_id:company,sku:'10001',name:'Manguera QA',supplier:'Proveedor Demo',brand:'Marca QA',model:'X200',unit:'m',category:'Cañería',attributes:'X200 | 2 mm',description:'Solo ficha privada',technical_notes:'Nota interna',structured_attributes:{Material:'PVC'},is_active:true,demand_profile:'MEDIUM',demand_monthly_estimate:0,stock:1.5,base_cost:10000,main_price_original:20630.5,main_price_list_name:'Consumidor Final',main_price_override:19900,main_price_manual_enabled:true,main_price_freight_pct:10,main_price_tax_pct:21,main_price_pending:false};
original.characteristics_v2=[{key:"diametro",label:"Diámetro",value:"3/8",unit:"pulg",commercial:true,order:10},{key:"privado",label:"Nota",value:"PRIVADOQA",unit:null,commercial:false,order:20}];const variants={desktop:{width:1440,height:900},mobile:{width:390,height:844,isMobile:true,hasTouch:true}};
let movementAttempts=[],savedMovements=[],failNext=false,mockStock=1.5;let stored=null, savedLines=[], savedRequests=[], writeResources=[], catalog=[], createRequests=[], updateRequests=[];
const listId='40000000-0000-4000-8000-000000000001', docId='50000000-0000-4000-8000-000000000001';
async function mockContext(browser,variant){
 movementAttempts=[];savedMovements=[];failNext=false;mockStock=1.5;stored=null;savedLines=[];savedRequests=[];writeResources=[];catalog=[structuredClone(original)];createRequests=[];updateRequests=[];
 const context=await browser.newContext({viewport:{width:variant.width,height:variant.height},isMobile:variant.isMobile??false,hasTouch:variant.hasTouch??false});
 await context.addInitScript(s=>{window.print=()=>{window.__qaPrintCalled=true;};if(!sessionStorage.getItem('ux-qa-seeded')){localStorage.setItem('sb-stock-sur-tests-auth-token',JSON.stringify(s));sessionStorage.setItem('ux-qa-seeded','yes')}},session);
 await context.route('**/*',async route=>{
  const r=route.request(),u=new URL(r.url());if(u.hostname==='127.0.0.1')return route.continue();
  if(u.hostname!=='stock-sur-tests.invalid')return route.abort();
  const h={'content-type':'application/json','access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'authorization,apikey,content-type,x-client-info,accept,range,prefer','content-range':'0-0/0'};
  if(r.method()==='OPTIONS')return route.fulfill({status:204,headers:h,body:''});
  const resource=u.pathname.split('/').at(-1),select=u.searchParams.get('select');let payload=[];
  if(r.method()!=='GET' && u.pathname.includes('/rest/v1/')) writeResources.push(resource);
  switch(resource){
   case 'stock_entry_capabilities':payload={legacy:true,v2:true,manual:true};break;
   case 'user_roles':payload=[{role:'admin'},{role:'superadmin'}];break;
   case 'company_users':payload=select==='id'?{id:'member-1'}:[{id:'member-1',company_id:company},{id:'member-2',company_id:company2}];break;
   case 'companies':payload=[{id:company,name:'Empresa Demo',slug:'empresa-demo',status:'ACTIVE'},{id:company2,name:'Empresa Segunda',slug:'segunda',status:'ACTIVE'}];break;
   case 'company_settings':payload={company_id:company,id:1,app_name:'Stock Sur',legal_name:'Empresa Demo',logo_url:null,quick_price_floating_enabled:true,primary_color:'#2353a6',secondary_color:'#c62828',accent_color:'#eef3fb'};break;
   case 'items': {
     if(r.method()==='PATCH'){const id=u.searchParams.get('id').slice(3);const target=catalog.find(x=>x.id===id);const update=r.postDataJSON();Object.assign(target,update);updateRequests.push(update);payload=target;}
     else payload=catalog;
     break;
   }
   case 'create_item_complete': {
     const args=r.postDataJSON();createRequests.push(args);
     const newItem={...original,...args.p_item,sku:args.p_item.sku||String(10001+catalog.length),id:'30000000-0000-4000-8000-00000000000'+(catalog.length+1),stock:args.p_initial_stock,base_cost:args.p_cost,main_price_original:0,main_price_override:null,main_price_manual_enabled:false};catalog.push(newItem);payload=newItem;break;
   }
   case 'list_items_page':payload={items:catalog,total:catalog.length,page:1,stats:{total:catalog.length,active:catalog.length,inStock:1,noStock:catalog.length-1},categories:['Cañería'],suppliers:['Proveedor Demo']};break;
   case 'suppliers':payload=[{id:'supplier-demo',company_id:company,name:'Proveedor Demo',is_active:true}];break;
   case 'price_lists':payload=[{id:listId,name:'Principal',flete_pct:10,utilidad_pct:55,impuesto_pct:21,round_mode:'none',round_to:null}];break;
   case 'item_pricing_base':payload=u.searchParams.get('item_id')==='eq.'+original.id?{base_cost:10000,updated_at:'2026-12-28T12:00:00Z'}:null;break;
   case 'price_list_items':payload=catalog.filter(item=>!item.name.startsWith('Válvula nueva')).filter(item=>!u.searchParams.get('item_id')||u.searchParams.get('item_id')==='eq.'+item.id).map(item=>({item_id:item.id,price_list_id:listId,price_lists:{name:'Principal',flete_pct:10,utilidad_pct:55,impuesto_pct:21},needs_recalculation:false,manual_price_note:null,is_active:true,base_cost:10000,calculated_price:19900,flete_pct:10,utilidad_pct:55,impuesto_pct:21,final_price_override:null,manual_price_enabled:false}));break;
   case 'get_remito_workflow_capability':payload={version:1,can_create:true,can_edit:true,can_issue:true,can_annul:true,can_refund:true};break;
   case 'list_document_salespeople':case 'documents_page_cash_usage':payload=[];break;
   case 'list_documents_page':payload={rows:stored?[stored]:[],total:stored?1:0,page:1};break;
   case 'save_document_draft_atomic':{
    const args=r.postDataJSON();savedRequests.push(args);stored={...args.p_header,id:docId,status:'BORRADOR',issue_date:'2026-12-28',document_number:1,created_at:'2026-12-28T12:00:00Z',source_document_id:null,source_document_type:null,source_document_number_snapshot:null,external_invoice_number:null,external_invoice_status:null,external_invoice_date:null};
    savedLines=args.p_lines.map((line,i)=>({...line,id:'line-'+i,document_id:docId}));payload=docId;break;
   }
   case 'documents':payload=r.headers().accept?.includes('vnd.pgrst.object')?stored:stored?[stored]:[];break;
   case 'document_lines':payload=savedLines;break;
   case 'document_events':payload=[];break;
   case 'transition_document_status':if(stored)stored.status=r.postDataJSON().p_target_status;payload=null;break;
   case 'list_stock_cost_lots':payload=[];break;
   case 'list_item_purchase_lot_sources':payload=[];break;
   case 'list_item_purchase_price_history':payload={rows:[],total:0,truncated:false,first_capture:null};break;
   case 'list_stock_movements_page':payload={items:[{id:'movement-qa',item_id:original.id,type:'IN',quantity:1.5,reference:'QA movimiento',created_by:uid,created_by_name:'QA operador',created_at:'2026-12-28T12:00:00Z',items:{name:original.name,sku:original.sku,unit:original.unit,attributes:original.attributes,characteristics_v2:original.characteristics_v2}}],total:1,page:1};break;
   case 'list_pricing_items_page':payload={items:[],total:0,page:1};break;
   case 'get_stock_overview':payload=[{item_id:original.id,item_name:original.name,item_sku:original.sku,item_unit:original.unit,item_supplier:original.supplier,item_brand:original.brand,item_model:null,item_attributes:original.attributes,item_characteristics_v2:original.characteristics_v2,item_category:original.category,total:mockStock,avg_daily_out_30d:0,avg_daily_out_90d:0,avg_daily_out_365d:0,demand_daily:0,days_of_cover:null,months_of_cover_low_rotation:null,health:'GRAY',low_rotation:false,demand_profile:'MEDIUM',demand_monthly_estimate:0}];break;
   case 'get_dashboard_operational_overview':payload={actions:[],metrics:{},capabilities:{cash:true,stock:true,customers:true}};break;
   case 'get_dashboard_business_insights':payload={};break;
   case 'get_dashboard_timeseries':payload={metricVersion:2,buckets:[],paymentMethods:[]};break;
   case 'get_dashboard_period_product_insights':payload={metricVersion:2,products:[],totals:{},topItems:[]};break;
   case 'list_users_with_access':payload=[];break;
   case 'get_public_document_payload':case 'get_public_service_document_payload':payload={status:'not_found'};break;
   case 'search_items_v2': if(r.postDataJSON().p_query==='fallo')return route.fulfill({status:503,headers:h,body:JSON.stringify({message:'QA error'})});payload=[original];break; case 'search_items':throw new Error('Legacy search invoked');   case 'register_manual_stock_movement_atomic': {
     if(r.method()==='POST'){
       const b=r.postDataJSON();const entry={id:b.p_operation_id,company_id:b.p_company_id,item_id:b.p_item_id,type:b.p_type,quantity:b.p_quantity,reference:b.p_reference,unit_cost_ars:b.p_unit_cost_ars,purchase_supplier:b.p_purchase_supplier,created_by:uid};movementAttempts.push(entry);
       if(failNext){failNext=false;return route.fulfill({status:400,headers:h,body:JSON.stringify({code:'22023',message:'QA rechazo confirmado'})});}
       savedMovements.push(entry);mockStock+=Number(entry.quantity);payload=[];
     } break; } case 'stock_movements': { payload=savedMovements.filter(x=>u.searchParams.get("id")==="eq."+x.id&&u.searchParams.get("company_id")==="eq."+x.company_id);
     break;
   }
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
 await new Promise(r=>server.listen(4276,'127.0.0.1',r));
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:['--no-sandbox','--disable-gpu','--disable-background-networking']});
 const results=[];
 try{
 for(const [viewport,variant] of Object.entries(variants)){
  const context=await mockContext(browser,variant),page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',d=>d.accept());
  page.setDefaultTimeout(12000);
  const modal=()=>page.getByRole('dialog',{name:'Nuevo movimiento',exact:true});
  const confirm=()=>page.getByRole('alertdialog',{name:'¿Descartar los cambios?',exact:true});
  const open=async()=>{await page.getByRole('button',{name:'Nuevo movimiento',exact:true}).filter({visible:true}).first().click();await modal().waitFor();await page.getByLabel('Buscar ítem').fill('3/8');await modal().getByRole('button',{name:/Manguera QA.*Diámetro: 3\/8 pulg/}).click();await modal().getByText('Producto seleccionado',{exact:true}).waitFor();};
  const quantity=()=>modal().getByLabel('Cantidad',{exact:true});
  const reference=()=>modal().getByLabel('Referencia',{exact:true});
  const clean=async()=>{await page.waitForFunction(()=>document.querySelector('#movement-quantity')?.value==='');assert.equal(await reference().inputValue(),'');assert(await modal().getByText('Producto seleccionado',{exact:true}).isVisible());};
  const closeNoConfirm=async(label)=>{await modal().getByRole('button',{name:label,exact:true}).click();await modal().waitFor({state:'hidden'});assert.equal(await confirm().count(),0);};
  const ask=async(label)=>{await modal().getByRole('button',{name:label,exact:true}).click();await confirm().waitFor();await confirm().getByRole('button',{name:'Seguir editando',exact:true}).click();await confirm().waitFor({state:'hidden'});};
  await page.goto(origin+'/stock',{waitUntil:'domcontentloaded'});
  // First entry: two form submissions in the same tick must produce one write only.
  await open();await quantity().fill('2');await reference().fill('QA primera');
  await modal().locator('form').evaluate(form=>{form.requestSubmit();form.requestSubmit();});
  await clean();assert.equal(movementAttempts.length,1);assert.equal(savedMovements.length,1);
  await closeNoConfirm('Cerrar ventana');
  // Second successful entry: F5 retains the clean same-item baseline.
  await open();await quantity().fill('3');await reference().fill('QA segunda');
  await modal().getByRole('button',{name:'Registrar',exact:true}).click();await clean();
  assert.equal(savedMovements.length,2);
  await page.reload({waitUntil:'domcontentloaded'});await modal().waitFor();await clean();
  await closeNoConfirm('Cancelar');
  // Uncommitted draft asks before and after recovery.
  await open();await quantity().fill('4');await reference().fill('QA tercero');
  await ask('Cancelar');assert.equal(await quantity().inputValue(),'4');
  await page.reload({waitUntil:'domcontentloaded'});await modal().waitFor();
  assert.equal(await quantity().inputValue(),'4');assert.equal(await reference().inputValue(),'QA tercero');
  await ask('Cerrar ventana');assert.equal(await quantity().inputValue(),'4');
  // Definite server rejection preserves same draft and dirty guard; retry is explicit.
  failNext=true;await modal().getByRole('button',{name:'Registrar',exact:true}).click();
  await page.getByText('QA rechazo confirmado',{exact:true}).waitFor();
  assert.equal(movementAttempts.length,3);assert.equal(savedMovements.length,2);
  assert.equal(await quantity().inputValue(),'4');assert.equal(await reference().inputValue(),'QA tercero');
  await ask('Cancelar');
  await page.reload({waitUntil:'domcontentloaded'});await modal().waitFor();assert.equal(await quantity().inputValue(),'4');
  await modal().getByRole('button',{name:'Registrar',exact:true}).click();await clean();
  assert.equal(movementAttempts.length,4);assert.equal(savedMovements.length,3);
  await closeNoConfirm('Cerrar ventana');
  assert.deepEqual(errors,[]);
  results.push({viewport,attempts:movementAttempts.length,saved:savedMovements.length,duplicateSubmitBlocked:true,successClose:true,cleanAfterF5:true,dirtyAfterF5:true,errorRetry:true,errors});
  await context.close();
 }
 console.log(JSON.stringify(results));
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});