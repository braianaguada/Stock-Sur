-- Run after 076500, before 076700, in same rollback transaction.
create temporary table qa_doc_cost_ids(k text primary key,id uuid not null default gen_random_uuid()) on commit drop;
insert into qa_doc_cost_ids(k) values ('company'),('actor'),('member'),('supplier'),('list'),('unknown'),('zero'),('positive'),('customer');
create function pg_temp.qdc(p text) returns uuid language sql stable as $$select id from qa_doc_cost_ids where k=p$$;
insert into auth.users(id,email,raw_user_meta_data,aud,role)
 select id,'qa-doc-cost-'||id||'@example.invalid','{"full_name":"QA Document Cost"}','authenticated','authenticated' from qa_doc_cost_ids where k='actor';
select set_config('request.jwt.claim.sub',pg_temp.qdc('actor')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qdc('actor'),'role','authenticated')::text,true);
insert into public.companies(id,name,slug,status,created_by)
 values(pg_temp.qdc('company'),'QA Doc Cost','qa-doc-cost-'||pg_temp.qdc('company'),'ACTIVE',pg_temp.qdc('actor'));
insert into public.company_users(id,user_id,company_id,status)
 values(pg_temp.qdc('member'),pg_temp.qdc('actor'),pg_temp.qdc('company'),'ACTIVE');
insert into public.company_user_permissions(company_user_id,permission_id,effect)
 select pg_temp.qdc('member'),id,'ALLOW' from public.permissions;
insert into public.items(id,company_id,name,sku,unit,category,created_by) values
 (pg_temp.qdc('unknown'),pg_temp.qdc('company'),'QA desconocido','77001','m','QA',pg_temp.qdc('actor')),
 (pg_temp.qdc('zero'),pg_temp.qdc('company'),'QA cero explícito','77002','m','QA',pg_temp.qdc('actor')),
 (pg_temp.qdc('positive'),pg_temp.qdc('company'),'QA costo conocido','77003','m','QA',pg_temp.qdc('actor'));
insert into public.suppliers(id,company_id,name) values(pg_temp.qdc('supplier'),pg_temp.qdc('company'),'QA supplier');
insert into public.price_lists(id,company_id,supplier_id,name,created_by,flete_pct,utilidad_pct,impuesto_pct)
 values(pg_temp.qdc('list'),pg_temp.qdc('company'),pg_temp.qdc('supplier'),'QA cost list',pg_temp.qdc('actor'),10,55,21);
insert into public.customers(id,company_id,name,is_occasional,created_by)
 values(pg_temp.qdc('customer'),pg_temp.qdc('company'),'QA Cliente',false,pg_temp.qdc('actor'));
insert into public.stock_movements(company_id,item_id,type,quantity,unit_cost_ars,created_by)
 select pg_temp.qdc('company'),id,'IN',100,case when k='positive' then 100 else 0 end,pg_temp.qdc('actor') from qa_doc_cost_ids where k in ('unknown','zero','positive');
grant select on qa_doc_cost_ids to authenticated;
grant execute on function pg_temp.qdc(text) to authenticated;
set local role authenticated;
do $$
declare c uuid:=pg_temp.qdc('company'); p uuid:=pg_temp.qdc('positive'); l uuid:=pg_temp.qdc('list'); q uuid;
 h jsonb:=jsonb_build_object('doc_type','PRESUPUESTO','point_of_sale',1,'customer_kind','GENERAL','customer_id',pg_temp.qdc('customer'),'customer_name','QA Cliente','payment_terms','Contado','price_list_id',l,'subtotal',100,'tax_total',21,'total',121);
 line jsonb:=jsonb_build_object('item_id',p,'sku_snapshot','77003','description','QA catalog','unit','m','quantity',1,'unit_price',121,'line_total',122,'tax_pct',21,'pricing_mode','MANUAL_PRICE','suggested_unit_price',121);
begin
 perform public.update_item_base_cost(c,p,100);
 q:=public.save_document_draft_atomic(c,null,h,jsonb_build_array(line));
 if not exists(select 1 from public.document_lines where document_id=q and line_total=122) then raise exception 'QA could not reproduce prepatch mismatch';end if;
 perform set_config('qa.catalog.legacy',q::text,true);
end $$;
reset role;
select 'REPRODUCED previous all-catalog accepted line_total 122 with unit price/header total 121' as result;
