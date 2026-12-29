const {launch}=require('puppeteer-core');const fs=require('fs');const http=require('http');const path=require('path');const assert=require('node:assert/strict');
const dist=path.resolve('dist'),out=path.resolve('qa-fixtures/customer-workspace-captures');fs.mkdirSync(out,{recursive:true});
const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.json':'application/json','.ico':'image/x-icon'};
const server=http.createServer((req,res)=>{let f=path.resolve(dist,'.'+new URL(req.url,'http://localhost').pathname);if(!f.startsWith(dist)||!fs.existsSync(f)||!fs.statSync(f).isFile())f=path.join(dist,'index.html');res.setHeader('content-type',types[path.extname(f)]||'application/octet-stream');res.end(fs.readFileSync(f));});
const company='11111111-1111-4111-8111-111111111111',uid='22222222-2222-4222-8222-222222222222',cid='33333333-3333-4333-8333-333333333333';
const exp=Math.floor(Date.now()/1000)+3600,enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const user={id:uid,aud:'authenticated',role:'authenticated',email:'fixture@stocksur.test',app_metadata:{provider:'email',providers:['email']},user_metadata:{},created_at:'2026-12-28T00:00:00Z'};
const session={access_token:enc({alg:'HS256',typ:'JWT'})+'.'+enc({sub:uid,aud:'authenticated',role:'authenticated',exp,iat:exp-3600,email:user.email})+'.fake',refresh_token:'fake',expires_at:exp,expires_in:3600,token_type:'bearer',user};
const customer={id:cid,company_id:company,name:'Clima Patagonia SRL',cuit:'30-00000000-0',email:'compras@ejemplo.test',phone:'299 555 0182',is_occasional:false,account_due_days:15,archived_at:null,account_balance:440000,fiscal_profile:null};
const demoNames=['Frío del Valle','Servicios Andinos','Refrigeración del Sur','Metalúrgica Lago','Clima Neuquén'];
const customers=[customer,...demoNames.map((name,i)=>({...customer,id:'33333333-3333-4333-8333-'+String(i+9).padStart(12,'0'),name,phone:'299 555 01'+String(i+10),account_balance:i%2===0?0:185000,account_due_days:i%2===0?0:30}))];
const docs=[{id:'44444444-4444-4444-8444-444444444401',doc_type:'PRESUPUESTO',point_of_sale:7,document_number:623,issue_date:'2026-12-28',status:'ENVIADO',total:480000,payment_terms:'15 días'},{id:'44444444-4444-4444-8444-444444444402',doc_type:'REMITO',point_of_sale:7,document_number:592,issue_date:'2026-12-23',status:'EMITIDO',total:300000,payment_terms:'15 días'},{id:'44444444-4444-4444-8444-444444444403',doc_type:'REMITO',point_of_sale:7,document_number:521,issue_date:'2026-12-08',status:'EMITIDO',total:260000,payment_terms:'15 días'}];
const ledger=[
{id:'entry-3',customer_id:cid,customer_name:customer.name,business_date:'2026-12-23',created_at:'2026-12-23T12:00:00Z',due_date:'2027-01-07',due_kind:'confirmed',reference:'Remito 0007-00000592',description:'Materiales entregados',origin_type:'DOCUMENT',entry_type:'DEBIT',origin_label:'Documento',amount:300000,debit:300000,credit:0,running_balance:440000,outstanding:300000,status:'pending',document:docs[1]},
{id:'entry-2',customer_id:cid,customer_name:customer.name,business_date:'2026-12-20',created_at:'2026-12-20T12:00:00Z',due_date:null,reference:'Cobro manual',description:'Cobro de cuenta corriente',origin_type:'MANUAL',entry_type:'CREDIT',origin_label:'Manual',amount:120000,debit:0,credit:120000,running_balance:140000,outstanding:0,status:'payment'},
{id:'entry-1',customer_id:cid,customer_name:customer.name,business_date:'2026-12-08',created_at:'2026-12-08T12:00:00Z',due_date:'2026-12-23',due_kind:'confirmed',reference:'Remito 0007-00000521',description:'Venta cuenta corriente',origin_type:'DOCUMENT',entry_type:'DEBIT',origin_label:'Documento',amount:260000,debit:260000,credit:0,running_balance:260000,outstanding:140000,status:'overdue',document:docs[2]}];
const summary={balance:440000,overdueDebt:140000,notDueDebt:300000,estimatedDebt:0,periodPayments:120000,movementsCount:3};
const alertGroups=[
{key:'stock-negative',count:1,cases:[{id:'neg',label:'Caño de cobre 3/8',detail:'-3 de existencia',href:'/stock?tab=current&itemId=demo'}]},
{key:'stock-low',count:1,cases:[{id:'low',label:'Válvula de servicio',detail:'2 de existencia',href:'/stock?tab=current&itemId=demo2'}]},
{key:'missing-cost',count:1,cases:[{id:'cost',label:'Conector 1/4',detail:'Costo base sin definir',href:'/price-lists?tab=base&itemId=demo3'}]},
{key:'pending-prices',count:1,cases:[{id:'price',label:'Compresor',detail:'Consumidor final',href:'/price-lists?tab=lists&listId=demo4'}]},
{key:'pending-receipts',count:1,cases:[{id:'cash',label:'Venta de caja',detail:'2026-12-20',href:'/cash?date=2026-12-20&status=PENDIENTE_COMPROBANTE'}]},
{key:'overdue-confirmed',count:1,cases:[{id:'entry-1',label:customer.name,detail:'Remito 0007-00000521 · vence 2026-12-23',href:'/customer-account?status=overdue&customerId='+cid}]}];
const permissions=['customers.view','customers.create','customers.edit','documents.view','stock.view','cash.view','price_lists.view'];
const origin='http://127.0.0.1:4217';
(async()=>{
 await new Promise(r=>server.listen(4217,'127.0.0.1',r));
 const browser=await launch({executablePath:'/tmp/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 const results=[];
 for(const [label,viewport] of Object.entries({desktop:{width:1440,height:900},mobile:{width:390,height:844,isMobile:true,hasTouch:true}})){
   const page=await browser.newPage();await page.setViewport(viewport);let errors=[],rpc=[],failNext=false;
   page.on('pageerror',e=>errors.push(e.message));
   await page.evaluateOnNewDocument(s=>{if(!sessionStorage.getItem('qa-seeded')){localStorage.setItem('sb-stock-sur-tests-auth-token',JSON.stringify(s));sessionStorage.setItem('qa-seeded','yes');}},session);
   await page.setRequestInterception(true);
   page.on('requestfailed',r=>console.error('failed',r.url(),r.failure()?.errorText));page.on('console',m=>{if(m.type()==='error')console.error(m.text())});
   page.on('request',async r=>{
    const u=new URL(r.url());if(u.hostname==='127.0.0.1')return r.continue();
    if(u.hostname!=='stock-sur-tests.invalid')return r.abort();
    const h={'content-type':'application/json','access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':r.headers()['access-control-request-headers']||'authorization,apikey,content-type,x-client-info,accept,range,prefer,x-supabase-api-version','access-control-expose-headers':'content-range','content-range':'0-0/0'};
    if(r.method()==='OPTIONS')return r.respond({status:204,headers:h,body:''});
    let payload=[],resource=u.pathname.split('/').at(-1);console.log(resource,r.method());const sel=u.searchParams.get('select');
    let args={};try{args=JSON.parse(r.postData()||'{}')}catch{}
    if(u.pathname.includes('/rpc/'))rpc.push({resource,args});
    switch(resource){
     case 'user_roles':payload=[{role:'admin'}];break;
     case 'company_users':payload=sel==='id'?{id:'member-1'}:[{id:'member-1',company_id:company}];break;
     case 'companies':payload=[{id:company,name:'Alpataco Refrigeración · QA ficticio',slug:'demo',status:'ACTIVE'}];break;
     case 'company_user_roles':payload=[{role_id:'admin-role'}];break;
     case 'roles':payload=[{id:'admin-role',code:'admin'}];break;
     case 'role_permissions':payload=permissions.map(p=>({role_id:'admin-role',permission_id:p}));break;
     case 'permissions':payload=permissions.map(p=>({id:p,code:p}));break;
     case 'company_settings':payload={company_id:company,id:1,app_name:'Stock Sur',legal_name:'Empresa ficticia',logo_url:null,primary_color:'#2353a6',secondary_color:'#2353a6',accent_color:'#eef3fb',quick_price_floating_enabled:false};break;
     case 'customer_workspace_page':{if(failNext){failNext=false;return r.respond({status:503,headers:h,body:JSON.stringify({message:'Fixture error'})});}const data=customers.filter(c=>c.name.toLowerCase().includes((args.p_search||'').toLowerCase()));payload={rows:data.slice((args.p_page-1)*args.p_page_size,args.p_page*args.p_page_size),total:data.length,summary:{active:248,archived:3,debtors:18,receivable:2480000}};break;}
     case 'customers':payload=(r.headers().accept||'').includes('vnd.pgrst.object')?customer:customers;break;
     case 'documents':payload=docs;h['content-range']='0-2/3';break;
     case 'customer_account_statement_page':{const rows=args.p_status==='overdue'?ledger.filter(e=>e.status==='overdue'):ledger;payload={rows,total:rows.length,summary,filteredSummary:{debit:560000,credit:120000,outstanding:440000}};break;}
     case 'operational_workspace_alerts':payload=alertGroups;break;
     case 'get_dashboard_operational_overview':payload={actions:[],metrics:{},capabilities:{cash:true,stock:true,customers:true}};break;
     case 'get_dashboard_business_insights':payload={};break;
     case 'get_dashboard_timeseries':payload={metricVersion:2,buckets:[],paymentMethods:[]};break;
     case 'get_dashboard_period_product_insights':payload={metricVersion:2,products:[],totals:{},topItems:[]};break;
     case 'user':payload=user;break;
     default:payload=u.pathname.includes('/rpc/')?{}:[];
    }
    return r.respond({status:200,headers:h,body:JSON.stringify(payload)});
   });
   const wait=async(text)=>{try{await page.waitForFunction(t=>document.body.innerText.includes(t),{timeout:12000},text)}catch(e){console.error("BODY",await page.evaluate(()=>document.body.innerText), "RPC",rpc,"ERRORS",errors);await page.screenshot({path:"/tmp/customer-browser-error.png",fullPage:true});throw e}};
   await page.goto(origin+'/customers',{waitUntil:'domcontentloaded'});await wait('Clima Patagonia SRL');
   await page.screenshot({path:path.join(out,label+'-clientes.png'),fullPage:true});
   const search=await page.$('input[aria-label="Buscar clientes"]');await search.type('Patagonia',{delay:25});await page.waitForFunction(()=>location.search.includes('Patagonia'),{timeout:10000});
   await page.reload({waitUntil:'domcontentloaded'});await wait('Clima Patagonia SRL');
   assert.equal(await page.$eval('input[aria-label="Buscar clientes"]',e=>e.value),'Patagonia');
   assert(rpc.some(x=>x.resource==='customer_workspace_page'&&x.args.p_search==='Patagonia'));
   await page.goto(origin+'/customers?customerId='+cid,{waitUntil:'domcontentloaded'});await wait('Presupuesto 0007-00000623');
   await page.screenshot({path:path.join(out,label+'-ficha.png'),fullPage:true});
   await page.goto(origin+'/customer-account?customerId='+cid+'&status=overdue',{waitUntil:'domcontentloaded'});await wait('Vencido confirmado');
   await page.reload({waitUntil:'domcontentloaded'});await wait('Remito 0007-00000521');
   assert(rpc.some(x=>x.resource==='customer_account_statement_page'&&x.args.p_status==='overdue'));
   await page.goto(origin+'/customer-account?customerId='+cid,{waitUntil:'domcontentloaded'});await wait('Cobro manual');
   await page.screenshot({path:path.join(out,label+'-cuenta.png'),fullPage:true});
   const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth);
   assert(!overflow,label+' horizontal overflow');assert.equal(errors.length,0);
   const alert=await page.$('button[aria-label^="Alertas operativas"]');await alert.click();await wait('Existencias negativas');await new Promise(r=>setTimeout(r,220));
   await page.screenshot({path:path.join(out,label+'-alertas.png'),fullPage:true});
   assert(await page.$('a[href*="status=PENDIENTE_COMPROBANTE"]'));
   results.push({viewport:label,customerSearchReload:true,accountFilterReload:true,alertLink:true,horizontalOverflow:overflow,pageErrors:errors});
   await page.close();
 }
 fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(results,null,2));console.log(JSON.stringify(results));await browser.close();server.close();
})().catch(e=>{console.error(e);process.exit(1)});
