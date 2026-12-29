const {chromium} = require("playwright");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const assert = require("node:assert/strict");
const dist = path.resolve("dist"), out = path.resolve("../purchase-receipt-captures");
fs.mkdirSync(out,{recursive:true});
const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.json':'application/json','.ico':'image/x-icon'};
const server=http.createServer((req,res)=>{let f=path.resolve(dist,'.'+new URL(req.url,'http://localhost').pathname);if(!f.startsWith(dist)||!fs.existsSync(f)||!fs.statSync(f).isFile())f=path.join(dist,'index.html');res.setHeader('content-type',types[path.extname(f)]||'application/octet-stream');res.end(fs.readFileSync(f));});
const origin="http://127.0.0.1:4397";
const company="11111111-1111-4111-8111-111111111111",uid="22222222-2222-4222-8222-222222222222",orderId="33333333-3333-4333-8333-333333333333";
const user={id:uid,aud:'authenticated',role:'authenticated',email:'demo@stocksur.test',app_metadata:{provider:'email',providers:['email']},user_metadata:{},created_at:'2026-12-28T00:00:00Z'};
const exp=Math.floor(Date.now()/1000)+3600,enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const session={access_token:enc({alg:'HS256',typ:'JWT'})+'.'+enc({sub:uid,aud:'authenticated',role:'authenticated',exp,iat:exp-3600,email:user.email})+'.fake',refresh_token:'fake',expires_at:exp,expires_in:3600,token_type:'bearer',user};
const id=n=>"30000000-0000-4000-8000-"+String(n).padStart(12,"0");
const item={id:id(1),sku:"11001",name:"Caño de cobre 3/8",unit:"m"};
const item2={id:id(2),sku:"11002",name:"Filtro secador 1/4",unit:"un"};
const baseOrder={id:orderId,company_id:company,supplier_id:id(50),source_catalog_version_id:id(5),order_number:104,status:"SENT",receipt_status:"NONE",supplier_name_snapshot:"Refrigeración Austral (demo)",notes:"Entrega en depósito",vat_rate_snapshot:21,freight_rate_snapshot:10,totals_by_currency:{ARS:180000,USD:80},created_at:"2026-12-28T12:00:00Z",updated_at:"2026-12-28T12:00:00Z",created_by:uid};
const line=(n,name,code,qty,unitCost,currency,pack)=>({id:id(n),company_id:company,purchase_order_id:orderId,source_catalog_line_id:id(n+10),line_order:n,product_name_snapshot:name,raw_description_snapshot:name,supplier_code_snapshot:code,quantity:qty,received_quantity:0,currency,unit_cost:unitCost,line_total:qty*unitCost,presentation_raw_snapshot:pack,created_at:baseOrder.created_at});
async function context(browser,viewport,viewer=false,legacy=false){
  const ctx=await browser.newContext({viewport,locale:"es-AR",reducedMotion:"reduce",hasTouch:viewport.width<500,isMobile:viewport.width<500});
  let order={...baseOrder},lines=[line(11,"Caño de cobre 3/8","CT-038",12,15000,"ARS","Rollo por 2 m"),line(12,"Filtro secador 1/4","FS-14",8,10,"USD","Unidad")],receipts=[],history=[],requests=[],lost=false,commitLost=false,otherWrites=[];
  await ctx.addInitScript(s=>{if(!sessionStorage.getItem("purchase-qa-seeded")){localStorage.setItem('sb-stock-sur-tests-auth-token',JSON.stringify(s));sessionStorage.setItem("purchase-qa-seeded","yes")}},session);
  await ctx.route("**/*",async route=>{
    const r=route.request(),u=new URL(r.url()); if(u.hostname==="127.0.0.1")return route.continue(); if(u.hostname!=="stock-sur-tests.invalid")return route.abort();
    const headers={'content-type':'application/json','access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'authorization,apikey,content-type,x-client-info,accept,range,prefer','content-range':'0-0/0'};
    if(r.method()==="OPTIONS")return route.fulfill({status:204,headers,body:""});
    const resource=u.pathname.split("/").at(-1),select=u.searchParams.get("select");let payload=[];
    switch(resource){
      case "user_roles": payload=viewer?[{role:"user"}]:[{role:"admin"}];break;
      case "company_users": payload=select==="id"?{id:"member-1"}:[{id:"member-1",company_id:company}];break;
      case "companies": payload=[{id:company,name:"Stock Sur Demo",slug:"demo",status:"ACTIVE"}];break;
      case "company_user_permissions": payload=viewer?[{permission_id:"view",effect:"ALLOW"},{permission_id:"stock",effect:"ALLOW"}]:[];break;
      case "permissions": payload=[{id:"view",code:"suppliers.view"},{id:"stock",code:"stock.view"}];break;
      case "company_settings":payload={company_id:company,id:1,app_name:"Stock Sur",legal_name:"Stock Sur Demo",logo_url:null,quick_price_floating_enabled:true,primary_color:"#2353a6",secondary_color:"#c62828",accent_color:"#eef3fb"};break;
      case "user":payload=user;break;
      case "suppliers":payload=[{id:id(50),company_id:company,name:baseOrder.supplier_name_snapshot,is_active:true}];break;
      case "list_purchase_cost_candidates":payload={total:0,rows:[]};break;
      case "supplier_purchase_orders":payload=[order,{...baseOrder,id:id(8),status:"DRAFT",order_number:105,supplier_name_snapshot:"Insumos Patagónicos (demo)"},{...baseOrder,id:id(9),receipt_status:"COMPLETE",order_number:103,supplier_name_snapshot:"Equipos del Sur (demo)"}];break;
      case "supplier_purchase_order_lines":payload=lines;break;
      case "purchase_order_receipts":payload=receipts;break;
      case "purchase_order_receipt_lines":payload=history;break;
      case "search_items":payload=r.postDataJSON().p_query.includes("11002")?[item2]:[item];break;
      case "register_purchase_order_receipt":{
        const args=r.postDataJSON();requests.push(args);
        assert.equal(args.p_company_id,company);assert.equal(args.p_order_id,orderId);
        if(lost){lost=false;return route.fulfill({status:503,headers,body:JSON.stringify({message:"Respuesta perdida fixture"})});}
        const prior=receipts.find(receipt=>receipt.request_id===args.p_request_id);
        if(prior){payload=prior;break;}
        payload={id:id(100+receipts.length),request_id:args.p_request_id,received_at:"2026-12-29T15:40:00Z",received_by:uid,reference:args.p_reference};
        receipts.push(payload);
        for(const [index,l] of args.p_lines.entries()){
          const mapped=l.item_id===item.id?item:item2;
          lines=lines.map(row=>row.id===l.order_line_id?{...row,received_quantity:row.received_quantity+l.quantity}:row);
          history.push({...l,id:id(200+history.length+index),receipt_id:payload.id,item_name_snapshot:mapped.name,item_sku_snapshot:mapped.sku,stock_unit_snapshot:mapped.unit,stock_quantity:l.quantity*l.conversion_factor,unit_cost_ars:l.net_cost_per_order_unit*l.exchange_rate/l.conversion_factor,movement_id:id(300+history.length)});
        }
        order={...order,receipt_status:lines.every(l=>l.quantity===l.received_quantity)?"COMPLETE":"PARTIAL"};
        if(commitLost){commitLost=false;return route.fulfill({status:503,headers,body:JSON.stringify({message:"Respuesta perdida después del commit fixture"})});}
        break;
      }
      case "close_purchase_order_remainder":order={...order,receipt_status:"CLOSED",receipt_close_reason:r.postDataJSON().p_reason,receipt_closed_at:"2026-12-29T15:41:00Z"};payload=order;break;
      default:payload=u.pathname.includes("/rpc/")?{}:[];
    }
    if(legacy && resource==="supplier_purchase_orders")payload=payload.map(({receipt_status,...row})=>row);
    if(legacy && resource==="supplier_purchase_order_lines")payload=payload.map(({received_quantity,...row})=>row);
    if(r.method()!=="GET" && !["register_purchase_order_receipt","close_purchase_order_remainder","search_items"].includes(resource))otherWrites.push(resource);
    return route.fulfill({status:200,headers,body:JSON.stringify(payload)});
  });
  return {ctx,requests,receipts,otherWrites,getReceipts:()=>receipts,lose:()=>{lost=true},commitLose:()=>{commitLost=true}};
}
(async()=>{
  await new Promise(r=>server.listen(4397,"127.0.0.1",r));
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
  const results=[];
  try{
    for(const [name,viewport] of Object.entries({desktop:{width:1440,height:900},mobile:{width:390,height:844}})){
      const f=await context(browser,viewport),page=await f.ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));
      await page.goto(origin+"/purchase-orders",{waitUntil:"domcontentloaded"});
      await page.getByRole("heading",{name:"Órdenes de compra",exact:true}).waitFor({timeout:20000});
      await page.getByRole("button",{name:"Ver orden #104"}).waitFor();
      // Workspace filters use the complete fetched order set. F5 preserves a scoped stage preference.
      const search=page.getByRole("textbox",{name:"Buscar órdenes de compra"});
      await search.fill("OC #999");
      await page.getByText("0 de 3 órdenes",{exact:true}).waitFor();
      await search.fill("OC #104");
      await page.getByText("1 de 3 órdenes",{exact:true}).waitFor();
      await page.getByRole("button",{name:"Limpiar búsqueda"}).click();
      await page.getByRole("button",{name:/Por recibir/}).click();
      await page.reload({waitUntil:"domcontentloaded"});
      await page.getByRole("button",{name:/Por recibir/}).waitFor();
      assert.equal(await page.getByRole("button",{name:/Por recibir/}).getAttribute("aria-pressed"),"true");
      await page.screenshot({path:path.join(out,name+"-list.png")});
      await page.getByRole("button",{name:"Ver orden #104"}).click();
      await page.getByRole("button",{name:"Registrar recepción",exact:true}).waitFor();
      await page.getByRole("button",{name:"Preparar WhatsApp",exact:true}).click();
      const draft=page.getByRole("textbox",{name:"Borrador para WhatsApp"});
      await draft.waitFor();
      assert((await draft.inputValue()).includes("12 × Caño de cobre 3/8"));
      await draft.fill("Borrador QA, nunca enviado");
      assert.equal(f.requests.length,0);
      await page.getByRole("button",{name:"Cerrar borrador",exact:true}).click();
      await page.getByRole("button",{name:"Imprimir orden",exact:true}).waitFor();
      await page.getByRole("button",{name:"Descargar PDF",exact:true}).waitFor();
      await page.getByRole("button",{name:"Abrir facturas y costos",exact:true}).click();
      await page.getByRole("heading",{name:"Recepciones y costos reales",exact:true}).waitFor();
      assert.equal(new URL(page.url()).searchParams.get("supplier"),baseOrder.supplier_id);
      assert.equal(new URL(page.url()).searchParams.get("returnOrder"),orderId);
      await page.reload({waitUntil:"domcontentloaded"});
      await page.getByRole("heading",{name:"Recepciones y costos reales",exact:true}).waitFor();
      await page.getByRole("button",{name:"Volver a la orden",exact:true}).click();
      await page.getByRole("button",{name:"Registrar recepción",exact:true}).waitFor();
      assert.equal(new URL(page.url()).searchParams.get("order"),orderId);
      await page.screenshot({path:path.join(out,name+"-detail.png")});
      await page.getByRole("button",{name:"Registrar recepción",exact:true}).click();
      await page.getByLabel("Recibir hoy CT-038").fill("4");
      await page.getByLabel("Buscar ítem para CT-038").fill("11001");
      await page.getByRole("button",{name:/Caño de cobre 3\/8.*11001/}).click();
      await page.getByLabel("Factor: stock / compra").fill("2");
      await page.getByLabel("Confirmo SKU, unidad, conversión y costo neto real.").check();
      await page.getByLabel("Remito / referencia del proveedor (opcional)").fill("R-00104");
      await page.getByRole("button",{name:"Revisar y confirmar"}).scrollIntoViewIfNeeded();
      await page.screenshot({path:path.join(out,name+"-receipt.png")});
      await page.getByRole("button",{name:"Revisar y confirmar"}).click();
      await page.getByRole("button",{name:"Registrar ingreso",exact:true}).waitFor();
      await page.screenshot({path:path.join(out,name+"-confirm.png")});
      if(name==="desktop")f.lose();else f.commitLose();
      await page.getByRole("button",{name:"Registrar ingreso",exact:true}).click();
      await page.getByText("Recepción pendiente de confirmación",{exact:true}).waitFor();
      await page.getByText(/No pudimos confirmar la recepción/).waitFor();
      assert.equal(f.requests.length,1);
      await page.reload({waitUntil:"domcontentloaded"});
      if(name==="desktop"){
        await page.getByText("Recepción pendiente de confirmación",{exact:true}).waitFor({timeout:20000});
        await page.screenshot({path:path.join(out,name+"-f5-pending.png")});
        await page.getByRole("button",{name:"Reintentar misma recepción"}).click();
        await page.getByText("Historial de ingresos",{exact:true}).waitFor({timeout:20000});
        assert.equal(f.requests.length,2);assert.deepEqual(f.requests[0],f.requests[1]);
      } else {
        await page.getByText("Historial de ingresos",{exact:true}).waitFor({timeout:20000});
        await page.getByRole("button",{name:"Registrar recepción",exact:true}).waitFor();
        assert.equal(f.requests.length,1);
      }
      assert.equal(f.getReceipts().length,1);
      await page.getByText("Recepción parcial",{exact:true}).last().waitFor();
      await page.getByText("R-00104",{exact:true}).scrollIntoViewIfNeeded();
      await page.screenshot({path:path.join(out,name+"-history.png")});
      assert.equal(errors.length,0); assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      assert.equal(await page.getByRole("dialog",{name:"Orden de compra #104"}).evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
      assert.equal(await page.getByRole("heading",{name:"Recepción de mercadería"}).locator("..").evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
      assert(!f.otherWrites.some(x=>["stock_movements","stock_cost_lots","documents","cash_sales","item_pricing_base","price_list_items"].includes(x)));
      results.push({name,receipts:1,requests:f.requests.length,errors,overflow:false});
      await f.ctx.close();
    }
    const v=await context(browser,{width:1440,height:900},true),page=await v.ctx.newPage();
    await page.goto(origin+"/purchase-orders?order="+orderId,{waitUntil:"domcontentloaded"});
    await page.getByText(/Para registrar ingresos necesitás permisos/).waitFor({timeout:20000});
    assert.equal(await page.getByRole("button",{name:"Registrar recepción",exact:true}).count(),0);assert.equal(v.requests.length,0);
    results.push({viewer:"no write actions"});await v.ctx.close();
    const legacy=await context(browser,{width:1440,height:900},false,true),old=await legacy.ctx.newPage();
    await old.goto(origin+"/purchase-orders?order="+orderId,{waitUntil:"domcontentloaded"});
    await old.getByText(/No hay datos de recepción vinculada disponibles/).waitFor({timeout:20000});
    assert.equal(await old.getByRole("button",{name:"Registrar recepción",exact:true}).count(),0);
    assert.equal(await old.getByRole("columnheader",{name:"Recibidas",exact:true}).count(),0);
    assert.equal(legacy.requests.length,0);
    await old.screenshot({path:path.join(out,"legacy-schema.png")});
    results.push({legacy:"no receive action, no zero quantities"});await legacy.ctx.close();
    fs.writeFileSync(path.join(out,"result.json"),JSON.stringify(results,null,2));console.log(results);
  } finally {await browser.close();server.close();}
})().catch(err=>{console.error(err);process.exitCode=1});
