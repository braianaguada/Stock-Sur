const {chromium}=require('playwright');
const fs=require('fs');
const http=require('http'); const path=require('path');
const dist=path.resolve('dist');
const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.json':'application/json','.ico':'image/x-icon'};
const server=http.createServer((req,res)=>{let f=path.resolve(dist,'.'+new URL(req.url,'http://localhost').pathname);if(!f.startsWith(dist)||!fs.existsSync(f)||!fs.statSync(f).isFile())f=path.join(dist,'index.html');res.setHeader('content-type',types[path.extname(f)]||'application/octet-stream');res.end(fs.readFileSync(f));});
const origin='http://127.0.0.1:4293';
const company='11111111-1111-4111-8111-111111111111',company2='99999999-9999-4999-8999-999999999999',uid='22222222-2222-4222-8222-222222222222';
const user={id:uid,aud:'authenticated',role:'authenticated',email:'demo@stocksur.test',app_metadata:{provider:'email',providers:['email']},user_metadata:{},created_at:'2026-12-28T00:00:00Z'};
const exp=Math.floor(Date.now()/1000)+3600,enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const session={access_token:enc({alg:'HS256',typ:'JWT'})+'.'+enc({sub:uid,aud:'authenticated',role:'authenticated',exp,iat:exp-3600,email:user.email})+'.fake',refresh_token:'fake',expires_at:exp,expires_in:3600,token_type:'bearer',user};
const item={id:'30000000-0000-4000-8000-000000000001',company_id:company,sku:'10001',name:'Caño de cobre 3/8',supplier:'Proveedor Demo',brand:'Demo',model:null,unit:'m',category:'Cañería',attributes:null,is_active:true,demand_profile:'MEDIUM',demand_monthly_estimate:0,stock:1.5,base_cost:10000,main_price_original:20630.5,main_price_list_name:'Consumidor Final',main_price_override:19900,main_price_manual_enabled:true,main_price_freight_pct:10,main_price_tax_pct:21,main_price_pending:false};
const routes=['/','/items','/combos','/stock','/market-radar','/suppliers','/purchase-orders/new','/purchase-orders/30000000-0000-4000-8000-000000000001/edit','/purchase-orders','/price-lists','/imports','/quotes','/documents','/documents/follow-up','/services/documents','/service-jobs','/print/service-document/30000000-0000-4000-8000-000000000001','/cash','/cash-totals','/settlements','/billing','/print/billing/30000000-0000-4000-8000-000000000001','/customers','/customers/occasional','/customer-account','/technicians','/users','/settings','/items/catalog/import-legacy','/legacy-catalog-import','/public/document/qa-invalid-token','/public/service-document/qa-invalid-token','/ruta-que-no-existe'];
const variants={desktop:{width:1440,height:900},mobile:{width:390,height:844,isMobile:true,hasTouch:true}};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let stored=null, savedLines=[], savedRequests=[], writeResources=[], failure=false, access="admin", costWrites=[];
const rpcRequests=[];
let index=1;
const make=(name,sku,total,overrides={})=>({item_id:'30000000-0000-4000-8000-'+String(index++).padStart(12,'0'),item_name:name,item_sku:sku,item_unit:'un',item_supplier:'Proveedor Ficticio',item_brand:null,item_model:null,item_attributes:null,item_category:'Refrigeración',total,avg_daily_out_30d:1,avg_daily_out_90d:1,avg_daily_out_365d:1,demand_daily:1,days_of_cover:total,months_of_cover_low_rotation:null,health:'GREEN',low_rotation:false,demand_profile:'MEDIUM',demand_monthly_estimate:null,...overrides});
const noDemand={avg_daily_out_30d:0,avg_daily_out_90d:0,avg_daily_out_365d:0,demand_daily:0,days_of_cover:null};
const rows=[
 make('Cable taller 2×1,5','90021',-12.25,{...noDemand,item_unit:'m',health:'RED',item_category:'Eléctricos'}),
 make('Capacitor 20 µF','90054',-5,{health:'RED'}),
 make('Conector flare 3/8','90072',-1,{...noDemand,health:'RED'}),
 ...['Caño de cobre 3/8','Capacitor 35 µF','Filtro secador 1/4','Gas refrigerante R410A','Válvula de servicio 1/4'].map((name,i)=>make(name,'10'+String(i+1).padStart(3,'0'),0,{health:'RED'})),
 ...['Caño de cobre 1/4','Motor ventilador universal','Aislación térmica 3/8'].map((name,i)=>make(name,'10'+String(i+11).padStart(3,'0'),4+i,{health:'RED',days_of_cover:4+i})),
 ...['Contactor 25 A','Cable taller 2×1','Presostato universal','Válvula solenoide','Termostato digital'].map((name,i)=>make(name,'10'+String(i+20).padStart(3,'0'),10+i,{health:'YELLOW'})),
 ...['Desagüe flexible','Acople rápido'].map((name,i)=>make(name,'1060'+i,20,{days_of_cover:18,avg_daily_out_30d:1.7,avg_daily_out_90d:1,avg_daily_out_365d:1,health:'YELLOW'})),
 ...['Polea especial','Tuerca flare'].map((name,i)=>make(name,'1070'+i,28,{low_rotation:true,demand_profile:'LOW',months_of_cover_low_rotation:28})),
 ...['Relay especial','Kit unión antiguo','Pico de servicio','Manómetro simple','Resistencia 180W','Base compresor'].map((name,i)=>make(name,'1080'+i,12,{...noDemand,low_rotation:true,demand_profile:'LOW'})),
 ...['Ventilador 18 cm','Ménsula 40 cm','Control remoto universal','Arandela de goma'].map((name,i)=>make(name,'1090'+i,20,{low_rotation:true,demand_profile:'LOW',months_of_cover_low_rotation:20})),
 ...['Tubo flexible','Manguera PVC','Terminal hembra','Válvula de retención'].map((name,i)=>make(name,'1100'+i,55,{days_of_cover:42,avg_daily_out_30d:1.7,avg_daily_out_90d:1,avg_daily_out_365d:1})),
 ...Array.from({length:7},(_,i)=>make('Repuesto sin señal '+(i+1),'1200'+i,0,{...noDemand,health:'RED'})),
 ...Array.from({length:83},(_,i)=>make('Ítem operativo '+(i+1),'130'+String(i).padStart(2,'0'),40)),
];
const target=rows.find(row=>row.item_sku==='10011');
assertTarget();
function assertTarget(){if(!target)throw new Error('Target fixture missing');}
target.item_unit='m';
let lotRows=[];
function resetLotFixture(){
 target.total=4;target.days_of_cover=4;costWrites=[];
 lotRows=[
  {id:'lot-1',acquired_at:'2026-10-27T12:00:00Z',kind:'PURCHASE',supplier:'Proveedor A',unit_cost_ars:550,received_quantity:10,remaining_quantity:0,remaining_value_ars:0},
  {id:'lot-2',acquired_at:'2026-10-28T12:00:00Z',kind:'PURCHASE',supplier:'Proveedor B',unit_cost_ars:450,received_quantity:10,remaining_quantity:2,remaining_value_ars:900},
  {id:'lot-3',acquired_at:'2026-10-26T12:00:00Z',kind:'OPENING',supplier:null,unit_cost_ars:null,received_quantity:2,remaining_quantity:2,remaining_value_ars:null},
 ];
}
const listId='40000000-0000-4000-8000-000000000001', docId='50000000-0000-4000-8000-000000000001';
async function mockContext(browser,variant){
 stored=null;savedLines=[];savedRequests=[];writeResources=[];
 const context=await browser.newContext({viewport:{width:variant.width,height:variant.height},isMobile:variant.isMobile??false,hasTouch:variant.hasTouch??false,locale:"es-AR",reducedMotion:"reduce"});
 await context.addInitScript(s=>{window.print=()=>{window.__qaPrintCalled=true;};if(!sessionStorage.getItem('ux-qa-seeded')){localStorage.setItem('sb-stock-sur-tests-auth-token',JSON.stringify(s));sessionStorage.setItem('ux-qa-seeded','yes')}},session);
 await context.route('**/*',async route=>{
  const r=route.request(),u=new URL(r.url());if(u.hostname==='127.0.0.1')return route.continue();
  if(u.hostname!=='stock-sur-tests.invalid')return route.abort();
  const h={'content-type':'application/json','access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'authorization,apikey,content-type,x-client-info,accept,range,prefer','content-range':'0-0/0'};
  if(r.method()==='OPTIONS')return route.fulfill({status:204,headers:h,body:''});
  const resource=u.pathname.split('/').at(-1),select=u.searchParams.get('select');let payload=[];
  if(r.method()!=='GET' && u.pathname.includes('/rest/v1/')) writeResources.push(resource);
  if(resource==='list_stock_cost_lots'&&failure)return route.fulfill({status:503,headers:h,body:JSON.stringify({message:'Sin conexión fixture'})});
  if(u.pathname.includes('/rpc/'))rpcRequests.push({resource,args:r.postDataJSON()});
  switch(resource){
   case 'user_roles':payload=access==='admin'?[{role:'admin'},{role:'superadmin'}]:[{role:'user'}];break;
   case 'company_user_permissions':payload=access==='reader'?[{permission_id:'stock-view-perm',effect:'ALLOW'}]:access==='denied'?[{permission_id:'stock-view-perm',effect:'DENY'}]:[];break;
   case 'permissions':payload=[{id:'stock-view-perm',code:'stock.view'}];break;
   case 'list_stock_cost_lots':{
     const args=r.postDataJSON();payload=args.p_company_id===company&&args.p_item_id===target.item_id?lotRows:[];
     break;
   }
   case 'stock_movements':{
     if(r.method()==='POST'){
       const body=r.postDataJSON(),move=Array.isArray(body)?body[0]:body;
       costWrites.push(move);
       if(move.item_id===target.item_id&&move.type==='IN'){
         target.total+=move.quantity;
         lotRows.push({id:'lot-new-'+costWrites.length,acquired_at:'2026-12-29T12:00:00Z',kind:move.unit_cost_ars==null?'UNVALUED':'PURCHASE',supplier:move.purchase_supplier??null,unit_cost_ars:move.unit_cost_ars??null,received_quantity:move.quantity,remaining_quantity:move.quantity,remaining_value_ars:move.unit_cost_ars==null?null:move.unit_cost_ars*move.quantity});
       }
     }
     payload=[];break;
   }
   case 'company_users':payload=select==='id'?{id:'member-1'}:[{id:'member-1',company_id:company},{id:'member-2',company_id:company2}];break;
   case 'companies':payload=[{id:company,name:'Empresa Demo',slug:'empresa-demo',status:'ACTIVE'},{id:company2,name:'Empresa Segunda',slug:'segunda',status:'ACTIVE'}];break;
   case 'company_settings':payload={company_id:company,id:1,app_name:'Stock Sur',legal_name:'Empresa Demo',logo_url:null,quick_price_floating_enabled:true,primary_color:'#2353a6',secondary_color:'#c62828',accent_color:'#eef3fb'};break;
   case 'items':payload=rows.map(x=>({id:x.item_id,company_id:company,name:x.item_name,sku:x.item_sku,unit:x.item_unit,is_active:true,category:x.item_category,supplier:x.item_supplier}));break;
   case 'list_items_page':payload={items:[item],total:1,page:1,stats:{total:1,active:1,inStock:1,noStock:0},categories:['Cañería'],suppliers:['Proveedor Demo']};break;
   case 'suppliers':payload=[{id:'supplier-demo',company_id:company,name:'Proveedor Demo',is_active:true}];break;
   case 'price_lists':payload=[{id:listId,name:'Principal',flete_pct:10,utilidad_pct:55,impuesto_pct:21,round_mode:'none',round_to:null}];break;
   case 'item_pricing_base':payload=[{item_id:item.id,base_cost:10000,cost_known:true}];break;
   case 'price_list_items':payload=[{item_id:item.id,is_active:true,base_cost:10000,calculated_price:19900,flete_pct:10,utilidad_pct:55,impuesto_pct:21,final_price_override:null,manual_price_enabled:false}];break;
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
   case 'list_stock_movements_page':{
    const args=r.postDataJSON(),picked=rows.find(x=>x.item_sku===args.p_search);
    payload={items:picked?[{id:'demo-movement',item_id:picked.item_id,type:'OUT',quantity:2,reference:'Remito ficticio QA',created_at:'2026-12-28T15:00:00Z',created_by_name:'Operador Demo',items:{name:picked.item_name,sku:picked.item_sku,unit:picked.item_unit}}]:[],total:picked?1:0,page:1};break;
   }
   case 'list_pricing_items_page':payload={items:[],total:0,page:1};break;
   case 'get_stock_overview':payload=r.postDataJSON().p_company_id===company?rows:[];break;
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
const out=path.resolve('../fifo-cost-actual');fs.mkdirSync(out,{recursive:true});
(async()=>{await new Promise(r=>server.listen(4293,'127.0.0.1',r));const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||path.resolve('../stock-summary-proposal/chromium'),headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});const results=[];
for(const [name,viewport] of Object.entries(variants)){
 failure=false;access="admin";rpcRequests.length=0;resetLotFixture();
 const ctx=await mockContext(browser,viewport),page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(origin+'/stock',{waitUntil:'domcontentloaded'});
 await page.getByRole('heading',{name:'Productos para revisar'}).waitFor({timeout:15000});
 assert(!rpcRequests.some(x=>x.resource==='list_stock_cost_lots'));
 await page.getByRole('button',{name:'Filtrar productos para reponer urgente'}).click();
 const list=page.locator('[data-table-id="stock-summary"]');
 const targetAction=list.getByRole('button',{name:'Ver detalle de '+target.item_name+' '+target.item_sku});
 await targetAction.click();
 const detail=page.getByRole('dialog',{name:'Detalle de existencias'});
 await detail.getByRole('button',{name:'Ver lotes y costos'}).click();
 const lots=page.getByRole('dialog',{name:'Lotes y costos de compra'});
 await lots.getByText('Proveedor B',{exact:true}).waitFor({timeout:15000});
 assert(!await lots.getByText('Proveedor A',{exact:true}).count());
 assert(rpcRequests.some(x=>x.resource==='list_stock_cost_lots'&&x.args.p_company_id===company&&x.args.p_item_id===target.item_id));
 await sleep(250);await page.screenshot({path:path.join(out,name+'-lotes.png')});
 await lots.getByRole('button',{name:'Mostrar agotados',exact:true}).click();await lots.getByText('Proveedor A',{exact:true}).waitFor();
 if(name==='desktop'){
   failure=true;await lots.getByRole('button',{name:'Actualizar',exact:true}).click();
   await lots.getByRole('alert').filter({hasText:'No se pudieron consultar los lotes'}).waitFor({timeout:20000});
   assert.equal(await lots.getByText('Valor con costo registrado',{exact:true}).count(),0);
   failure=false;await lots.getByRole('button',{name:'Reintentar'}).click();await lots.getByText('Proveedor B',{exact:true}).waitFor({timeout:15000});
 }
 await lots.getByRole('button',{name:'Volver a existencias'}).click();
 await detail.getByRole('button',{name:'Nuevo movimiento'}).click();
 const movement=page.getByRole('dialog',{name:'Nuevo movimiento'});
 await movement.getByText(target.item_name,{exact:true}).waitFor();
 await movement.getByLabel('Cantidad').fill('2');
 await movement.getByLabel('Costo unitario sin IVA (ARS)').fill('450,50');
 await movement.getByLabel('Proveedor de ingreso').fill('Proveedor C');
 await sleep(200);await page.screenshot({path:path.join(out,name+'-entrada.png')});
 await movement.getByRole('button',{name:'Registrar',exact:true}).click();
 await page.waitForFunction(()=>!document.querySelector('#movement-cost')?.value,{timeout:10000});
 assert.equal(costWrites.length,1);assert.equal(costWrites[0].unit_cost_ars,450.5);assert.equal(costWrites[0].purchase_supplier,'Proveedor C');assert.equal(costWrites[0].item_id,target.item_id);
 await movement.getByLabel('Cantidad').fill('1');await movement.getByRole('button',{name:'Registrar',exact:true}).click();
 await page.waitForFunction(()=>!document.querySelector('#movement-quantity')?.value,{timeout:10000});
 assert.equal(costWrites.length,2);assert(!('unit_cost_ars' in costWrites[1]));assert(!('purchase_supplier' in costWrites[1]));
 await movement.getByRole('button',{name:'Cancelar',exact:true}).click();
 await page.getByRole('button',{name:'Ver todos los productos en Stock'}).click();
 await page.getByRole('textbox',{name:'Buscar ítem en stock'}).fill(target.item_sku);
 const stockRow=page.locator('[data-table-id="stock-current"]').filter({hasText:target.item_name});
 await stockRow.getByRole('button',{name:target.item_name,exact:true}).click();
 await detail.getByRole('button',{name:'Ver lotes y costos'}).click();
 await lots.getByText('Proveedor C',{exact:true}).waitFor({timeout:15000});
 assert.equal(errors.length,0);
 assert(!writeResources.some(x=>['item_pricing_base','price_list_items','documents','issue_document','stock_cost_lots','stock_cost_allocations'].includes(x)));
 results.push({name,flows:"OK",mockStockWrites:2,realWrites:0,priceWrites:0,errors,overflow:await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)});await ctx.close();
}
for(const mode of ["reader","denied"]){
 access=mode;failure=false;rpcRequests.length=0;resetLotFixture();
 const ctx=await mockContext(browser,variants.desktop),page=await ctx.newPage();await page.goto(origin+'/stock',{waitUntil:'domcontentloaded'});await page.getByRole('heading',{name:'Productos para revisar'}).waitFor({timeout:15000});
 await page.getByRole('button',{name:'Filtrar productos para reponer urgente'}).click();
 await page.locator('[data-table-id="stock-summary"]').getByRole('button',{name:'Ver detalle de '+target.item_name+' '+target.item_sku}).click();
 const dialog=page.getByRole('dialog',{name:'Detalle de existencias'});await dialog.waitFor();
 assert.equal(await dialog.getByRole('button',{name:'Nuevo movimiento'}).count(),0);
 if(mode==='reader'){await dialog.getByRole('button',{name:'Ver lotes y costos'}).click();await page.getByRole('dialog',{name:'Lotes y costos de compra'}).getByText('Proveedor B',{exact:true}).waitFor();}
 else {assert.equal(await dialog.getByRole('button',{name:'Ver lotes y costos'}).count(),0);assert(!rpcRequests.some(x=>x.resource==='list_stock_cost_lots'));}
 assert.equal(costWrites.length,0);results.push({role:mode,lotRead:mode==='reader',stockWrites:0});await ctx.close();
}
console.log(JSON.stringify(results));fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(results,null,2));await browser.close();server.close();})().catch(e=>{console.error(e);process.exit(1)});
