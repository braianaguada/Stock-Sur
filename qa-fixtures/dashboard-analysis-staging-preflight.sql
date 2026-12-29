-- Run only inside an enclosing BEGIN/ROLLBACK, AFTER loading the new migration
-- WITHOUT its outer BEGIN/COMMIT. Use the shell command in the report.
-- All rows created here are synthetic; no existing company or user is selected.
create temporary table qa_dashboard_ids(k text primary key,id uuid not null default gen_random_uuid()) on commit drop;
insert into qa_dashboard_ids(k) values
 ('company'),('foreign_company'),('inactive_company'),('actor'),('limited'),('denied'),
 ('member'),('limited_member'),('denied_member'),('inactive_member'),('item'),('item2'),('foreign_item'),
 ('customer'),('occasional'),('tech'),('sale'),('return'),('unknown'),('prior'),('cancelled'),('internal'),('other_sale'),
 ('orphan_return'),('internal_origin_return'),('cancelled_origin_return'),('foreign_origin_return'),('missing_catalog'),('missing_catalog2'),('anonymous_sale'),('anonymous_return');
create function pg_temp.qid(p text) returns uuid language sql stable as $$select id from qa_dashboard_ids where k=p$$;
insert into auth.users(id,email,raw_user_meta_data,aud,role)
select id,'qa-dashboard-'||id||'@example.invalid','{"full_name":"QA sintético"}','authenticated','authenticated'
from qa_dashboard_ids where k in ('actor','limited','denied');
select set_config('request.jwt.claim.sub',pg_temp.qid('actor')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qid('actor'),'role','authenticated')::text,true);
insert into public.companies(id,name,slug,status,created_by)
select id,'QA dashboard '||k,'qa-dashboard-'||id,case when k='inactive_company' then 'INACTIVE'::public.company_status else 'ACTIVE'::public.company_status end,pg_temp.qid('actor')
from qa_dashboard_ids where k in ('company','foreign_company','inactive_company');
insert into public.company_users(id,user_id,company_id,status)
values(pg_temp.qid('member'),pg_temp.qid('actor'),pg_temp.qid('company'),'ACTIVE'),
(pg_temp.qid('limited_member'),pg_temp.qid('limited'),pg_temp.qid('company'),'ACTIVE'),
(pg_temp.qid('denied_member'),pg_temp.qid('denied'),pg_temp.qid('company'),'ACTIVE'),
(pg_temp.qid('inactive_member'),pg_temp.qid('actor'),pg_temp.qid('inactive_company'),'ACTIVE');
-- Temporary synthetic membership solely for seeding the synthetic foreign company.
insert into public.company_users(id,user_id,company_id,status) values(gen_random_uuid(),pg_temp.qid('actor'),pg_temp.qid('foreign_company'),'ACTIVE');
insert into public.company_user_permissions(company_user_id,permission_id,effect)
select pg_temp.qid('member'),id,'ALLOW' from public.permissions where code in ('cash.view','stock.view','documents.view','customers.view');
insert into public.company_user_permissions(company_user_id,permission_id,effect)
select pg_temp.qid('limited_member'),id,'ALLOW' from public.permissions where code in ('cash.view','stock.view');
insert into public.company_user_permissions(company_user_id,permission_id,effect)
select pg_temp.qid('denied_member'),id,'DENY' from public.permissions where code='cash.view';
insert into public.company_user_permissions(company_user_id,permission_id,effect)
select pg_temp.qid('inactive_member'),id,'ALLOW' from public.permissions where code='cash.view';
insert into public.items(id,company_id,name,sku,unit,category,created_by) values
(pg_temp.qid('item'),pg_temp.qid('company'),'QA Caño','10001','m','Cobre',pg_temp.qid('actor')),
(pg_temp.qid('item2'),pg_temp.qid('company'),'QA Válvula','10002','un','Válvulas',pg_temp.qid('actor')),
(pg_temp.qid('foreign_item'),pg_temp.qid('foreign_company'),'QA secreto otro tenant','10001','m','Secreto',pg_temp.qid('actor'));
insert into public.customers(id,company_id,name,is_occasional,created_by) values
(pg_temp.qid('customer'),pg_temp.qid('company'),'QA Identificado',false,pg_temp.qid('actor')),
(pg_temp.qid('occasional'),pg_temp.qid('company'),'QA NO EXPONER OCASIONAL',true,pg_temp.qid('actor'));
insert into public.technicians(id,company_id,name,created_by)
values(pg_temp.qid('tech'),pg_temp.qid('company'),'QA técnico',pg_temp.qid('actor'));
-- Direct synthetic reporting fixtures (no issuance RPC, stock or Caja writes).
-- Headers always synthetic, never reuse a real document or customer.
insert into public.documents(id,company_id,doc_type,status,issue_date,point_of_sale,document_number,customer_kind,customer_id,origin_document_id,subtotal,tax_total,total,created_by)
values
(pg_temp.qid('sale'),pg_temp.qid('company'),'REMITO','EMITIDO','2026-12-10',1,10001,'GENERAL',pg_temp.qid('customer'),null,100,21,121,pg_temp.qid('actor')),
(pg_temp.qid('return'),pg_temp.qid('company'),'REMITO_DEVOLUCION','EMITIDO','2026-12-10',1,10002,'GENERAL',pg_temp.qid('customer'),pg_temp.qid('sale'),40,8.4,48.4,pg_temp.qid('actor')),
(pg_temp.qid('unknown'),pg_temp.qid('company'),'REMITO','EMITIDO','2026-12-10',1,10003,'GENERAL',pg_temp.qid('occasional'),null,200,42,242,pg_temp.qid('actor')),
(pg_temp.qid('prior'),pg_temp.qid('company'),'REMITO','EMITIDO','2026-11-10',1,10004,'GENERAL',pg_temp.qid('customer'),null,50,10.5,60.5,pg_temp.qid('actor')),
(pg_temp.qid('cancelled'),pg_temp.qid('company'),'REMITO','ANULADO','2026-12-10',1,10005,'GENERAL',pg_temp.qid('customer'),null,500,105,605,pg_temp.qid('actor')),
(pg_temp.qid('other_sale'),pg_temp.qid('foreign_company'),'REMITO','EMITIDO','2026-12-10',1,10001,'GENERAL',null,null,1000,210,1210,pg_temp.qid('actor'));
insert into public.documents(id,company_id,doc_type,status,issue_date,point_of_sale,document_number,customer_kind,technician_id,internal_remito_type,subtotal,tax_total,total,created_by)
values(pg_temp.qid('internal'),pg_temp.qid('company'),'REMITO','EMITIDO','2026-12-10',1,10006,'INTERNO',pg_temp.qid('tech'),'CUENTA_CORRIENTE',0,0,0,pg_temp.qid('actor'));
insert into public.document_lines(document_id,item_id,description,unit,quantity,unit_price,line_total,tax_pct,base_cost_snapshot,created_by)
values
(pg_temp.qid('sale'),pg_temp.qid('item'),'QA Caño','m',2,60.5,121,21,20,pg_temp.qid('actor')),
(pg_temp.qid('return'),pg_temp.qid('item'),'QA Caño','m',1,48.4,48.4,21,20,pg_temp.qid('actor')),
(pg_temp.qid('unknown'),pg_temp.qid('item2'),'QA Válvula','un',3,80.67,242,21,null,pg_temp.qid('actor')),
(pg_temp.qid('prior'),pg_temp.qid('item'),'QA Caño','m',1,60.5,60.5,21,20,pg_temp.qid('actor')),
(pg_temp.qid('cancelled'),pg_temp.qid('item'),'QA Caño','m',2,302.5,605,21,20,pg_temp.qid('actor')),
(pg_temp.qid('other_sale'),pg_temp.qid('foreign_item'),'QA Secreto','m',2,605,1210,21,20,pg_temp.qid('actor')),
(pg_temp.qid('internal'),pg_temp.qid('item'),'QA Caño','m',50,0,0,0,20,pg_temp.qid('actor'));
-- Simulate historical commercial documents whose origin/catalog association is
-- incomplete, without disabling triggers or constraints. Current line validation
-- prevents new cross-company item references; the synthetic PGlite probe also
-- exercises that legacy shape. A NULL item is the legal unlinked snapshot case.
insert into public.documents(id,company_id,doc_type,status,issue_date,point_of_sale,document_number,customer_kind,customer_id,origin_document_id,subtotal,tax_total,total,created_by)
values
(pg_temp.qid('orphan_return'),pg_temp.qid('company'),'REMITO_DEVOLUCION','EMITIDO','2026-09-10',1,10021,'GENERAL',pg_temp.qid('customer'),null,500,105,605,pg_temp.qid('actor')),
(pg_temp.qid('internal_origin_return'),pg_temp.qid('company'),'REMITO_DEVOLUCION','EMITIDO','2026-09-10',1,10022,'GENERAL',pg_temp.qid('customer'),pg_temp.qid('internal'),500,105,605,pg_temp.qid('actor')),
(pg_temp.qid('cancelled_origin_return'),pg_temp.qid('company'),'REMITO_DEVOLUCION','EMITIDO','2026-09-10',1,10023,'GENERAL',pg_temp.qid('customer'),pg_temp.qid('cancelled'),30,6.3,36.3,pg_temp.qid('actor')),
(pg_temp.qid('foreign_origin_return'),pg_temp.qid('company'),'REMITO_DEVOLUCION','EMITIDO','2026-09-10',1,10024,'GENERAL',pg_temp.qid('customer'),pg_temp.qid('other_sale'),20,4.2,24.2,pg_temp.qid('actor')),
(pg_temp.qid('missing_catalog'),pg_temp.qid('company'),'REMITO','EMITIDO','2026-09-10',1,10025,'GENERAL',pg_temp.qid('customer'),null,90,18.9,108.9,pg_temp.qid('actor')),
(pg_temp.qid('missing_catalog2'),pg_temp.qid('company'),'REMITO','EMITIDO','2026-09-10',1,10026,'GENERAL',pg_temp.qid('customer'),null,50,10.5,60.5,pg_temp.qid('actor')),
(pg_temp.qid('anonymous_sale'),pg_temp.qid('company'),'REMITO','EMITIDO','2026-07-10',1,10027,'GENERAL',null,null,60,12.6,72.6,pg_temp.qid('actor')),
(pg_temp.qid('anonymous_return'),pg_temp.qid('company'),'REMITO_DEVOLUCION','EMITIDO','2026-07-10',1,10028,'GENERAL',pg_temp.qid('customer'),pg_temp.qid('anonymous_sale'),10,2.1,12.1,pg_temp.qid('actor'));
insert into public.document_lines(document_id,item_id,description,sku_snapshot,unit,quantity,unit_price,line_total,tax_pct,base_cost_snapshot,created_by)
values
(pg_temp.qid('orphan_return'),pg_temp.qid('item'),'QA Caño','10001','m',2,302.5,605,21,20,pg_temp.qid('actor')),
(pg_temp.qid('internal_origin_return'),pg_temp.qid('item'),'QA Caño','10001','m',2,302.5,605,21,20,pg_temp.qid('actor')),
(pg_temp.qid('cancelled_origin_return'),pg_temp.qid('item'),'QA Caño','10001','m',1,36.3,36.3,21,20,pg_temp.qid('actor')),
(pg_temp.qid('foreign_origin_return'),pg_temp.qid('item'),'QA Caño','10001','m',1,24.2,24.2,21,20,pg_temp.qid('actor')),
(pg_temp.qid('missing_catalog'),null,'QA snapshot local sin catálogo','LEGACY-X','m',1,108.9,108.9,21,30,pg_temp.qid('actor')),
(pg_temp.qid('missing_catalog2'),null,'QA producto histórico sin vínculo','LEGACY-Y','m',1,60.5,60.5,21,null,pg_temp.qid('actor')),
(pg_temp.qid('anonymous_sale'),pg_temp.qid('item'),'QA Caño','10001','m',1,72.6,72.6,21,20,pg_temp.qid('actor')),
(pg_temp.qid('anonymous_return'),pg_temp.qid('item'),'QA Caño','10001','m',1,12.1,12.1,21,20,pg_temp.qid('actor'));
delete from public.company_users where user_id=pg_temp.qid('actor') and company_id=pg_temp.qid('foreign_company');
grant select on qa_dashboard_ids to authenticated;
grant execute on function pg_temp.qid(text) to authenticated;
-- Capture only synthetic company counts before reads. Never read operational records.
create temporary table qa_dashboard_counts on commit drop as select
 (select count(*) from public.documents where company_id=pg_temp.qid('company')) docs,
 (select count(*) from public.stock_movements where company_id=pg_temp.qid('company')) stock,
 (select count(*) from public.cash_sales where company_id=pg_temp.qid('company')) cash;
