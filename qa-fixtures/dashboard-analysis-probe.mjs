import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const {PGlite}=await import(process.env.PGLITE_MODULE??'@electric-sql/pglite');
const db=new PGlite();
const source=readFileSync('supabase/migrations/20261229060000_dashboard_analysis_v3.sql','utf8');
const v2Source=readFileSync('supabase/migrations/20261228223000_dashboard_metric_consistency.sql','utf8');
const v2=v2Source.slice(v2Source.indexOf('create or replace function public.get_dashboard_timeseries('),v2Source.indexOf('create or replace function public._get_dashboard_operational_overview_impl('));
const guards=readFileSync('supabase/migrations/20260616150000_active_company_operational_guards.sql','utf8');
const member=guards.slice(guards.indexOf('create or replace function public.is_company_member('),guards.indexOf('create or replace function public.has_company_role('));
const normalize=readFileSync('supabase/migrations/20261015220000_sale_quantity_validation.sql','utf8').split('revoke all on function public.normalize_sale_unit')[0].replace('begin;','');
const permission=readFileSync('supabase/migrations/20260624183000_restore_global_admin_company_permissions.sql','utf8');
const uuid=n=>'00000000-0000-0000-0000-'+n.toString(16).padStart(12,'0');
const a=uuid(1),b=uuid(2),inactive=uuid(3),actor=uuid(10),cash=uuid(11),stock=uuid(12),denied=uuid(13),item=uuid(100),second=uuid(101),foreign=uuid(102),customer=uuid(200),occasional=uuid(201);
await db.exec(`
create role anon;create role authenticated;create schema auth;grant usage on schema auth to authenticated;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('qa.actor',true),'')::uuid$$;
create table companies(id uuid primary key,status text);
create table company_users(id uuid primary key,user_id uuid,company_id uuid,status text);
create table permissions(id uuid primary key,code text);create table company_user_permissions(company_user_id uuid,permission_id uuid,effect text);
create table roles(id uuid primary key,scope text);create table company_user_roles(company_user_id uuid,role_id uuid);create table role_permissions(role_id uuid,permission_id uuid);
create function is_superadmin(uuid) returns boolean language sql stable as $$select false$$;
create function has_role(uuid,text) returns boolean language sql stable as $$select false$$;
create function is_company_operable(p uuid) returns boolean language sql stable as $$select exists(select 1 from companies where id=p and status='ACTIVE')$$;
${member}
${permission}
${normalize}
create table items(id uuid primary key,company_id uuid,name text,sku text,unit text,brand text,model text,attributes text,category text);
create table customers(id uuid primary key,company_id uuid,name text,is_occasional boolean,cuit text,email text);
create table documents(id uuid primary key,company_id uuid,doc_type text,status text,issue_date date,customer_id uuid,customer_kind text,document_number int,point_of_sale int,origin_document_id uuid);
create table document_lines(id uuid primary key default gen_random_uuid(),document_id uuid,item_id uuid,description text,sku_snapshot text,unit text,quantity numeric,unit_price numeric,line_total numeric,tax_pct numeric,base_cost_snapshot numeric);
create table cash_sales(company_id uuid,business_date date,amount_total numeric,payment_method text,status text);
create table cash_expenses(company_id uuid,business_date date,amount_total numeric,expense_kind text,cancelled_at timestamptz);
create table cash_adjustments(company_id uuid,business_date date,signed_amount numeric,cancelled_at timestamptz);
alter table documents enable row level security;alter table document_lines enable row level security;alter table items enable row level security;alter table customers enable row level security;
create policy documents_scope on documents for select to authenticated using(is_company_member(auth.uid(),company_id) and has_company_permission(auth.uid(),company_id,'documents.view'));
grant select on documents,document_lines,items,customers to authenticated;
insert into companies values ('${a}','ACTIVE'),('${b}','ACTIVE'),('${inactive}','INACTIVE');
insert into company_users values ('${uuid(30)}','${actor}','${a}','ACTIVE'),('${uuid(31)}','${cash}','${a}','ACTIVE'),('${uuid(32)}','${stock}','${a}','ACTIVE'),('${uuid(33)}','${denied}','${a}','ACTIVE'),('${uuid(34)}','${actor}','${inactive}','ACTIVE');
insert into permissions values ('${uuid(40)}','cash.view'),('${uuid(41)}','stock.view'),('${uuid(42)}','customers.view'),('${uuid(43)}','documents.view');
insert into company_user_permissions select '${uuid(30)}',id,'ALLOW' from permissions;
insert into company_user_permissions values ('${uuid(31)}','${uuid(40)}','ALLOW'),('${uuid(32)}','${uuid(41)}','ALLOW'),('${uuid(33)}','${uuid(40)}','ALLOW'),('${uuid(33)}','${uuid(40)}','DENY'),('${uuid(34)}','${uuid(40)}','ALLOW');
insert into items values ('${item}','${a}','Caño','A','m','Marca','Modelo','1/4','Cobre'),('${second}','${a}','Válvula','B','un',null,null,null,null),('${foreign}','${b}','Secreto otro tenant','X','un',null,null,null,'Secreto');
insert into customers values ('${customer}','${a}','Comercio demo',false,'CUIT_SECRETO','mail_secreto'),('${occasional}','${a}','NOMBRE_OCASIONAL_SECRETO',true,null,'otro_secreto');
`);
await db.exec(v2);
await db.exec(source);
const add=async(n,{company=a,kind='REMITO',status='EMITIDO',date='2026-12-10',cust=customer,customerKind='GENERAL',origin=null,product=item,unit='m',qty=2,net=100,rate=21,cost=20,description='Snapshot',sku='A'}={})=>{
 const id=uuid(n),gross=Math.round(net*(1+rate/100)*100)/100;
 await db.query('insert into documents values($1,$2,$3,$4,$5,$6,$7,$8,1,$9)',[id,company,kind,status,date,cust,customerKind,n,origin]);
 await db.query('insert into document_lines(document_id,item_id,description,sku_snapshot,unit,quantity,unit_price,line_total,tax_pct,base_cost_snapshot) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[id,product,description,sku,unit,qty,gross/qty,gross,rate,cost]);
 return id;
};
const sale=await add(1000);
await add(1001,{kind:'REMITO_DEVOLUCION',origin:sale,qty:1,net:40,cust:occasional});
await add(1002,{product:second,unit:'un',qty:3,net:200,cost:null,cust:occasional});
await add(1003,{kind:'REMITO',customerKind:'INTERNO',net:500});
await add(1004,{kind:'REMITO_DEVOLUCION',origin:uuid(1003),date:'2026-09-10',net:500});
await add(1005,{status:'ANULADO',net:500});
await add(1006,{kind:'PRESUPUESTO',net:500});
await add(1007,{kind:'REMITO_DEVOLUCION',origin:null,date:'2026-09-10',net:500});
await add(1008,{company:b,product:foreign,net:1000});
await add(1009,{date:'2026-11-10',net:50,qty:1});
await add(1010,{kind:'REMITO_DEVOLUCION',origin:sale,status:'ANULADO',net:500});
await add(1011,{date:'2026-11-11',product:second,unit:'un',qty:2,net:90,rate:0,cost:0});
// Legacy inconsistent references: valid owner document remains part of the
// financial universe. The cross-company item case is deliberately synthetic;
// the real schema's current item validation prevents such new inputs.
await add(1013,{kind:'REMITO_DEVOLUCION',origin:uuid(1005),date:'2026-09-10',qty:1,net:30});
await add(1014,{kind:'REMITO_DEVOLUCION',origin:uuid(1008),date:'2026-09-10',qty:1,net:20});
await add(1015,{date:'2026-09-10',product:foreign,qty:1,net:90,cost:30,description:'Snapshot local sin catálogo',sku:'LEGACY-X'});
await add(1016,{date:'2026-09-10',product:null,qty:1,net:50,cost:null,description:'Producto histórico sin vínculo',sku:'LEGACY-Y'});
const anonymousSale=await add(1017,{date:'2026-07-10',cust:null,qty:1,net:60});
await add(1018,{date:'2026-07-10',kind:'REMITO_DEVOLUCION',origin:anonymousSale,cust:customer,qty:1,net:10});
await db.exec(`set qa.actor='${actor}';set role authenticated`);
const rpc=async(args=[a,'2026-12-01','2026-12-15','revenue',null,null,10,0,'2026-11-01','2026-11-15'])=>(await db.query('select get_dashboard_analysis_products($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) j',args)).rows[0].j;
const detail=async(args=[a,item,'2026-12-01','2026-12-15','m','2026-11-01','2026-11-15',1,1])=>(await db.query('select get_dashboard_analysis_product_detail($1,$2,$3,$4,$5,$6,$7,$8,$9) j',args)).rows[0].j;
const reconcile=async(from,to,actual)=>{
 const old=(await db.query('select get_dashboard_period_product_insights($1,$2,$3) j',[a,from,to])).rows[0].j.totals;
 const series=(await db.query("select get_dashboard_timeseries($1,'day',$2,$3) j",[a,from,to])).rows[0].j.buckets;
 const sum=key=>series.reduce((total,bucket)=>total+bucket[key],0);
 for(const [newKey,productKey,seriesKey] of [
   ['revenue','revenue','netRevenue'],['lineCount','lineCount','lineCount'],
   ['knownCost','cost','knownCost'],['knownGrossProfit','grossProfit','grossProfit'],
   ['knownCostLines','knownCostLines','knownCostLines'],['knownNetRevenue','knownNetRevenue','knownNetRevenue'],
 ]) {
   // V2 emits 0 for unknown cost; v3 null for no known lines.
   assert.equal(actual[newKey]??0,old[productKey],`product totals ${newKey}`);
   assert.equal(actual[newKey]??0,sum(seriesKey),`timeseries totals ${newKey}`);
 }
};
let r=await rpc();
assert.equal(r.metricVersion,3);assert.equal(r.totalRows,2);assert.equal(r.totals.revenue,260);assert.equal(r.totals.quantity,null);assert.equal(r.totals.grossProfit,null);assert.equal(r.totals.knownCost,20);assert.equal(r.totals.knownGrossProfit,40);assert.equal(r.totals.knownCostLines,2);assert.equal(r.totals.lineCount,3);assert.equal(r.totals.previousRevenue,140);assert.equal(r.totals.previousQuantity,null);
assert.deepEqual(r.rows.map(x=>[x.name,x.revenue,x.previousRevenue,x.grossProfit]),[['Válvula',200,90,null],['Caño',60,50,40]]);
assert.equal(r.customers.length,2);for(const c of r.customers)assert.deepEqual(Object.keys(c).sort(),['customerId','name','revenue','sharePct']);assert(!JSON.stringify(r).includes('SECRETO'));assert(!JSON.stringify(r).includes('secreto'));assert.equal(r.customers[0].customerId,null);
await reconcile('2026-12-01','2026-12-15',r.totals);
const historical=await rpc([a,'2026-09-01','2026-09-15','revenue',null,null,10,0,null,null]);
assert.equal(historical.totals.revenue,-910);
assert.equal(historical.totals.returnedRevenue,1050);
assert.equal(historical.totals.issuedRevenue,140);
assert.equal(historical.totals.lineCount,6);
assert.equal(historical.totals.knownCost,-90);
assert.equal(historical.totals.knownGrossProfit,-870);
assert.equal(historical.totals.knownCostLines,5);
assert.equal(historical.totals.cost,null);
assert.equal(historical.customers.find(x=>x.customerId===null).revenue,-1050);
assert.equal(historical.customers.find(x=>x.customerId===customer).revenue,140);
assert.equal(historical.rows.find(x=>x.sku==='LEGACY-X').itemId,null);
assert.equal(historical.rows.find(x=>x.sku==='LEGACY-X').revenue,90);
assert.equal(historical.rows.find(x=>x.sku==='LEGACY-Y').itemId,null);
assert(!JSON.stringify(historical).includes(foreign));assert(!JSON.stringify(historical).includes('Secreto'));
await reconcile('2026-09-01','2026-09-15',historical.totals);
const anonymous=await rpc([a,'2026-07-01','2026-07-15','revenue',null,null,10,0,null,null]);assert.deepEqual(anonymous.customers.map(x=>[x.customerId,x.revenue]),[[null,50]]);await reconcile('2026-07-01','2026-07-15',anonymous.totals);
const legacyDetails=await detail([a,item,'2026-09-01','2026-09-15','m',null,null,1,10]);assert.equal(legacyDetails.product.revenue,-1050);assert.equal(legacyDetails.documentTotal,4);assert.equal(legacyDetails.product.knownCost,-120);
const inaccessibleLegacy=await detail([a,foreign,'2026-09-01','2026-09-15',null,null,null,1,10]);assert.equal(inaccessibleLegacy.product,null);assert.deepEqual(inaccessibleLegacy.documents,[]);
r=await rpc([a,'2026-12-01','2026-12-15','quantity','m','Cobre',1,0,null,null]);assert.equal(r.rows[0].quantity,1);assert.equal(r.rows[0].quantityIssued,2);assert.equal(r.rows[0].quantityReturned,1);assert.equal(r.rows[0].previousRevenue,null);
let d=await detail();assert.equal(d.product.revenue,60);assert.equal(d.documentTotal,2);assert.equal(d.documents.length,1);assert.equal(d.buckets.length,15);assert.equal(d.buckets[9].previousRevenue,50);assert.equal(d.buckets[9].revenue,60);assert.equal(d.buckets[0].revenue,0);
assert.notEqual(d.documents[0].documentId,(await detail([a,item,'2026-12-01','2026-12-15','m',null,null,2,1])).documents[0].documentId);
d=await detail([a,foreign,'2026-12-01','2026-12-15',null,null,null,1,1]);assert.equal(d.product,null);assert.deepEqual(d.buckets,[]);
await assert.rejects(rpc([b,'2026-12-01','2026-12-15','revenue',null,null,10,0,null,null]),e=>e.code==='42501');
await assert.rejects(rpc([a,'2026-12-01','2026-12-15','quantity',null,null,10,0,null,null]),e=>e.code==='22023');
await assert.rejects(rpc([a,'2026-12-01','2026-12-15','revenue',null,null,10,0,'2026-11-01','2026-11-14']),e=>e.code==='22023');
await assert.rejects(rpc([a,'2025-01-01','2026-12-15','revenue',null,null,10,0,null,null]),e=>e.code==='22023');
await assert.rejects(db.query('select * from _dashboard_analysis_lines($1,$2,$3)',[a,'2026-12-01','2026-12-15']),e=>e.code==='42501');
await db.exec(`reset role;set qa.actor='${cash}';set role authenticated`);
r=await rpc();assert.deepEqual(r.customers,[]);assert.equal(r.capabilities.customers,false);assert.equal(r.totals.revenue,260);assert.equal((await db.query('select * from documents')).rows.length,0);await assert.rejects(detail(),e=>e.code==='42501');
const limitedHistorical=await rpc([a,'2026-09-01','2026-09-15','revenue',null,null,10,0,null,null]);assert.equal(limitedHistorical.totals.revenue,-910);assert.deepEqual(limitedHistorical.customers,[]);
for(const who of [stock,denied]){await db.exec(`reset role;set qa.actor='${who}';set role authenticated`);await assert.rejects(rpc(),e=>e.code==='42501');}
await db.exec(`reset role;insert into company_user_permissions values ('${uuid(32)}','${uuid(40)}','ALLOW');set qa.actor='${stock}';set role authenticated`);
d=await detail();assert.equal(d.product.revenue,60);assert.equal(d.capabilities.documents,false);assert.equal(d.documentTotal,0);assert.deepEqual(d.documents,[]);
await db.exec(`reset role;set qa.actor='${actor}';set role authenticated`);
await assert.rejects(rpc([inactive,'2026-12-01','2026-12-15','revenue',null,null,10,0,null,null]),e=>e.code==='42501');
await db.exec(`reset role;set role anon`);await assert.rejects(rpc(),e=>e.code==='42501');
await db.exec(`reset role;set qa.actor='${actor}';set role authenticated`);
r=await rpc([a,'2026-10-01','2026-10-15','revenue',null,null,10,0,null,null]);assert.equal(r.totalRows,0);assert.equal(r.totals.revenue,0);assert.equal(r.totals.lineCount,0);assert.equal(r.totals.previousRevenue,null);
await db.exec('reset role');
const mixedId=await add(1012,{unit:'un',qty:1,net:100,cost:20});
await db.exec('set role authenticated');
r=await rpc();assert.equal(r.totalRows,2);const mixed=r.rows.find(x=>x.itemId===item);assert.equal(mixed.unit,null);assert.equal(mixed.quantity,null);assert.equal(mixed.revenue,160);assert.equal(mixed.previousQuantity,null);assert.deepEqual(mixed.unitBreakdown.map(x=>x.unit),['m','un']);assert.equal(mixed.knownGrossProfit,120);
r=await rpc([a,'2026-12-01','2026-12-15','quantity','m',null,10,0,null,null]);assert.equal(r.rows[0].quantity,1);assert.equal(r.rows[0].revenue,60);
await db.exec('reset role');
await db.query('delete from document_lines where document_id=$1',[mixedId]);await db.query('delete from documents where id=$1',[mixedId]);
await db.exec(`
insert into items select md5('item'||n)::uuid,'${a}','Producto '||n,'SKU'||n,'un',null,null,null,'Grupo '||(n%5) from generate_series(1,250) n;
insert into documents select md5('doc'||n)::uuid,'${a}','REMITO','EMITIDO','2026-12-05','${customer}','GENERAL',n+2000,1,null from generate_series(1,12500) n;
insert into document_lines(document_id,item_id,description,unit,quantity,unit_price,line_total,tax_pct,base_cost_snapshot)
select md5('doc'||n)::uuid,md5('item'||(1+n%250))::uuid,'Demo','un',1,121,121,21,50 from generate_series(1,12500) n;
set role authenticated;
`);
const t=performance.now();r=await rpc([a,'2026-12-01','2026-12-15','revenue','un',null,20,20,null,null]);assert.equal(r.totalRows,251);assert.equal(r.rows.length,20);assert.equal(r.totals.lineCount,12501);assert.equal(r.totals.revenue,1250200);assert.equal(r.totals.grossProfit,null);
console.log(JSON.stringify({status:'PASS',sha256:createHash('sha256').update(source).digest('hex'),scope:'exact v2/v3 reporting functions, reconciliation incl historical invalid references, existing member/permission functions in PGlite synthetic schema; no remote DB',rows:12501,products:251,elapsedMs:Math.round(performance.now()-t)},null,2));
await db.close();
