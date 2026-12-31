// Synthetic browser QA. Build with VITE_SUPABASE_URL=https://stock-sur-tests.invalid
// and a fixture key. Headless browser uses only localhost and mocked API.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import puppeteer from "puppeteer-core";
const port=4287,origin="http://127.0.0.1:"+port,dist=path.resolve("dist");
const types={".js":"text/javascript",".css":"text/css",".html":"text/html",".svg":"image/svg+xml",".png":"image/png",".woff2":"font/woff2",".json":"application/json",".ico":"image/x-icon",".mjs":"text/javascript"};
const server=http.createServer((req,res)=>{
  let f=path.resolve(dist,"."+new URL(req.url,origin).pathname);
  if(!f.startsWith(dist)||!fs.existsSync(f)||!fs.statSync(f).isFile())f=path.join(dist,"index.html");
  res.setHeader("content-type",types[path.extname(f)]||"application/octet-stream");res.end(fs.readFileSync(f));
});
const company="11111111-1111-4111-8111-111111111111",uid="22222222-2222-4222-8222-222222222222";
const user={id:uid,aud:"authenticated",role:"authenticated",email:"demo@stocksur.test",app_metadata:{provider:"email",providers:["email"]},user_metadata:{},created_at:"2026-12-30T00:00:00Z"};
const exp=Math.floor(Date.now()/1000)+3600,enc=o=>Buffer.from(JSON.stringify(o)).toString("base64url");
const session={access_token:enc({alg:"HS256",typ:"JWT"})+"."+enc({sub:uid,aud:"authenticated",role:"authenticated",exp,iat:exp-3600,email:user.email})+".fake",refresh_token:"fake",expires_at:exp,expires_in:3600,token_type:"bearer",user};
const item1={id:"item-1",company_id:company,name:"Manguera QA",sku:"10001",brand:"QA",model:null,attributes:null,category:"Mangueras",unit:"m",is_active:true};
const item2={id:"item-2",company_id:company,name:"Válvula QA",sku:"10002",brand:"QA",model:null,attributes:null,category:"Válvulas",unit:"un",is_active:false};
const initial={combos:[{id:"combo-1",company_id:company,name:"Kit QA",description:"Descripción preservada",is_active:true,created_at:"2026-12-29T12:00:00Z",updated_at:"2026-12-29T12:00:00Z",created_by:uid}],lines:[{id:"line-1",combo_id:"combo-1",item_id:item1.id,quantity:2,line_order:1,notes:"Nota A",created_at:"2026-12-29T12:00:00Z"},{id:"line-2",combo_id:"combo-1",item_id:item2.id,quantity:3,line_order:2,notes:"Nota B",created_at:"2026-12-29T12:00:00Z"}],comboCount:1,lineCount:2};
async function openFixture(browser,viewer,mobile){
  const context=await browser.createBrowserContext(),page=await context.newPage(),errors=[];
  page.on("pageerror",e=>errors.push(e.message));page.on("requestfailed",req=>{if(req.url().includes("stock-sur-tests.invalid"))console.error("mock request failed",req.method(),req.failure()?.errorText);});
  await page.setViewport(mobile?{width:390,height:844,isMobile:true,hasTouch:true}:{width:1440,height:900});
  if(mobile)await page.emulateMediaFeatures([{name:"prefers-color-scheme",value:"dark"}]);
  await page.evaluateOnNewDocument(s=>{if(!sessionStorage.getItem("fixture-seeded")){localStorage.setItem("sb-stock-sur-tests-auth-token",JSON.stringify(s));sessionStorage.setItem("fixture-seeded","yes");}},session);
  const mock=structuredClone(initial), attempts=[], createAttempts=[], createReceipts=new Map(), requests=[], state={failRead:false,stale:false,loseCreate:false};
  await page.setRequestInterception(true);
  page.on("request",async req=>{
    const u=new URL(req.url());if(u.origin===origin)return req.continue();requests.push(req.method()+" "+u.hostname+u.pathname);
    if(u.hostname!=="stock-sur-tests.invalid")return req.abort();
    const headers={"content-type":"application/json","access-control-allow-origin":"*","access-control-allow-methods":"GET,POST,OPTIONS","access-control-allow-headers":req.headers()["access-control-request-headers"]||"authorization,apikey,content-type,x-client-info,accept,range,prefer","access-control-allow-private-network":"true","content-range":"0-0/0"};
    if(req.method()==="OPTIONS")return req.respond({status:204,headers,body:""});
    const resource=u.pathname.split("/").at(-1),select=u.searchParams.get("select");
    requests.push(resource);let payload=[],status=200;
    switch(resource){
      case "user":payload=user;break;
      case "user_roles":payload=[{role:viewer?"user":"admin"}];break;
      case "company_users":payload=select==="id"?{id:"membership"}:[{id:"membership",company_id:company}];break;
      case "companies":payload=[{id:company,name:"Empresa QA",slug:"qa",status:"ACTIVE"}];break;
      case "company_user_roles":payload=[];break;
      case "company_user_permissions":payload=[{permission_id:"read",effect:"ALLOW"}];break;
      case "permissions":payload=[{id:"read",code:"stock.view"}];break;
      case "company_settings":payload={company_id:company,id:1,app_name:"Stock Sur",legal_name:"Empresa QA",quick_price_floating_enabled:false};break;
      case "items":payload=[item1,item2];break;
      case "get_product_combo_catalog_v2":if(state.failRead){status=503;payload={message:"QA error catálogo"};}else payload=mock;break;
      case "create_product_combo_atomic_v3":{
        const args=JSON.parse(req.postData());createAttempts.push(args);
        const prior=createReceipts.get(args.p_request_id);
        if(prior){assert.deepEqual(args,prior.args);payload=prior.result;break;}
        assert.equal(args.p_cancel_if_missing,false);
        const id="combo-2",result={state:"CREATED",comboId:id};
        createReceipts.set(args.p_request_id,{args,result});
        mock.combos.push({id,company_id:company,name:args.p_name,description:args.p_description,is_active:args.p_is_active,created_at:"2026-12-30T12:00:00Z",updated_at:"2026-12-30T12:00:00Z",created_by:uid});
        mock.lines.push(...args.p_lines.map((line,i)=>({...line,id:"created-line-"+i,combo_id:id,created_at:"2026-12-30T12:00:00Z"})));
        mock.comboCount=mock.combos.length;mock.lineCount=mock.lines.length;
        if(state.loseCreate){state.loseCreate=false;status=503;payload={message:"QA respuesta perdida después del commit"};}else payload=result;
        break;
      }
      case "upsert_product_combo_with_lines_v2":{
        const args=JSON.parse(req.postData());attempts.push(args);
        if(state.stale){mock.combos[0].updated_at="2026-12-30T12:01:00Z";state.stale=false;status=409;payload={code:"40001",message:"El combo cambió. Volvé a cargarlo."};break;}
        assert.equal(args.p_expected_updated_at,mock.combos[0].updated_at);
        assert.deepEqual(args.p_expected_line_ids,["line-1","line-2"]);
        Object.assign(mock.combos[0],{name:args.p_name,description:args.p_description,updated_at:"2026-12-30T12:00:00Z"});
        mock.lines.forEach((row,i)=>Object.assign(row,args.p_lines[i]));
        payload=mock.combos[0].id;break;
      }
      default:payload=u.pathname.includes("/rpc/")?{}:[];
    }
    return req.respond({status,headers,body:JSON.stringify(payload)});
  });
  await page.goto(origin+"/combos",{waitUntil:"domcontentloaded"});try{await page.waitForFunction(()=>document.querySelector("#combo-name")?.value==="Kit QA",{timeout:20000})}catch(e){console.error("fixture",viewer,mobile,await page.evaluate(()=>document.body.innerText),errors,requests);throw e;}
  return {page,context,errors,attempts,createAttempts,createReceipts,state};
}
function button(page,text){return page.evaluateHandle(t=>Array.from(document.querySelectorAll("button")).find(b=>b.textContent.trim()===t),text);}
async function clickText(page,text){const handle=await button(page,text);const element=handle.asElement();assert(element,"Button not found: "+text);await element.click();}
async function change(page,id,value){await page.locator(id).fill(value);assert.equal(await page.$eval(id,e=>e.value),value);}
await new Promise(r=>server.listen(port,"127.0.0.1",r));
const browser=await puppeteer.launch({headless:true,executablePath:process.env.CHROMIUM_PATH,args:["--no-sandbox","--disable-background-networking"]});
try {
  for(const mobile of [false,true]){
    const {page,context,errors,attempts,state}=await openFixture(browser,false,mobile);
    await page.waitForFunction(()=>document.querySelector("#combo-name")&&!document.querySelector("#combo-name").disabled);
    await change(page,"#combo-name","Kit QA renombrado");await clickText(page,"Guardar combo");
    try{await page.waitForFunction(()=>document.querySelector("#combo-name")?.value==="Kit QA renombrado" && !document.querySelector("#combo-name").disabled && !document.body.textContent.includes("Cambios sin guardar"),{timeout:10000});}catch(e){console.error("save debug",attempts,errors,await page.$eval("#combo-name",e=>({value:e.value,disabled:e.disabled})),await page.evaluate(()=>document.body.innerText));throw e;}
    assert.equal(attempts.length,1);assert.equal(attempts[0].p_description,"Descripción preservada");assert.equal(attempts[0].p_lines.length,2);assert.equal(attempts[0].p_lines[1].notes,"Nota B");
    await page.reload({waitUntil:"domcontentloaded"});await page.waitForFunction(()=>document.querySelector("#combo-name")?.value==="Kit QA renombrado");
    assert.equal(await page.evaluate(()=>document.querySelectorAll("[data-combo-mobile-line]").length),mobile?2:0);
    if(mobile){assert(await page.evaluate(()=>Array.from(document.querySelectorAll("[data-combo-mobile-line] button")).every(b=>b.getBoundingClientRect().right<=innerWidth)));}
    if(process.env.QA_SCREENSHOT_DIR){if(mobile)await page.$eval("[data-combo-mobile-line]",e=>e.scrollIntoView({block:"center"}));await page.screenshot({path:path.join(process.env.QA_SCREENSHOT_DIR,mobile?"combo-mobile-clean.png":"combo-pc-clean.png")});}
    state.stale=true;
    await change(page,"#combo-name","Edición en disputa");await clickText(page,"Guardar combo");
    await page.waitForFunction(()=>document.body.textContent.includes("El combo fue modificado"));
    assert.equal(await page.$eval("#combo-name",e=>e.value),"Edición en disputa");assert.equal(await page.$eval("#combo-name",e=>e.disabled),true);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),true);
    if(process.env.QA_SCREENSHOT_DIR) await page.screenshot({path:path.join(process.env.QA_SCREENSHOT_DIR,mobile?"combo-mobile.png":"combo-pc.png")});
    assert.deepEqual(errors,[]);await context.close();
    const viewer=await openFixture(browser,true,mobile);
    assert.equal(await viewer.page.$eval("#combo-name",e=>e.disabled),true);
    assert.equal(await viewer.page.evaluate(()=>Array.from(document.querySelectorAll("button")).some(b=>["Nuevo combo","Guardar combo","Desactivar","Activar"].includes(b.textContent.trim()))),false);
    assert.deepEqual(viewer.errors,[]);await viewer.context.close();
    const creation=await openFixture(browser,false,mobile), cp=creation.page;
    creation.state.loseCreate=true;
    await clickText(cp,"Nuevo combo");
    await cp.waitForFunction(()=>document.querySelector("#combo-name")?.value==="");
    await change(cp,"#combo-name","Kit nuevo QA");
    await change(cp,"#combo-description","Descripción nueva");
    await cp.locator('input[aria-label="Buscar productos del combo"]').fill("Manguera QA");
    await cp.waitForFunction(()=>Array.from(document.querySelectorAll("button")).some(b=>b.textContent.trim()==="Agregar"&&!b.disabled));
    await clickText(cp,"Agregar");await clickText(cp,"Guardar combo");
    await cp.waitForFunction(()=>Array.from(document.querySelectorAll("button")).some(b=>b.textContent.trim()==="Verificar / reintentar"&&!b.disabled));
    assert.equal(creation.createAttempts.length,1);assert.equal(creation.createReceipts.size,1);
    assert.equal(await cp.$eval("#combo-name",e=>e.disabled),true);
    await cp.reload({waitUntil:"domcontentloaded"});
    await cp.waitForFunction(()=>document.querySelector("#combo-name")?.value==="Kit nuevo QA"&&document.querySelector("#combo-name").disabled);
    await clickText(cp,"Verificar / reintentar");
    await cp.waitForFunction(()=>document.querySelector("#combo-name")?.value==="Kit nuevo QA"&&!document.querySelector("#combo-name").disabled&&!Array.from(document.querySelectorAll("button")).some(b=>b.textContent.trim()==="Verificar / reintentar"));
    assert.equal(creation.createAttempts.length,2);assert.deepEqual(creation.createAttempts[0],creation.createAttempts[1]);
    assert.equal(creation.createReceipts.size,1);assert.equal(await cp.evaluate(()=>localStorage.getItem("stock-sur.combo-create.v1:"+"11111111-1111-4111-8111-111111111111"+":"+"22222222-2222-4222-8222-222222222222")),null);
    assert.deepEqual(creation.errors,[]);await creation.context.close();
    console.log("PASS",mobile?"mobile":"desktop","creation lost response recovered across F5 with same UUID, one committed combo");
    console.log("PASS",mobile?"mobile":"desktop","rename preserved all details, F5 persisted, stale edit blocked with draft retained, read-only role, no overflow/page error");
  }
} finally {await browser.close();server.close();}
