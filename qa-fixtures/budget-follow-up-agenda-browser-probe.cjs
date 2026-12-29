const {chromium}=require(process.env.PLAYWRIGHT_MODULE??'playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const out=process.env.QA_OUT??'/tmp/agenda-browser';
fs.mkdirSync(out,{recursive:true});
const dist=path.resolve('dist');
const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.json':'application/json','.ico':'image/x-icon'};
const server=http.createServer((req,res)=>{let f=path.resolve(dist,'.'+new URL(req.url,'http://localhost').pathname);if(!f.startsWith(dist)||!fs.existsSync(f)||!fs.statSync(f).isFile())f=path.join(dist,'index.html');res.setHeader('content-type',types[path.extname(f)]||'application/octet-stream');res.end(fs.readFileSync(f));});
const origin='http://127.0.0.1:4298';
const id=n=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`,company=id(1),uid=id(2);
const user={id:uid,aud:'authenticated',role:'authenticated',email:'demo@stocksur.test',app_metadata:{provider:'email',providers:['email']},user_metadata:{},created_at:'2026-12-28T00:00:00Z'};
const exp=Math.floor(Date.now()/1000)+3600,enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const session={access_token:enc({alg:'HS256',typ:'JWT'})+'.'+enc({sub:uid,aud:'authenticated',role:'authenticated',exp,iat:exp-3600,email:user.email})+'.fake',refresh_token:'fake',expires_at:exp,expires_in:3600,token_type:'bearer',user};
function rows(){return Array.from({length:14},(_,i)=>({id:id(100+i),status:i===13?'APROBADO':'ENVIADO',point_of_sale:7,document_number:810+i,issue_date:'2026-12-15',valid_until:i===1?'2026-12-20':'2027-01-15',customer_id:id(400+i),customer_name:['Climatización Sur','Refrigeración Norte','Ingeniería Austral','Servicios Comahue','Comercial del Valle','Taller Neuquén'][i%6],customer_kind:'GENERAL',total:245000+i*14250,price_list_id:id(50),price_list_activity_after_quote:i===1,followUp:i===0?{id:id(600),company_id:company,document_id:id(100),priority:'HIGH',next_contact_on:'2026-12-29',last_contacted_at:null,contact_count:0,notes:'Consultar disponibilidad de instalación.',created_by:uid,updated_by:uid,created_at:'2026-12-28T10:00:00Z',updated_at:'2026-12-28T10:00:00Z'}:null,trackingState:i===0?'DUE_TODAY':i===1?'EXPIRED':i===13?'RESOLVED':'UNSCHEDULED'}));}
const today='2026-12-29';
function track(r){if(r.status!=='ENVIADO')return 'RESOLVED';const d=r.followUp?.next_contact_on;return d&&d<today?'OVERDUE':d===today?'DUE_TODAY':r.valid_until<today?'EXPIRED':d?'UPCOMING':'UNSCHEDULED';}
async function mockContext(browser,variant,canEdit=true){
 const context=await browser.newContext({viewport:variant,locale:"es-AR",isMobile:variant.width===390,hasTouch:variant.width===390});
 let fixtures=rows(),errorMode=false,loseNext=false,requests=[],applied=new Set(),writes=[];
 await context.addInitScript(s=>{if(!sessionStorage.getItem('agenda-seeded')){localStorage.setItem('sb-stock-sur-tests-auth-token',JSON.stringify(s));sessionStorage.setItem('agenda-seeded','yes')}},session);
 await context.route('**/*',async route=>{
  const r=route.request(),u=new URL(r.url());if(u.hostname==='127.0.0.1')return route.continue();
  if(u.hostname!=='stock-sur-tests.invalid')return route.abort();
  const h={'content-type':'application/json','access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'authorization,apikey,content-type,x-client-info,accept,range,prefer','content-range':'0-0/0'};
  if(r.method()==='OPTIONS')return route.fulfill({status:204,headers:h,body:''});
  const resource=u.pathname.split('/').at(-1),select=u.searchParams.get('select'); let payload=[];
  if(r.method()!=='GET'&&u.pathname.includes('/rest/v1/'))writes.push(resource);
  switch(resource){
   case 'user_roles':payload=[{role:canEdit?'superadmin':'user'}];break;
   case 'company_users':payload=select==='id'?{id:'member-1'}:[{id:'member-1',company_id:company}];break;
   case 'companies':payload=[{id:company,name:'Alpataco Demo',slug:'empresa-demo',status:'ACTIVE'}];break;
   case 'company_settings':payload={company_id:company,id:1,app_name:'Stock Sur',legal_name:'Alpataco Demo',logo_url:null,quick_price_floating_enabled:false,primary_color:'#2353a6',secondary_color:'#c62828',accent_color:'#eef3fb'};break;
   case 'list_budget_follow_up_agenda':{
    if(errorMode)return route.fulfill({status:503,headers:h,body:JSON.stringify({message:'Fixture error'})});
    const p=r.postDataJSON();assert.equal(p.p_company_id,company);
    const matching=fixtures.map(row=>({...row,trackingState:track(row)})).filter(row=>!p.p_search||row.customer_name.toLowerCase().includes(p.p_search.toLowerCase())||String(row.document_number).includes(p.p_search));
    const counts={overdue:0,due_today:0,expired:0,upcoming:0,unscheduled:0,pending_amount:0};
    matching.forEach(row=>{let k=row.trackingState.toLowerCase();if(k in counts){counts[k]++;counts.pending_amount+=row.total;}});
    const ordered=matching.filter(row=>p.p_state==='ALL'||p.p_state===row.trackingState||(p.p_state==='PENDING'&&row.trackingState!=='RESOLVED')||(p.p_state==='DUE'&&['DUE_TODAY','OVERDUE'].includes(row.trackingState)));
    const pg=Math.max(1,Math.min(p.p_page,Math.ceil(ordered.length/p.p_page_size)));
    payload={today,total:ordered.length,page:pg,can_edit:canEdit,summary:counts,selected:fixtures.find(row=>row.id===p.p_selected_id)?{...fixtures.find(row=>row.id===p.p_selected_id),trackingState:track(fixtures.find(row=>row.id===p.p_selected_id))}:null,rows:ordered.slice((pg-1)*p.p_page_size,pg*p.p_page_size)};break;
   }
   case 'save_budget_follow_up':{
    const p=r.postDataJSON();requests.push(p);
    assert.equal(p.p_company_id,company);assert.ok(canEdit);
    const row=fixtures.find(row=>row.id===p.p_document_id);assert.ok(row);
    if(!applied.has(p.p_request_id)){
      assert.equal(p.p_expected_updated_at,row.followUp?.updated_at??null);
      const stamp=`2026-12-29T12:00:0${applied.size}Z`;
      row.followUp={id:id(600),company_id:company,document_id:row.id,priority:p.p_priority,next_contact_on:p.p_next_contact_on,notes:p.p_notes,last_contacted_at:p.p_record_contact?stamp:row.followUp?.last_contacted_at??null,contact_count:(row.followUp?.contact_count??0)+(p.p_record_contact?1:0),created_by:uid,updated_by:uid,created_at:'2026-12-28T10:00:00Z',updated_at:stamp};
      applied.add(p.p_request_id);
    }
    payload={followUp:row.followUp,replayed:requests.filter(req=>req.p_request_id===p.p_request_id).length>1};
    if(loseNext){loseNext=false;return route.fulfill({status:503,headers:h,body:JSON.stringify({message:'Response lost fixture'})});}break;
   }
   case 'budget_follow_up_request_applied':payload=applied.has(r.postDataJSON().p_request_id);break;
   case 'list_documents_page':payload={rows:[],total:0,page:1};break;
   case 'documents':{
     const row=fixtures[0]; const doc={id:row.id,company_id:company,doc_type:'PRESUPUESTO',status:'ENVIADO',point_of_sale:7,document_number:810,customer_id:row.customer_id,customer_kind:'GENERAL',customer_name:row.customer_name,issue_date:row.issue_date,valid_until:row.valid_until,total:row.total,subtotal:row.total/1.21,tax_total:row.total-row.total/1.21,discount_total:0,created_at:'2026-12-15T12:00:00Z',created_by:uid,updated_at:'2026-12-15T12:00:00Z',price_list_id:row.price_list_id,customer_tax_id:null,customer_tax_condition:null,delivery_address:null,internal_remito_type:null,service_id:null,technician_id:null,source_document_number_snapshot:null,source_document_id:null,source_document_type:null,external_invoice_number:null,external_invoice_status:null,external_invoice_date:null,origin_document_id:null,payment_terms:null,salesperson:null,notes:null};
     payload=r.headers().accept?.includes('vnd.pgrst.object')?doc:[doc];break;
   }
   case 'user':payload=user;break;
   default:payload=u.pathname.includes('/rpc/')?[]:[];
  }
  return route.fulfill({status:200,headers:h,body:JSON.stringify(payload)});
 });
 return {context,fixtures,requests,writes,setError:value=>{errorMode=value},loseResponse:()=>{loseNext=true}};
}
(async()=>{
 await new Promise(r=>server.listen(4298,'127.0.0.1',r));
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH??'/tmp/chromium',headless:true,args:['--no-sandbox']});
 const results=[];
 for(const [viewport,variant] of Object.entries({desktop:{width:1440,height:900},mobile:{width:390,height:844}})){
  const fixture=await mockContext(browser,variant); const {context,requests,fixtures,writes}=fixture;
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/documents',{waitUntil:'domcontentloaded'});
  await page.getByRole('tab',{name:'Seguimiento'}).waitFor({timeout:12000});await page.getByRole('tab',{name:'Seguimiento'}).click();
  await page.getByRole('heading',{name:'Agenda de presupuestos'}).waitFor({timeout:12000});
  await page.getByRole('button',{name:'Ver seguimiento 0007-00000810'}).click();
  await page.getByLabel('Nota interna').waitFor();
  assert.equal(await page.getByLabel('Nota interna').inputValue(),'Consultar disponibilidad de instalación.');
  await page.screenshot({path:path.join(out,viewport+'-agenda.png'),fullPage:viewport==='desktop'});
  if(viewport==='mobile'){
    await page.evaluate(()=>window.scrollTo(0,0));await page.waitForTimeout(200);
    await page.screenshot({path:path.join(out,'mobile-list.png')});
    await page.getByLabel('Nota interna').scrollIntoViewIfNeeded();await page.waitForTimeout(200);
    await page.screenshot({path:path.join(out,'mobile-detail.png')});
  }
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.getByRole('button',{name:'Preparar WhatsApp'}).click();
  await page.getByRole('dialog').getByText('Preparar mensaje de WhatsApp').waitFor();
  assert.equal(requests.length,0);
  assert.ok((await page.getByRole('link',{name:'Abrir WhatsApp'}).getAttribute('href')).startsWith('https://wa.me/'));
  await page.getByRole('dialog').getByRole('button',{name:'Cerrar',exact:true}).click();
  await page.getByLabel('Nota interna').fill('Seguimiento QA guardado.');
  await page.getByRole('button',{name:'Guardar seguimiento'}).click();
  await page.getByRole('alertdialog').getByRole('button',{name:'Cancelar'}).click();
  assert.equal(requests.length,0);
  await page.getByRole('button',{name:'Guardar seguimiento'}).click();
  await page.getByRole('button',{name:'Confirmar guardado'}).click();
  await page.getByText('Seguimiento guardado',{exact:true}).waitFor();
  assert.equal(fixtures[0].followUp.contact_count,0);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.getByLabel('Nota interna').waitFor();
  assert.equal(await page.getByLabel('Nota interna').inputValue(),'Seguimiento QA guardado.');
  await page.getByRole('button',{name:'Registrar contacto realizado'}).click();
  await page.getByRole('button',{name:'Confirmar contacto'}).waitFor();
  await page.waitForTimeout(250);await page.screenshot({path:path.join(out,viewport+'-confirmation.png')});
  fixture.loseResponse();await page.getByRole('button',{name:'Confirmar contacto'}).click();
  await page.getByRole('button',{name:'Reintentar misma solicitud'}).waitFor();
  await page.getByRole('button',{name:'Reintentar misma solicitud'}).click();
  await page.getByText('Contacto registrado',{exact:true}).waitFor();
  assert.equal(requests[1].p_request_id,requests[2].p_request_id);
  assert.equal(fixtures[0].followUp.contact_count,1);
  await page.getByRole('button',{name:'Registrar contacto realizado'}).click();
  fixture.loseResponse();await page.getByRole('button',{name:'Confirmar contacto'}).click();
  await page.getByRole('button',{name:'Verificar resultado'}).waitFor();
  assert.equal(fixtures[0].followUp.contact_count,2);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'Verificar resultado'}).click();
  await page.getByText('La operación anterior fue registrada. Los datos se volvieron a consultar.').waitFor();
  assert.equal(requests.length,4);
  assert.equal(fixtures[0].followUp.contact_count,2);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.getByLabel('Nota interna').waitFor();
  await page.getByRole('button',{name:'Página siguiente'}).click();
  await page.getByText('11–13 de 13 presupuestos',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  fixture.setError(true);await page.getByRole('button',{name:'Actualizar agenda'}).click();
  await page.getByText('No se pudo cargar la agenda. Verificá el acceso o intentá nuevamente.',{exact:true}).waitFor();
  assert.equal(await page.getByText('Importe pendiente de presupuesto',{exact:true}).count(),0);
  fixture.setError(false);await page.getByRole('button',{name:'Reintentar',exact:true}).click();
  await page.getByLabel('Nota interna').waitFor();
  await page.getByRole('button',{name:'Ver presupuesto y acciones'}).click();
  await page.waitForURL('**/documents?document_id='+id(100));
  await page.getByRole('dialog').waitFor({timeout:12000});
  assert.equal(errors.length,0);
  assert(!writes.some(x=>['issue_document','approve_budget_create_remito','stock_movements','register_cash_sale_from_remito','transition_document_status'].includes(x)));
  results.push({viewport,check:'edit, confirm cancel/save, F5, prepare-only WhatsApp, lose/retry contact idempotency, F5 verify committed receipt, pagination, error/no false zero, document detail URL',requests:requests.length,contact_count:2,errors,globalOverflow:false});await context.close();
 }
 const storageBlocked=await mockContext(browser,{width:1440,height:900});
 await storageBlocked.context.addInitScript(()=>{const original=Storage.prototype.setItem;Storage.prototype.setItem=function(key,value){if(key.startsWith("stock-sur-agenda-pending:"))throw new DOMException("Fixture storage blocked","QuotaExceededError");return original.call(this,key,value);};});
 const blockedPage=await storageBlocked.context.newPage();
 await blockedPage.goto(origin+'/documents/follow-up?presupuesto='+id(100),{waitUntil:'domcontentloaded'});
 await blockedPage.getByRole('button',{name:'Registrar contacto realizado'}).click();
 await blockedPage.getByRole('button',{name:'Confirmar contacto'}).click();
 await blockedPage.getByText('No se registró ninguna operación.',{exact:false}).waitFor();
 assert.equal(storageBlocked.requests.length,0);
 assert.equal(storageBlocked.fixtures[0].followUp.contact_count,0);
 assert.equal(await blockedPage.getByRole('button',{name:'Verificar resultado'}).count(),0);
 results.push({viewport:'desktop',check:'storage blocked — fail closed before any write',requests:0});
 await storageBlocked.context.close();
 const readOnly=await mockContext(browser,{width:1440,height:900},false); const page=await readOnly.context.newPage();
 await page.goto(origin+'/documents/follow-up?presupuesto='+id(100),{waitUntil:'domcontentloaded'});
 await page.getByText('Solo lectura: no tenés permiso de modificación.').waitFor();
 assert.equal(await page.getByLabel('Nota interna').isDisabled(),true);
 assert.equal(await page.getByRole('button',{name:'Registrar contacto realizado'}).count(),0);
 assert.equal(readOnly.requests.length,0);
 await page.screenshot({path:path.join(out,'reader-agenda.png'),fullPage:true});
 results.push({viewport:'desktop',check:'read-only role',requests:0});
 await readOnly.context.close();
 fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(results,null,2));
 console.log(JSON.stringify(results,null,2));await browser.close();server.close();
})().catch(e=>{console.error(e);process.exit(1)});
