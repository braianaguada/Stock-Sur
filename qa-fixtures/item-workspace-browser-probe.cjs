// Synthetic browser QA only; build with VITE_SUPABASE_URL=https://stock-sur-tests.invalid and a fixture key.
// Set CHROMIUM_PATH and optionally PLAYWRIGHT_PACKAGE to an isolated playwright-core installation.
// All non-local network requests are intercepted; never use live credentials.
const {chromium}=require(process.env.PLAYWRIGHT_PACKAGE || 'playwright-core');
const fs=require('fs');
const http=require('http'); const path=require('path');
const dist=path.resolve('dist');
const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.json':'application/json','.ico':'image/x-icon'};
const server=http.createServer((req,res)=>{let f=path.resolve(dist,'.'+new URL(req.url,'http://localhost').pathname);if(!f.startsWith(dist)||!fs.existsSync(f)||!fs.statSync(f).isFile())f=path.join(dist,'index.html');res.setHeader('content-type',types[path.extname(f)]||'application/octet-stream');res.end(fs.readFileSync(f));});
const origin='http://127.0.0.1:4239';
const company='11111111-1111-4111-8111-111111111111',company2='99999999-9999-4999-8999-999999999999',uid='22222222-2222-4222-8222-222222222222';
const user={id:uid,aud:'authenticated',role:'authenticated',email:'demo@stocksur.test',app_metadata:{provider:'email',providers:['email']},user_metadata:{},created_at:'2026-12-28T00:00:00Z'};
const exp=Math.floor(Date.now()/1000)+3600,enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const session={access_token:enc({alg:'HS256',typ:'JWT'})+'.'+enc({sub:uid,aud:'authenticated',role:'authenticated',exp,iat:exp-3600,email:user.email})+'.fake',refresh_token:'fake',expires_at:exp,expires_in:3600,token_type:'bearer',user};
const original={id:'30000000-0000-4000-8000-000000000001',company_id:company,sku:'10001',name:'Manguera QA',supplier:'Proveedor Demo',brand:'Marca QA',model:'X200',unit:'m',category:'Cañería',attributes:'X200 | 2 mm',description:'Solo ficha privada',technical_notes:'Nota interna',structured_attributes:{Material:'PVC'},is_active:true,demand_profile:'MEDIUM',demand_monthly_estimate:0,stock:1.5,base_cost:10000,main_price_original:20630.5,main_price_list_name:'Consumidor Final',main_price_override:19900,main_price_manual_enabled:true,main_price_freight_pct:10,main_price_tax_pct:21,main_price_pending:false};
const variants={desktop:{width:1440,height:900},mobile:{width:390,height:844,isMobile:true,hasTouch:true}};
let stored=null, savedLines=[], savedRequests=[], writeResources=[], catalog=[], createRequests=[], updateRequests=[];
const listId='40000000-0000-4000-8000-000000000001', docId='50000000-0000-4000-8000-000000000001';
async function mockContext(browser,variant){
 stored=null;savedLines=[];savedRequests=[];writeResources=[];catalog=[structuredClone(original)];createRequests=[];updateRequests=[];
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
   case 'user':payload=user;break;
   default:payload=u.pathname.includes('/rpc/')?{}:[];
  }
  // Every API response is a mock. No real network connection is permitted.
  return route.fulfill({status:200,headers:h,body:JSON.stringify(payload)});
 });
 return context;
}