select
 has_function_privilege('authenticated','public.get_dashboard_analysis_products(uuid,date,date,text,text,text,integer,integer,date,date)','execute') as authenticated_grant,
 not has_function_privilege('anon','public.get_dashboard_analysis_products(uuid,date,date,text,text,text,integer,integer,date,date)','execute') as anonymous_denied;
set local role authenticated;
do $$
declare r jsonb; d jsonb; old jsonb; series jsonb; legacy jsonb; c uuid:=pg_temp.qid('company'); it uuid:=pg_temp.qid('item');
begin
 r:=public.get_dashboard_analysis_products(c,'2026-12-01','2026-12-15','revenue',null,null,10,0,'2026-11-01','2026-11-15');
 if (r->>'metricVersion')::int<>3 or (r#>>'{totals,revenue}')::numeric<>260
   or (r#>>'{totals,knownCostLines}')::int<>2 or (r#>>'{totals,lineCount}')::int<>3
   or r#>'{totals,grossProfit}' <> 'null'::jsonb or r#>'{totals,quantity}' <> 'null'::jsonb
   or (r#>>'{totals,previousRevenue}')::numeric<>50
   or jsonb_array_length(r->'customers')<>2
   or exists(select 1 from jsonb_array_elements(r->'customers') x where x - array['customerId','name','revenue','sharePct']::text[] <> '{}'::jsonb) or r::text like '%NO EXPONER%' or r::text like '%QA secreto%' then
    raise exception 'QA revenue/returns/IVA/cost/units/privacy mismatch';
 end if;
 d:=public.get_dashboard_analysis_product_detail(c,it,'2026-12-01','2026-12-15','m',null,null,1,1);
 if (d#>>'{product,revenue}')::numeric<>60 or (d#>>'{product,quantity}')::numeric<>1
   or (d#>>'{product,grossProfit}')::numeric<>40 or (d->>'documentTotal')::int<>2 or jsonb_array_length(d->'documents')<>1 then
   raise exception 'QA detail mismatch';
 end if;
 -- Compare actual installed v2 RPCs and v3, both on regular and legacy
 -- synthetic periods. The known values, not incomplete all-line cost, reconcile.
 old:=public.get_dashboard_period_product_insights(c,'2026-12-01','2026-12-15')->'totals';
 series:=public.get_dashboard_timeseries(c,'day','2026-12-01','2026-12-15')->'buckets';
 if (r#>>'{totals,revenue}')::numeric is distinct from (old->>'revenue')::numeric
  or (r#>>'{totals,lineCount}')::numeric is distinct from (old->>'lineCount')::numeric
  or (r#>>'{totals,knownCost}')::numeric is distinct from (old->>'cost')::numeric
  or (r#>>'{totals,knownGrossProfit}')::numeric is distinct from (old->>'grossProfit')::numeric
  or (r#>>'{totals,knownNetRevenue}')::numeric is distinct from (old->>'knownNetRevenue')::numeric
  or (r#>>'{totals,knownCostLines}')::numeric is distinct from (old->>'knownCostLines')::numeric then
   raise exception 'QA normal v2 product reconciliation';
 end if;
 if (r#>>'{totals,revenue}')::numeric is distinct from (select sum((x->>'netRevenue')::numeric) from jsonb_array_elements(series) x)
   or (r#>>'{totals,lineCount}')::numeric is distinct from (select sum((x->>'lineCount')::numeric) from jsonb_array_elements(series) x)
   or (r#>>'{totals,knownCost}')::numeric is distinct from (select sum((x->>'knownCost')::numeric) from jsonb_array_elements(series) x)
   or (r#>>'{totals,knownGrossProfit}')::numeric is distinct from (select sum((x->>'grossProfit')::numeric) from jsonb_array_elements(series) x)
   or (r#>>'{totals,knownNetRevenue}')::numeric is distinct from (select sum((x->>'knownNetRevenue')::numeric) from jsonb_array_elements(series) x)
   or (r#>>'{totals,knownCostLines}')::numeric is distinct from (select sum((x->>'knownCostLines')::numeric) from jsonb_array_elements(series) x) then
   raise exception 'QA normal v2 timeseries reconciliation';
 end if;
 legacy:=public.get_dashboard_analysis_products(c,'2026-09-01','2026-09-15');
 old:=public.get_dashboard_period_product_insights(c,'2026-09-01','2026-09-15')->'totals';
 series:=public.get_dashboard_timeseries(c,'day','2026-09-01','2026-09-15')->'buckets';
 if (legacy#>>'{totals,revenue}')::numeric is distinct from -910 or (legacy#>>'{totals,returnedRevenue}')::numeric is distinct from 1050
   or (legacy#>>'{totals,lineCount}')::int is distinct from 6 or (legacy#>>'{totals,knownCost}')::numeric is distinct from -90
   or (legacy#>>'{totals,knownGrossProfit}')::numeric is distinct from -870 or (legacy#>>'{totals,knownCostLines}')::int is distinct from 5
   or (legacy#>>'{totals,revenue}')::numeric is distinct from (old->>'revenue')::numeric
   or (legacy#>>'{totals,lineCount}')::numeric is distinct from (old->>'lineCount')::numeric
   or (legacy#>>'{totals,knownCost}')::numeric is distinct from (old->>'cost')::numeric
   or (legacy#>>'{totals,knownGrossProfit}')::numeric is distinct from (old->>'grossProfit')::numeric
   or (legacy#>>'{totals,knownNetRevenue}')::numeric is distinct from (old->>'knownNetRevenue')::numeric
   or (legacy#>>'{totals,knownCostLines}')::numeric is distinct from (old->>'knownCostLines')::numeric
   or (legacy#>>'{totals,revenue}')::numeric is distinct from (select sum((x->>'netRevenue')::numeric) from jsonb_array_elements(series) x)
   or (legacy#>>'{totals,lineCount}')::numeric is distinct from (select sum((x->>'lineCount')::numeric) from jsonb_array_elements(series) x)
   or (legacy#>>'{totals,knownCost}')::numeric is distinct from (select sum((x->>'knownCost')::numeric) from jsonb_array_elements(series) x)
   or (legacy#>>'{totals,knownGrossProfit}')::numeric is distinct from (select sum((x->>'grossProfit')::numeric) from jsonb_array_elements(series) x)
   or (legacy#>>'{totals,knownNetRevenue}')::numeric is distinct from (select sum((x->>'knownNetRevenue')::numeric) from jsonb_array_elements(series) x)
   or (legacy#>>'{totals,knownCostLines}')::numeric is distinct from (select sum((x->>'knownCostLines')::numeric) from jsonb_array_elements(series) x)
   or not exists(select 1 from jsonb_array_elements(legacy->'customers') x where x->'customerId'='null'::jsonb and (x->>'revenue')::numeric=-1050)
   or not exists(select 1 from jsonb_array_elements(legacy->'customers') x where x->>'customerId'=pg_temp.qid('customer')::text and (x->>'revenue')::numeric=140)
   or not exists(select 1 from jsonb_array_elements(legacy->'rows') x where x->'itemId'='null'::jsonb and x->>'sku'='LEGACY-X' and (x->>'revenue')::numeric=90)
   or legacy::text like '%QA secreto%' or legacy::text like '%'||pg_temp.qid('foreign_item')::text||'%' then
   raise exception 'QA historical population/reconciliation/privacy';
 end if;
 d:=public.get_dashboard_analysis_product_detail(c,it,'2026-09-01','2026-09-15','m',null,null,1,10);
 if (d#>>'{product,revenue}')::numeric is distinct from -1050 or (d->>'documentTotal')::int is distinct from 4 then
   raise exception 'QA historical local product detail';
 end if;
 d:=public.get_dashboard_analysis_product_detail(c,pg_temp.qid('foreign_item'),'2026-09-01','2026-09-15');
 if d->'product' is distinct from 'null'::jsonb or d->'documents' is distinct from '[]'::jsonb then raise exception 'foreign detail exposed'; end if;
 legacy:=public.get_dashboard_analysis_products(c,'2026-07-01','2026-07-15');
 if jsonb_array_length(legacy->'customers')<>1 or not exists(select 1 from jsonb_array_elements(legacy->'customers') x where x->'customerId'='null'::jsonb and (x->>'revenue')::numeric=50) then
   raise exception 'valid anonymous origin must stay anonymous even when return has customer';
 end if;
 begin perform public.get_dashboard_analysis_products(pg_temp.qid('foreign_company'),'2026-12-01','2026-12-15');
   raise exception 'cross company allowed'; exception when insufficient_privilege then null; end;
 begin perform public.get_dashboard_analysis_products(pg_temp.qid('inactive_company'),'2026-12-01','2026-12-15');
   raise exception 'inactive company allowed'; exception when insufficient_privilege then null; end;
 begin perform public.get_dashboard_analysis_products(c,'2025-01-01','2026-12-15');
   raise exception 'uncapped range allowed'; exception when invalid_parameter_value then null; end;
 begin perform public._dashboard_analysis_lines(c,'2026-12-01','2026-12-15');
   raise exception 'private helper exposed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select set_config('request.jwt.claim.sub',pg_temp.qid('limited')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qid('limited'),'role','authenticated')::text,true);
set local role authenticated;
do $$
declare r jsonb; d jsonb; c uuid:=pg_temp.qid('company');
begin
 r:=public.get_dashboard_analysis_products(c,'2026-12-01','2026-12-15');
 d:=public.get_dashboard_analysis_product_detail(c,pg_temp.qid('item'),'2026-12-01','2026-12-15','m');
 if r->'customers'<>'[]'::jsonb or r#>>'{capabilities,customers}'<>'false' or d->'documents'<>'[]'::jsonb
   or d#>>'{capabilities,documents}'<>'false' or (d->>'documentTotal')::int<>0 then
   raise exception 'QA unauthorized breakdown';
 end if;
 r:=public.get_dashboard_analysis_products(c,'2026-09-01','2026-09-15');
 if (r#>>'{totals,revenue}')::numeric<>-910 or r->'customers'<>'[]'::jsonb then
   raise exception 'QA historical totals without customer access';
 end if;
end $$;
reset role;
select set_config('request.jwt.claim.sub',pg_temp.qid('denied')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qid('denied'),'role','authenticated')::text,true);
set local role authenticated;
do $$begin
 begin perform public.get_dashboard_analysis_products(pg_temp.qid('company'),'2026-12-01','2026-12-15');
 raise exception 'denied user allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$begin
 if exists(select 1 from qa_dashboard_counts where docs<>(select count(*) from public.documents where company_id=pg_temp.qid('company'))
   or stock<>(select count(*) from public.stock_movements where company_id=pg_temp.qid('company'))
   or cash<>(select count(*) from public.cash_sales where company_id=pg_temp.qid('company'))) then
    raise exception 'QA read changed operational counts';
 end if;
end $$;
select 'PASS: synthetic v3 scope, metrics, permissions, read-only counts; rollback required' as result;
