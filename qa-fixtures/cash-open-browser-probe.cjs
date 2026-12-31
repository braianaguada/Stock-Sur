// Synthetic browser QA only; build with VITE_SUPABASE_URL=https://stock-sur-tests.invalid and a fixture key.
// Set CHROMIUM_PATH and optionally PLAYWRIGHT_PACKAGE to an isolated playwright-core installation.
// All non-local network requests are intercepted; never use live credentials.
const {chromium}=require(process.env.PLAYWRIGHT_PACKAGE || 'playwright-core');
const fs=require('fs');
const http=require('http'); const path=require('path');
const dist=path.resolve('dist');
const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.json':'application/json','.ico':'image/x-icon'};
const server=http.createServer((req,res)=>{let f=path.resolve(dist,'.'+new URL(req.url,'http://localhost').pathname);if(!f.startsWith(dist)||!fs.existsSync(f)||!fs.statSync(f).isFile())f=path.join(dist,'index.html');res.setHeader('content-type',types[path.extname(f)]||'application/octet-stream');res.end(fs.readFileSync(f));});
const origin='http://127.0.0.1:4271';
const company='11111111-1111-4111-8111-111111111111',company2='99999999-9999-4999-8999-999999999999',uid='22222222-2222-4222-8222-222222222222';
const user={id:uid,aud:'authenticated',role:'authenticated',email:'demo@stocksur.test',app_metadata:{provider:'email',providers:['email']},user_metadata:{},created_at:'2026-12-28T00:00:00Z'};
const exp=Math.floor(Date.now()/1000)+3600,enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const session={access_token:enc({alg:'HS256',typ:'JWT'})+'.'+enc({sub:uid,aud:'authenticated',role:'authenticated',exp,iat:exp-3600,email:user.email})+'.fake',refresh_token:'fake',expires_at:exp,expires_in:3600,token_type:'bearer',user};
const original={id:'30000000-0000-4000-8000-000000000001',company_id:company,sku:'10001',name:'Manguera QA',supplier:'Proveedor Demo',brand:'Marca QA',model:'X200',unit:'m',category:'Cañería',attributes:'X200 | 2 mm',description:'Solo ficha privada',technical_notes:'Nota interna',structured_attributes:{Material:'PVC'},is_active:true,demand_profile:'MEDIUM',demand_monthly_estimate:0,stock:1.5,base_cost:10000,main_price_original:20630.5,main_price_list_name:'Consumidor Final',main_price_override:19900,main_price_manual_enabled:true,main_price_freight_pct:10,main_price_tax_pct:21,main_price_pending:false};
const variants={desktop:{width:1440,height:900},mobile:{width:390,height:844,isMobile:true,hasTouch:true}};
let closure=null, openAttempts=[], unexpected=[], lost=false;let stored=null, savedLines=[], savedRequests=[], writeResources=[], catalog=[], createRequests=[], updateRequests=[];
const listId='40000000-0000-4000-8000-000000000001', docId='50000000-0000-4000-8000-000000000001';
async function mockContext(browser,variant){
 closure=null;openAttempts=[];unexpected=[];lost=!!variant.lost;stored=null;savedLines=[];savedRequests=[];writeResources=[];catalog=[structuredClone(original)];createRequests=[];updateRequests=[];
 const context=await browser.newContext({viewport:{width:variant.width,height:variant.height},isMobile:variant.isMobile??false,hasTouch:variant.hasTouch??false});
 await context.addInitScript(s=>{window.print=()=>{window.__qaPrintCalled=true;};if(!sessionStorage.getItem('ux-qa-seeded')){localStorage.setItem('sb-stock-sur-tests-auth-token',JSON.stringify(s));sessionStorage.setItem('ux-qa-seeded','yes')}},session);
 await context.route('**/*',async route=>{
  const r=route.request(),u=new URL(r.url());if(u.hostname==='127.0.0.1')return route.continue();
  if(u.hostname!=='stock-sur-tests.invalid')return route.abort();
  const h={'content-type':'application/json','access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-expose-headers':'content-range','access-control-allow-headers':'authorization,apikey,content-type,x-client-info,accept,range,prefer','content-range':'0-0/0'};
  if(r.method()==='OPTIONS')return route.fulfill({status:204,headers:h,body:''});
  const resource=u.pathname.split('/').at(-1),select=u.searchParams.get('select');let payload=[]; if(r.method()!=='GET'&&u.pathname.includes('/rest/v1')&&resource!=='open_cash_closure'&&(!u.pathname.includes('/rpc/')||resource==='get_or_create_cash_closure'||!/^(get_|list_|search_|lookup_|operational_workspace_alerts)/.test(resource))){unexpected.push(resource);return route.fulfill({status:403,headers:h,body:JSON.stringify({message:'QA no write allowed'})});}
  if(r.method()!=='GET' && u.pathname.includes('/rest/v1/')) writeResources.push(resource);
  switch(resource){
   case 'stock_entry_capabilities':payload={legacy:true,v2:true,manual:true};break;
   case 'user_roles':payload=variant.permissions?[{role:'user'}]:[{role:'superadmin'}];break;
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
   case 'item_pricing_base':payload=u.searchParams.has('item_id')?(u.searchParams.get('item_id')==='eq.'+original.id?{base_cost:10000,cost_known:true,updated_at:'2026-12-28T12:00:00Z'}:null):catalog.map(x=>({item_id:x.id,base_cost:10000,cost_known:true}));break;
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
   case 'list_stock_movements_page':payload={items:[],movements:[],total:0,page:1};break;
   case 'list_pricing_items_page':payload={items:[],total:0,page:1};break;
   case 'get_stock_overview':payload=[{item_id:original.id,item_name:original.name,item_sku:original.sku,item_unit:original.unit,item_supplier:original.supplier,item_brand:original.brand,item_model:null,item_attributes:null,item_category:original.category,total:1.5,avg_daily_out_30d:0,avg_daily_out_90d:0,avg_daily_out_365d:0,demand_daily:0,days_of_cover:null,months_of_cover_low_rotation:null,health:'GRAY',low_rotation:false,demand_profile:'MEDIUM',demand_monthly_estimate:0}];break;
   case 'get_dashboard_operational_overview':payload={actions:[],metrics:{},capabilities:{cash:true,stock:true,customers:true}};break;
   case 'get_dashboard_business_insights':payload={};break;
   case 'get_dashboard_timeseries':payload={metricVersion:2,buckets:[],paymentMethods:[]};break;
   case 'get_dashboard_period_product_insights':payload={metricVersion:2,products:[],totals:{},topItems:[]};break;
   case 'list_users_with_access':payload=[];break;
   case 'get_public_document_payload':case 'get_public_service_document_payload':payload={status:'not_found'};break;
   case 'company_user_roles':payload=[];break;
   case 'company_user_permissions':payload=(variant.permissions??[]).map(code=>({permission_id:code,effect:'ALLOW'}));break;
   case 'permissions':payload=(variant.permissions??[]).map(code=>({id:code,code}));break;
   case 'cash_closures':{
     const day=u.searchParams.get('business_date');
     payload=closure&&(!day||day===('eq.'+closure.business_date))?[closure]:[];
     h['content-range']=payload.length?'0-0/1':'0-0/0'; break;
   }
   case 'cash_sales':case 'cash_expenses':case 'cash_adjustments':case 'customers':case 'technicians':payload=[];h['content-range']='0-0/0';break;
   case 'open_cash_closure':{
      const args=r.postDataJSON();openAttempts.push(args);
      closure=closure??{id:'70000000-0000-4000-8000-000000000001',company_id:company,business_date:args.p_business_date,status:'ABIERTO',
       expected_cash_remito_total:0,expected_cash_facturable_total:0,expected_services_remito_total:0,expected_cash_sales_total:0,expected_point_sales_total:0,expected_transfer_sales_total:0,expected_account_sales_total:0,expected_cash_expenses_total:0,expected_account_expenses_total:0,expected_sales_total:0,expected_cash_to_render:0,expected_non_cash_total:0,counted_cash_total:null,counted_point_total:null,counted_transfer_total:null,cash_difference:null,point_difference:null,transfer_difference:null,notes:null,closed_at:null};
      if(lost){lost=false;return route.fulfill({status:503,headers:h,body:JSON.stringify({message:'Respuesta perdida después de aplicar apertura sintética'})});}
      payload=closure;break;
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
const date='2026-12-28';
(async()=>{
 await new Promise(r=>server.listen(4271,'127.0.0.1',r));
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:['--no-sandbox','--disable-gpu','--disable-background-networking']});
 const results=[];
 try{
 for(const [viewport,variant] of Object.entries({...variants,lost:{...variants.mobile,lost:true},reader:{...variants.mobile,permissions:['cash.view']},closer:{...variants.desktop,permissions:['cash.view','cash.close']}})){
  const context=await mockContext(browser,variant),page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/cash?date='+date,{waitUntil:'domcontentloaded'});
  await page.getByText('Sin cierre registrado',{exact:true}).waitFor({timeout:10000}).catch(async e=>{console.error('STATE',viewport,await page.locator('body').innerText(),unexpected,errors);throw e;});
  await page.reload({waitUntil:'domcontentloaded'});
  await page.getByText('Sin cierre registrado',{exact:true}).waitFor({timeout:10000}).catch(async e=>{console.error('STATE',viewport,await page.locator('body').innerText(),unexpected,errors);throw e;});
  assert.equal(openAttempts.length,0);assert.equal(unexpected.length,0);
  if(variant.permissions){
     assert.equal(await page.getByRole('button',{name:'Abrir caja',exact:true}).count(),0);
     assert.equal(await page.getByRole('button',{name:'Nueva venta',exact:true}).count(),0);
  }else{
     const open=page.getByRole('button',{name:'Abrir caja',exact:true});
     await open.waitFor({timeout:10000});
     assert(await page.getByRole('button',{name:'Nueva venta',exact:true}).isDisabled());
     await open.click();
     await page.getByText('Caja abierta',{exact:true}).filter({visible:true}).first().waitFor({timeout:12000});
     await page.getByRole('button',{name:'Nueva venta',exact:true}).filter({visible:true}).waitFor({timeout:10000});
     assert.equal(openAttempts.length,1);
     // A success/error toast remains visible while opening the next form. Its
     // fixed viewport must no longer cover the sticky footer buttons.
     if(!variant.lost){
       await page.getByRole('button',{name:'Nueva venta',exact:true}).click();
       const dlg=page.getByRole('dialog').filter({visible:true});
       await dlg.waitFor();
       const toast=page.locator('[data-radix-toast-viewport] [data-state="open"]').filter({visible:true}).first();
       await toast.waitFor({timeout:2500});
       await page.waitForTimeout(450);
       const actual=await dlg.evaluate(el=>Array.from(el.querySelectorAll('[data-slot="dialog-footer"] button')).map(btn=>{
         const r=btn.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
         const activeToast=document.querySelector('[data-radix-toast-viewport] [data-state="open"]'); const t=activeToast?.getBoundingClientRect(); const covered=!!t&&r.x<t.right&&r.right>t.x&&r.y<t.bottom&&r.bottom>t.y; return {label:btn.innerText,reachable:!covered&&(btn.disabled||!!hit&&btn.contains(hit)),inside:r.x>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight,disabled:btn.disabled,covered};
       }));
       assert(actual.length>=2);assert(actual.every(x=>x.reachable&&x.inside),JSON.stringify(actual)); assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
       await dlg.getByRole('button',{name:'Cancelar',exact:true}).click();
     }
     // Existing and read-only refresh cannot create again, even after a lost reply.
     await page.reload({waitUntil:'domcontentloaded'});
     await page.getByText('Caja abierta',{exact:true}).filter({visible:true}).first().waitFor({timeout:10000});
     assert.equal(await open.count(),0);
     assert.equal(openAttempts.length,1);
     await page.getByRole('button',{name:'Nueva venta',exact:true}).click();
     await page.getByRole('dialog').filter({visible:true}).getByRole('button',{name:'Cancelar',exact:true}).click();
  }
  await page.goto(origin+'/cash?date=2026-12-27&view=1',{waitUntil:'domcontentloaded'});
  await page.getByText('Solo consulta',{exact:true}).waitFor({timeout:10000});
  assert.equal(await page.getByRole('button',{name:'Abrir caja',exact:true}).count(),0);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.getByText('Solo consulta',{exact:true}).waitFor({timeout:10000});
  assert.equal(openAttempts.length,variant.permissions?0:1);assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  results.push({viewport,openAttempts:openAttempts.length,unexpected,errors});await context.close();
 }
 console.log(JSON.stringify(results));
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});