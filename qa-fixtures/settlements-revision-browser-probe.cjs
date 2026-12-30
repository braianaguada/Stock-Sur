// Synthetic browser-only regression; all non-local requests are intercepted.
// Build with VITE_SUPABASE_URL=https://stock-sur-tests.invalid and fixture key.
// CHROMIUM_PATH + PLAYWRIGHT_PACKAGE must point to local installations.
const { chromium } = require(process.env.PLAYWRIGHT_PACKAGE || "playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const { randomUUID } = require("node:crypto");
const dist = path.resolve("dist");
const mime = { ".js":"text/javascript", ".css":"text/css", ".html":"text/html", ".svg":"image/svg+xml", ".png":"image/png", ".woff2":"font/woff2", ".json":"application/json", ".ico":"image/x-icon" };
const server = http.createServer((req,res) => {
  let file = path.resolve(dist,"."+new URL(req.url,"http://localhost").pathname);
  if (!file.startsWith(dist+path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) file=path.join(dist,"index.html");
  res.setHeader("content-type",mime[path.extname(file)]||"application/octet-stream");res.end(fs.readFileSync(file));
});
const origin="http://127.0.0.1:4288";
const company="11111111-1111-4111-8111-111111111111",uid="22222222-2222-4222-8222-222222222222";
const user={id:uid,aud:"authenticated",role:"authenticated",email:"demo@stocksur.test",app_metadata:{provider:"email",providers:["email"]},user_metadata:{},created_at:"2026-12-28T00:00:00Z"};
const exp=Math.floor(Date.now()/1000)+3600,enc=o=>Buffer.from(JSON.stringify(o)).toString("base64url");
const session={access_token:enc({alg:"HS256",typ:"JWT"})+"."+enc({sub:uid,aud:"authenticated",role:"authenticated",exp,iat:exp-3600,email:user.email})+".fake",refresh_token:"fake",expires_at:exp,expires_in:3600,token_type:"bearer",user};
const permissions=["settlements.view","settlements.create","settlements.edit","settlements.submit","settlements.receive","settlements.cancel"];
const variants={desktop:{width:1440,height:900},mobile:{width:390,height:844,isMobile:true,hasTouch:true}};
const stamp="2026-12-30T18:00:00Z";
function totals(snapshot) {
  const incomeCash=snapshot.incomeLines.reduce((a,l)=>a+l.cash_amount,0),incomeOther=snapshot.incomeLines.reduce((a,l)=>a+l.other_amount,0);
  const expenseCash=snapshot.expenseLines.reduce((a,l)=>a+l.cash_amount,0),expenseOther=snapshot.expenseLines.reduce((a,l)=>a+l.other_amount,0);
  return {income_cash_total:incomeCash,income_other_total:incomeOther,income_total:incomeCash+incomeOther,expense_cash_total:expenseCash,expense_other_total:expenseOther,expense_total:expenseCash+expenseOther,settlement_total:incomeCash+incomeOther-expenseCash-expenseOther};
}
(async()=>{
 await new Promise(r=>server.listen(4288,"127.0.0.1",r));
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:["--no-sandbox","--disable-gpu","--disable-background-networking"]});
 try {
  const results=[];
  for(const [name,variant] of Object.entries(variants)){
    let snapshot=null,creates=0,saves=0,transitions=0,lostCreate=true,lostSave=true,unexpected=[],errors=[],popups=0;
    const context=await browser.newContext({viewport:{width:variant.width,height:variant.height},isMobile:!!variant.isMobile,hasTouch:!!variant.hasTouch});
    await context.addInitScript(s=>{if(!sessionStorage.getItem("ux-qa-seeded")){localStorage.setItem("sb-stock-sur-tests-auth-token",JSON.stringify(s));sessionStorage.setItem("ux-qa-seeded","yes")}},session);
    await context.route("**/*",async route=>{
      const r=route.request(),u=new URL(r.url());
      if(u.hostname==="127.0.0.1")return route.continue();
      if(u.hostname!=="stock-sur-tests.invalid")return route.abort();
      const h={"content-type":"application/json","access-control-allow-origin":"*","access-control-allow-methods":"GET,POST,OPTIONS","access-control-expose-headers":"content-range","access-control-allow-headers":"authorization,apikey,content-type,x-client-info,accept,range,prefer","content-range":"0-0/0"};
      const answer=(payload,status=200)=>route.fulfill({status,headers:h,body:JSON.stringify(payload)});
      if(r.method()==="OPTIONS")return route.fulfill({status:204,headers:h,body:""});
      const resource=u.pathname.split("/").at(-1);
      switch(resource){
        case "user_roles": return answer([{role:"user"}]);
        case "company_users": return answer(u.searchParams.get("select")==="id"?{id:"qa-member"}:[{id:"qa-member",company_id:company}]);
        case "companies":return answer([{id:company,name:"Empresa Demo",slug:"empresa-demo",status:"ACTIVE"}]);
        case "company_settings":return answer({company_id:company,id:1,app_name:"Stock Sur",legal_name:"Empresa Demo",logo_url:null,quick_price_floating_enabled:false,primary_color:"#2353a6",secondary_color:"#c62828",accent_color:"#eef3fb"});
        case "company_user_roles":return answer([]);
        case "company_user_permissions":return answer(permissions.map(code=>({permission_id:code,effect:"ALLOW"})));
        case "permissions":return answer(permissions.map(code=>({id:code,code})));
        case "profiles":return answer({full_name:"QA responsable"});
        case "user":return answer(user);
        case "list_settlement_history_v2":return answer({rows:snapshot?[{...snapshot.settlement,totals:totals(snapshot)}]:[],total:snapshot?1:0});
        case "get_settlement_snapshot_v2":return snapshot?answer(snapshot):answer({message:"Rendicion no encontrada"},404);
        case "settlements":
          if(r.method()!=="POST"){unexpected.push(resource+":"+r.method());return answer({message:"unexpected"},403)}
          creates++;
          {const a=r.postDataJSON();snapshot={settlement:{...a,settlement_date:"2026-12-30",period_from:null,period_to:null,settlement_number:null,status:"DRAFT",received_by_name:null,received_at:null,notes:null,created_at:stamp,updated_at:stamp},incomeLines:[],expenseLines:[],revision:"r1"};}
          if(lostCreate){lostCreate=false;return answer({message:"respuesta perdida"},503)}
          return answer(snapshot.settlement);
        case "save_settlement_draft_v2":
          saves++;
          {const a=r.postDataJSON();assert.equal(a.p_revision,snapshot.revision);assert.equal(a.p_company_id,company);
            const lines=values=>values.map((l,i)=>({...l,id:l.id||randomUUID(),company_id:company,settlement_id:snapshot.settlement.id,display_order:i+1}));
            snapshot={settlement:{...snapshot.settlement,...a.p_header},incomeLines:lines(a.p_income_lines),expenseLines:lines(a.p_expense_lines),revision:"saved-"+saves};}
          if(lostSave){lostSave=false;return answer({message:"respuesta perdida"},503)}
          return answer(snapshot);
        case "transition_settlement_v2":
          transitions++;
          {const a=r.postDataJSON();assert.equal(a.p_revision,snapshot.revision);
            const status=a.p_action==="submit"?"SUBMITTED":a.p_action==="receive"?"RECEIVED":"CANCELLED";
            snapshot={...snapshot,settlement:{...snapshot.settlement,status,settlement_number:1,received_by_name:a.p_received_by_name,received_at:a.p_action==="receive"?stamp:null},revision:"transition-"+transitions};}
          return answer(snapshot);
        default:
          if(u.pathname.includes("/rpc/")&&/^(get_|list_|search_|operational_)/.test(resource))return answer({});
          if(r.method()==="GET")return answer([]);
          unexpected.push(resource);return answer({message:"unexpected write"},403);
      }
    });
    const page=await context.newPage();page.on("pageerror",e=>errors.push(e.message));page.on("popup",()=>popups++);
    await page.goto(origin+"/settlements",{waitUntil:"domcontentloaded"});
    await page.getByText("No hay rendiciones en esta página.",{exact:true}).waitFor({timeout:15000});
    await page.reload({waitUntil:"domcontentloaded"});
    await page.getByText("No hay rendiciones en esta página.",{exact:true}).waitFor({timeout:15000});
    assert.equal(creates,0);
    await page.getByRole("button",{name:"Nueva rendición"}).click();
    await page.getByRole("button",{name:"Nuevo egreso"}).waitFor({timeout:15000});
    assert.equal(creates,1);
    await page.getByRole("button",{name:"Nuevo egreso"}).click();
    await page.getByLabel("Detalle egreso").fill("Gasto QA");
    await page.getByLabel("Efectivo egreso").fill("-100");
    await page.getByRole("button",{name:"Agregar egreso"}).click();
    assert.equal(saves,0);
    await page.getByLabel("Efectivo egreso").fill("1.234,56");
    await page.getByLabel("Otros medios egreso").fill("12,50");
    await page.getByRole("button",{name:"Agregar egreso"}).click();
    await page.getByText("Gasto QA",{exact:true}).waitFor();
    await page.waitForFunction(()=>!document.body.innerText.includes("Guardando cambios...")&&!document.body.innerText.includes("Cambios pendientes de guardar"),{},{timeout:15000});
    assert.equal(saves,1);assert.equal(snapshot.expenseLines[0].cash_amount,1234.56);assert.equal(snapshot.expenseLines[0].other_amount,12.5);
    await page.reload({waitUntil:"domcontentloaded"});await page.getByText("Gasto QA",{exact:true}).waitFor({timeout:12000});
    await page.getByRole("button",{name:"Imprimir",exact:true}).click();
    await page.getByRole("button",{name:"Abrir impresión"}).click();
    const preview=page.getByRole("dialog",{name:"Vista previa de rendición"});await preview.waitFor();
    const frame=page.frameLocator('iframe[title="Rendición lista para imprimir"]');
    await frame.getByText("Gasto QA",{exact:true}).waitFor();
    const html=await page.locator('iframe[title="Rendición lista para imprimir"]').getAttribute("srcdoc");
    assert(html.includes("Otros medios"));assert(html.includes("QA responsable"));assert(html.includes("1.247,06"));
    await page.evaluate(()=>{window.__qaPrintCalls=0;document.querySelector("iframe[title='Rendición lista para imprimir']").contentWindow.print=()=>{window.__qaPrintCalls++}});
    await preview.getByRole("button",{name:"Imprimir / Guardar PDF"}).click();
    assert.equal(await page.evaluate(()=>window.__qaPrintCalls),1);assert.equal(popups,0);
    await preview.getByRole("button",{name:"Cerrar",exact:true}).last().click();
    const printable=await context.newPage();await printable.setContent(html,{waitUntil:"load"});
    const pdf=await printable.pdf({preferCSSPageSize:true,printBackground:true});const pdfText=pdf.toString("latin1");
    assert.match(pdfText,/\/MediaBox\s*\[\s*0\s+0\s+84[01](?:\.\d+)?\s+59[45](?:\.\d+)?\s*\]/);
    const pages=(pdfText.match(/\/Type\s*\/Page\b/g)||[]).length;assert.equal(pages,1);await printable.close();
    await page.getByRole("button",{name:"Presentar",exact:true}).click();
    await page.getByRole("dialog",{name:"Presentar rendición"}).getByRole("button",{name:"Confirmar"}).click();
    await page.getByRole("button",{name:"Recibir",exact:true}).waitFor();
    assert.equal(await page.getByRole("button",{name:"Nuevo egreso"}).count(),0);
    await page.getByRole("button",{name:"Recibir",exact:true}).click();
    await page.getByRole("dialog",{name:"Recibir rendición"}).getByRole("button",{name:"Confirmar"}).click();
    await page.getByText(/Recibido por QA responsable/).waitFor();
    assert.equal(transitions,2);assert.equal(snapshot.settlement.status,"RECEIVED");
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
    results.push({name,creates,saves,transitions,pages,popups,errors});
    await context.close();
  }
  console.log(JSON.stringify(results));
 }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);server.close();process.exitCode=1});