const assert=require('node:assert/strict');
const pathScreens=path.resolve(process.env.QA_SCREEN_DIR || 'qa-fixtures/item-workspace-screens');
(async()=>{
 await new Promise(r=>server.listen(4239,'127.0.0.1',r));
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:['--no-sandbox','--disable-gpu','--disable-background-networking']});
 fs.mkdirSync(pathScreens,{recursive:true});
 try {
 const results=[];
 for(const [viewport,variant] of Object.entries(variants)){
  const ctx=await mockContext(browser,variant),page=await ctx.newPage(),errors=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error('PAGE ERROR',e.message)});
  page.setDefaultTimeout(15000); const capture=async name=>{ await page.waitForTimeout(450); const dlg=page.getByRole('dialog').filter({visible:true}).last(); const bounds=await dlg.boundingBox(); assert(bounds && bounds.x>=-1 && bounds.y>=-1 && bounds.x+bounds.width<=variant.width+1 && bounds.y+bounds.height<=variant.height+1, JSON.stringify(bounds)); await page.screenshot({path:path.join(pathScreens,viewport+'-'+name+'.png'),animations:'disabled'}); }; const button=name=>page.getByRole('button',{name,exact:true}).filter({visible:true}).first();
  await page.goto(origin+'/items',{waitUntil:'domcontentloaded'});
  await button('Nuevo ítem').waitFor({timeout:15000});await button('Nuevo ítem').click();
  await page.getByLabel('Nombre *',{exact:true}).fill('Válvula nueva QA');
  await page.getByLabel('Marca',{exact:true}).fill('Marca nueva');
  await page.getByLabel('Categoría',{exact:true}).fill('Válvulas');
  await page.locator('#item-unit').click();await page.getByRole('option',{name:'m',exact:true}).click();
  await page.locator('summary').filter({hasText:'Datos internos y logística'}).click();
  await page.getByLabel('Descripción interna',{exact:true}).fill('No publicar');
  await button('Continuar a características').click();
  await button('Diámetro').click();
  await page.getByLabel('Valor',{exact:true}).fill('3/8');await page.getByLabel('Unidad (opcional)',{exact:true}).fill('pulg');
  await page.getByRole('checkbox',{name:'Incluir en comprobantes'}).check();
  const preview=page.getByRole('region',{name:'Vista previa en comprobantes'});
  assert((await preview.innerText()).includes('3/8 pulg'));assert(!(await preview.innerText()).includes('No publicar'));
  await page.reload({waitUntil:'domcontentloaded'});
  await page.getByRole('heading',{name:'Características estructuradas'}).waitFor({timeout:10000});
  assert.equal(await page.getByLabel('Valor',{exact:true}).inputValue(),'3/8');
  assert(await page.getByRole('checkbox',{name:'Incluir en comprobantes'}).isChecked());
  await capture('characteristics');
  await button('Continuar a stock y precios').click();
  await page.getByLabel('Stock inicial (m)',{exact:true}).fill('2');
  const unknown=page.getByRole('checkbox',{name:/Confirmo que el stock inicial ingresa/});
  assert(!await unknown.isChecked());
  await button('Revisar').click();
  await button('Guardar ítem completo').click();
  await page.getByText(/Confirmá expresamente que la entrada inicial/).first().waitFor({timeout:10000});
  assert.equal(createRequests.length,0);
  await button('Atrás').click();await unknown.check();
  await button('Revisar').click(); await button('Guardar ítem completo').click();
  await button('Terminar').waitFor({timeout:10000});
  assert.equal(createRequests.length,1);assert.equal(createRequests[0].p_cost,null);assert.equal(createRequests[0].p_initial_stock,2);
  assert.equal(createRequests[0].p_item.characteristics_v2[0].value,'3/8');assert.equal(createRequests[0].p_item.description,'No publicar');
  await capture('summary');await button('Terminar').click();
  const findRow=()=>page.locator('tr, .stock-table-card').filter({hasText:'Manguera QA'}).filter({visible:true}).first();
  let edit=findRow().getByRole('button',{name:'Editar',exact:true}); if(!await edit.count())edit=button('Editar'); await edit.first().click();
  await button('Continuar a características').click();
  await button('Preparar editor estructurado').click();
  await button('Diámetro').click();
  await page.getByLabel('Valor',{exact:true}).fill('5');await page.getByLabel('Unidad (opcional)',{exact:true}).fill('mm');
  await page.getByRole('checkbox',{name:'Incluir en comprobantes'}).check();
  await page.getByRole('checkbox',{name:/Confirmo que las características nuevas/}).check();
  await button('Guardar cambios').click();await page.getByRole('heading',{name:'Editar ítem',exact:true}).waitFor({state:'hidden',timeout:10000});
  assert.equal(updateRequests.length,1);assert.equal(updateRequests[0].attributes,'X200 | 2 mm');assert.equal(updateRequests[0].characteristics_v2[0].value,'5');
  assert.equal(updateRequests[0].description,'Solo ficha privada');
  let duplicate=findRow().getByRole('button',{name:'Duplicar ítem',exact:true}); if(!await duplicate.count())duplicate=button('Duplicar ítem'); await duplicate.first().click();
  await page.getByRole('heading',{name:'Duplicar ítem',exact:true}).waitFor();
  await page.getByLabel('Nombre *',{exact:true}).fill('Manguera copia QA');
  assert.equal(await page.getByLabel('Código',{exact:true}).inputValue(),'');
  await page.reload({waitUntil:'domcontentloaded'});
  await page.getByRole('heading',{name:'Duplicar ítem',exact:true}).waitFor({timeout:10000});
  assert.equal(await page.getByLabel('Nombre *',{exact:true}).inputValue(),'Manguera copia QA');
  await page.getByLabel('Código',{exact:true}).fill('10001');await button('Guardar solo ficha').click();
  await page.getByText(/Ingresá un SKU nuevo para duplicar el ítem/).first().waitFor();assert.equal(createRequests.length,1);
  await page.getByLabel('Código',{exact:true}).fill('');await button('Guardar solo ficha').click();
  await button('Terminar').waitFor({timeout:10000});assert.equal(createRequests.length,2);
  assert.equal(createRequests[1].p_cost,null);assert.equal(createRequests[1].p_initial_stock,0);
  assert.equal(createRequests[1].p_item.characteristics_v2[0].value,'5');
  await button('Terminar').click();
  await page.goto(origin+'/documents',{waitUntil:'domcontentloaded'});await button('Nuevo presupuesto').waitFor({timeout:12000});await button('Nuevo presupuesto').click();
  const search=page.getByPlaceholder(/Buscar por SKU, nombre, alias/);await search.waitFor({timeout:10000});
  await search.fill('Válvula nueva');await page.getByRole('button',{name:'Revisar precio',exact:true}).waitFor({timeout:10000});
  assert(await page.getByRole('button',{name:'Revisar precio',exact:true}).isDisabled());
  await search.fill('Manguera QA');
  const label=page.getByRole('heading',{name:/^Manguera QA .*Diámetro: 5 mm$/});
  await label.waitFor({timeout:10000});
  const commercialLabel=await label.innerText();
  assert(!commercialLabel.includes('2 mm'));assert(!commercialLabel.includes('Solo ficha privada'));
  await label.locator('xpath=ancestor::article').scrollIntoViewIfNeeded(); await capture('selector');
  await label.locator('xpath=ancestor::article').getByRole('button',{name:'Agregar',exact:true}).click();
  await button('Guardar borrador').click();await page.waitForFunction(()=>!document.querySelector('#document-editor-form'),{timeout:10000});
  assert.equal(savedRequests.length,1);assert.equal(savedRequests[0].p_lines[0].description,commercialLabel);
  assert.equal(savedRequests[0].p_lines[0].sku_snapshot,'10001');
  catalog[0].name='Renombrado';catalog[0].sku='99999';catalog[0].characteristics_v2[0].value='6';
  await page.reload({waitUntil:'domcontentloaded'});
  await button('Editar borrador').click();await page.getByText(commercialLabel,{exact:true}).waitFor({timeout:10000}); await page.waitForTimeout(500);
  await button('Guardar borrador').click();await page.waitForFunction(()=>!document.querySelector('#document-editor-form'),{timeout:10000});
  assert.equal(savedRequests.length,2);assert.equal(savedRequests[1].p_lines[0].description,commercialLabel);assert.equal(savedRequests[1].p_lines[0].sku_snapshot,'10001');
  assert.equal(errors.length,0);
  assert(!writeResources.some(resource=>['issue_document','approve_budget_create_remito','stock_movements','register_cash_sale_from_remito'].includes(resource)));
  results.push({viewport,creates:createRequests.length,edits:updateRequests.length,draftSaves:savedRequests.length,snapshot:commercialLabel,errors});
  await ctx.close();
 }
 console.log(JSON.stringify(results));
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
