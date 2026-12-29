
const {chromium}=require('playwright');const fs=require('fs'),http=require('http'),path=require('path'),assert=require('node:assert/strict');
const dist=path.resolve('dist'),out=path.resolve('../internal-remito-captures-20261229');fs.mkdirSync(out,{recursive:true});
const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.json':'application/json','.ico':'image/x-icon'};
const server=http.createServer((req,res)=>{let f=path.resolve(dist,'.'+new URL(req.url,'http://localhost').pathname);if(!f.startsWith(dist)||!fs.existsSync(f)||!fs.statSync(f).isFile())f=path.join(dist,'index.html');res.setHeader('content-type',types[path.extname(f)]||'application/octet-stream');res.end(fs.readFileSync(f));});
const origin='http://127.0.0.1:4388',company='11111111-1111-4111-8111-111111111111',uid='22222222-2222-4222-8222-222222222222';
const id=n=>'30000000-0000-4000-8000-'+String(n).padStart(12,'0'),tech={id:id(1),name:'Técnico Demo',is_active:true,company_id:company},item={id:id(2),name:'Filtro secador',sku:'10001',unit:'un',stock:8,brand:'Marca QA',model:null,attributes:'ATRIBUTO LEGADO OCULTO QA',characteristics_v2:[{key:'diametro',label:'Diámetro',value:'1/4',unit:null,commercial:true,order:20},{key:'privado',label:'Nota interna',value:'PRIVADO OCULTO QA',unit:null,commercial:false,order:30}]};
const service={id:id(3),title:'Reparación QA',job_id:id(4),job_title:'Trabajo QA'};
const user={id:uid,aud:'authenticated',role:'authenticated',email:'demo@stocksur.test',app_metadata:{provider:'email',providers:['email']},user_metadata:{},created_at:'2026-12-28T00:00:00Z'};
const exp=Math.floor(Date.now()/1000)+3600,enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const session={access_token:enc({alg:'HS256',typ:'JWT'})+'.'+enc({sub:uid,aud:'authenticated',role:'authenticated',exp,iat:exp-3600,email:user.email})+'.fake',refresh_token:'fake',expires_at:exp,expires_in:3600,token_type:'bearer',user};
async function mock(browser,variant,viewer=false,lose=false){
 let draft=null,doc=null,lines=[],calls=[],lost=false,issues=0;
 const ctx=await browser.newContext({viewport:variant,isMobile:variant.width<500,hasTouch:variant.width<500,locale:'es-AR',reducedMotion:'reduce'});
 await ctx.addInitScript(s=>{if(!sessionStorage.getItem('qa-seeded')){localStorage.setItem('sb-stock-sur-tests-auth-token',JSON.stringify(s));sessionStorage.setItem('qa-seeded','yes')}},session);
 await ctx.route('**/*',async route=>{
 const req=route.request(),u=new URL(req.url());if(u.hostname==='127.0.0.1')return route.continue();if(u.hostname!=='stock-sur-tests.invalid')return route.abort();
 const h={'content-type':'application/json','access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'authorization,apikey,content-type,x-client-info,accept,range,prefer','content-range':'0-0/0'};
 if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:h,body:''});
 const resource=u.pathname.split('/').at(-1),select=u.searchParams.get('select');let payload=[];
 let args=req.method()==='POST'?req.postDataJSON():{};
 if(/^(create_internal_material|update_internal_material|issue_document|save_document_draft_atomic|register_|create_document_share_link)/.test(resource))calls.push({resource,args});
 switch(resource){
 case 'user_roles':payload=viewer?[{role:'user'}]:[{role:'admin'},{role:'superadmin'}];break;
 case 'company_users':payload=select==='id'?{id:'member-1'}:[{id:'member-1',company_id:company}];break;
 case 'companies':payload=[{id:company,name:'Empresa Demo',slug:'demo',status:'ACTIVE'}];break;
 case 'company_user_permissions':payload=[{permission_id:'v',effect:'ALLOW'}];break;
 case 'permissions':payload=[{id:'v',code:'documents.view'}];break;
 case 'company_settings':payload={company_id:company,id:1,app_name:'Stock Sur',legal_name:'Empresa Demo',default_point_of_sale:1,logo_url:null,primary_color:'#2353a6',secondary_color:'#c62828',accent_color:'#eef3fb'};break;
 case 'technicians':payload=req.headers().accept?.includes('vnd.pgrst.object')?tech:[tech];break;
 case 'get_internal_material_capability':payload={can_read:true,can_create:!viewer,can_edit:!viewer,can_issue:!viewer,can_link:!viewer};break;
 case 'get_remito_workflow_capability':payload={version:1,can_create:!viewer,can_edit:!viewer,can_issue:!viewer,can_annul:!viewer,can_refund:false};break;
 case 'get_internal_material_draft':payload=draft?.document_id===args.p_document_id?draft:null;break;
 case 'get_internal_material_context':payload=draft?.context??null;break;
 case 'search_internal_material_services':payload=[service];break;
 case 'search_internal_material_items_v2':payload=[item];break;
 case 'list_documents_page':payload={rows:doc?[doc]:[],total:doc?1:0,page:1};break;
 case 'documents':payload=req.headers().accept?.includes('vnd.pgrst.object')?doc:doc?[doc]:[];break;
 case 'document_lines':payload=lines;break;
 case 'create_internal_material_withdrawal':{
  const context={destination:args.p_destination,service_id:args.p_service_id,service_title:args.p_service_id?service.title:null,job_id:args.p_service_id?service.job_id:null,job_title:args.p_service_id?service.job_title:null,linked:Boolean(args.p_service_id),technician_id:args.p_technician_id,origin_document_id:args.p_request_id,historical:false};
  const newLines=args.p_lines.map(x=>({item_id:x.item_id,description:item.name+' · '+item.brand+' · Diámetro: 1/4',sku:item.sku,unit:item.unit,quantity:x.quantity,stock:item.stock,active:true}));
  draft={document_id:args.p_request_id,status:'BORRADOR',point_of_sale:1,context,lines:newLines};
  doc={id:args.p_request_id,doc_type:'REMITO',status:'BORRADOR',point_of_sale:1,document_number:null,issue_date:'2026-12-29',customer_id:null,customer_name:null,customer_tax_id:null,customer_tax_condition:null,customer_kind:'INTERNO',technician_id:tech.id,internal_remito_type:'MATERIALES_TRABAJO',service_id:null,origin_document_id:null,payment_terms:null,notes:null,subtotal:0,tax_total:0,total:0,created_at:'2026-12-29T18:00:00Z',source_document_id:null,source_document_type:null,source_document_number_snapshot:null,external_invoice_number:null,external_invoice_status:null,external_invoice_date:null};
  lines=newLines.map((x,i)=>({...x,id:id(20+i),document_id:doc.id,line_order:i+1,sku_snapshot:x.sku,unit_price:0,line_total:0,tax_pct:0,pricing_mode:'MANUAL_PRICE',suggested_unit_price:0}));
  if(lose&&!lost){lost=true;return route.fulfill({status:503,headers:h,body:JSON.stringify({message:'Respuesta perdida fixture'})});}
  payload=doc.id;break;
 }
 case 'update_internal_material_withdrawal':draft={...draft,context:{...draft.context,destination:args.p_destination},lines:draft.lines.map(l=>({...l,quantity:args.p_lines.find(x=>x.item_id===l.item_id).quantity}))};lines=lines.map(l=>({...l,quantity:args.p_lines.find(x=>x.item_id===l.item_id).quantity}));payload=doc.id;break;
 case 'issue_document':issues++;draft.status='EMITIDO';doc.status='EMITIDO';doc.document_number=75;doc.issue_date='2026-12-29';payload=doc;break;
 case 'list_document_salespeople':case 'documents_page_cash_usage':case 'document_events':case 'cash_sales':case 'cash_adjustments':payload=[];break;
 default:payload=u.pathname.includes('/rpc/')?{}:[];
 }
 return route.fulfill({status:200,headers:h,body:JSON.stringify(payload)});
 });
 return {ctx,calls,getDraft:()=>draft,getIssues:()=>issues};
}
(async()=>{await new Promise(r=>server.listen(4388,'127.0.0.1',r));const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});const results=[];
try{
 for(const [name,variant] of Object.entries({desktop:{width:1440,height:900},mobile:{width:390,height:844}})){
  const f=await mock(browser,variant,false,name==='desktop'),page=await f.ctx.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  await page.goto(origin+'/documents',{waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'Nuevo remito',exact:true}).click({timeout:20000});
  await page.getByRole('button',{name:/Retiro interno de materiales/}).click({timeout:20000});
  await page.locator('#material-technician').click();await page.getByRole('option',{name:tech.name}).click();
  await page.locator('#material-destination').fill('Servicio sin orden QA');
  if(name==='mobile'){await page.getByRole('combobox',{name:'Trabajo asociado'}).click();await page.getByRole('option',{name:'Trabajo QA / Reparación QA'}).click();}
  await page.getByRole('textbox',{name:'Buscar materiales'}).fill('Filtro');await page.getByText('Filtro secador · Marca QA · Diámetro: 1/4',{exact:true}).waitFor();assert.equal(await page.getByText('ATRIBUTO LEGADO OCULTO QA',{exact:false}).count(),0);assert.equal(await page.getByText('PRIVADO OCULTO QA',{exact:false}).count(),0);await page.getByRole('button',{name:'Agregar',exact:true}).click();
  await page.getByRole('textbox',{name:/Cantidad Filtro secador/}).fill('3');
  assert(!await page.getByRole('combobox',{name:/cuenta corriente|lista de precios/i}).count());
  console.log('before reload',page.url());await page.reload({waitUntil:'domcontentloaded'});try{await page.locator('#material-destination').waitFor({timeout:20000});}catch(e){console.log('after reload',page.url(),await page.locator('body').innerText(),errors);await page.screenshot({path:path.join(out,'reload-debug.png')});throw e;}
  await page.waitForFunction(()=>document.querySelector('#material-destination')?.value==='Servicio sin orden QA');
  assert.equal(await page.getByRole('textbox',{name:/Cantidad Filtro secador · Marca QA · Diámetro: 1\/4/}).inputValue(),'3');assert.equal(await page.getByText('ATRIBUTO LEGADO OCULTO QA',{exact:false}).count(),0);
  await page.screenshot({path:path.join(out,name+'-draft.png')});
  await page.getByRole('button',{name:'Guardar borrador',exact:true}).click();await page.waitForURL(url=>url.searchParams.has('document_id')&&!url.searchParams.has('new'),{timeout:20000});
  assert.equal(f.calls.filter(x=>x.resource==='create_internal_material_withdrawal').length,1);
  assert.equal(f.getIssues(),0);assert.equal(f.getDraft().context.destination,'Servicio sin orden QA');
  assert.equal(f.getDraft().context.linked,name==='mobile');
  try{await page.getByRole('button',{name:'Editar borrador',exact:true}).click({timeout:15000});}catch(e){console.log('DRAFT DETAIL',page.url(),await page.locator('body').innerText(),errors);throw e;}
  try{await page.locator('#material-destination').fill('Destino actualizado QA',{timeout:12000});}catch(e){console.log('EDIT DEBUG',page.url(),await page.locator('body').innerText(),errors);await page.screenshot({path:path.join(out,'edit-debug.png')});throw e;}await page.getByRole('button',{name:'Guardar y emitir retiro',exact:true}).click();
  await page.getByRole('button',{name:'Confirmar salida',exact:true}).click();await page.waitForURL(url=>url.searchParams.has('document_id')&&!url.searchParams.has('new'),{timeout:20000});
  assert.equal(f.getIssues(),1);assert.equal(f.getDraft().status,'EMITIDO');
  assert(f.calls.every(c=>['create_internal_material_withdrawal','update_internal_material_withdrawal','issue_document'].includes(c.resource)));
  await page.reload({waitUntil:'domcontentloaded'});await page.getByRole('dialog').getByRole('button',{name:'Descargar PDF',exact:true}).waitFor({timeout:20000});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.deepEqual(errors,[]);
  results.push({name,linked:f.getDraft().context.linked,create:1,issue:1,commercialWrites:0,pageErrors:0,lostResponseRecovered:name==='desktop',f5:true});await f.ctx.close();
 }
 const viewer=await mock(browser,{width:390,height:844},true),p=await viewer.ctx.newPage();
 await p.goto(origin+'/documents?new=internal-withdrawal&request_id='+id(90),{waitUntil:'domcontentloaded'});
 await p.getByRole('button',{name:'Guardar borrador',exact:true}).waitFor({timeout:20000});assert(await p.getByRole('button',{name:'Guardar borrador',exact:true}).isDisabled());assert.equal(viewer.calls.length,0);await viewer.ctx.close();
 console.log(JSON.stringify(results));fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(results,null,2));
}finally{await browser.close();server.close();}})().catch(err=>{console.error(err);process.exit(1);});
