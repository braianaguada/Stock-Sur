BEGIN;
insert into public.permissions(code,module,action) values ('customers.edit','customers','edit'),('documents.print','documents','print'),('documents.view','documents','view'),('documents.create','documents','create'),('documents.edit','documents','edit'),('documents.issue','documents','issue'),('documents.cancel','documents','cancel'),('stock.view','stock','view'),('customers.view','customers','view'),('stock.edit','stock','edit'),('cash.view','cash','view') on conflict(code) do nothing;
create table public.qa_remito_ids(k text primary key,id uuid not null default gen_random_uuid());
insert into qa_remito_ids(k) values ('company'),('other'),('actor'),('viewer'),('member'),('view_member'),('item'),('customer'),('tech'),('cc'),('cash'),('internal'),('cc_line'),('cash_line'),('internal_line'),('r1'),('r2'),('r3'),('r4'),('r5');
create function public.qa_qid(p text) returns uuid language sql stable as $$select id from qa_remito_ids where k=p$$;
insert into auth.users(id,email,raw_user_meta_data,aud,role) select id,'qa-remito-'||id||'@example.invalid','{"full_name":"QA Remito"}','authenticated','authenticated' from qa_remito_ids where k in ('actor','viewer');
select set_config('request.jwt.claim.sub',public.qa_qid('actor')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',public.qa_qid('actor'),'role','authenticated')::text,true);
insert into public.companies(id,name,slug,status,created_by) select id,'QA Remito '||k,'qa-remito-'||id,'ACTIVE',public.qa_qid('actor') from qa_remito_ids where k in ('company','other');
insert into public.company_users(id,user_id,company_id,status) values(public.qa_qid('member'),public.qa_qid('actor'),public.qa_qid('company'),'ACTIVE'),(public.qa_qid('view_member'),public.qa_qid('viewer'),public.qa_qid('company'),'ACTIVE');
insert into public.company_user_permissions(company_user_id,permission_id,effect) select public.qa_qid('member'),id,'ALLOW' from public.permissions;
insert into public.company_user_permissions(company_user_id,permission_id,effect) select public.qa_qid('view_member'),id,'ALLOW' from public.permissions where code='documents.view';
insert into public.items(id,company_id,name,sku,unit,category,created_by) values(public.qa_qid('item'),public.qa_qid('company'),'QA manguera','10001','m','QA',public.qa_qid('actor'));
insert into public.customers(id,company_id,name,is_occasional,created_by) values(public.qa_qid('customer'),public.qa_qid('company'),'QA Cliente',false,public.qa_qid('actor'));
insert into public.technicians(id,company_id,name,created_by) values(public.qa_qid('tech'),public.qa_qid('company'),'QA Técnico',public.qa_qid('actor'));
insert into public.stock_movements(company_id,item_id,type,quantity,unit_cost_ars,created_by) values (public.qa_qid('company'),public.qa_qid('item'),'IN',500,1000,public.qa_qid('actor')),(public.qa_qid('company'),public.qa_qid('item'),'IN',400,1200,public.qa_qid('actor'));
insert into public.documents(id,company_id,doc_type,status,issue_date,point_of_sale,customer_kind,customer_id,customer_name,payment_terms,subtotal,tax_total,total,created_by)
values(public.qa_qid('cc'),public.qa_qid('company'),'REMITO','BORRADOR',current_date,1,'GENERAL',public.qa_qid('customer'),'QA Cliente','30 días',100,21,121,public.qa_qid('actor')),
(public.qa_qid('cash'),public.qa_qid('company'),'REMITO','BORRADOR',current_date,1,'GENERAL',public.qa_qid('customer'),'QA Cliente','Contado',100,21,121,public.qa_qid('actor'));
insert into public.documents(id,company_id,doc_type,status,issue_date,point_of_sale,customer_kind,technician_id,internal_remito_type,subtotal,tax_total,total,created_by)
values(public.qa_qid('internal'),public.qa_qid('company'),'REMITO','BORRADOR',current_date,1,'INTERNO',public.qa_qid('tech'),'CUENTA_CORRIENTE',0,0,0,public.qa_qid('actor'));
insert into public.document_lines(id,document_id,item_id,sku_snapshot,description,unit,quantity,unit_price,line_total,tax_pct,base_cost_snapshot,line_order,created_by)
values(public.qa_qid('cc_line'),public.qa_qid('cc'),public.qa_qid('item'),'10001','QA manguera','m',5,24.2,121,21,15,1,public.qa_qid('actor')),
(public.qa_qid('cash_line'),public.qa_qid('cash'),public.qa_qid('item'),'10001','QA manguera','m',5,24.2,121,21,15,1,public.qa_qid('actor')),
(public.qa_qid('internal_line'),public.qa_qid('internal'),public.qa_qid('item'),'10001','QA manguera','m',5,0,0,0,15,1,public.qa_qid('actor'));
grant select on qa_remito_ids to authenticated;
grant execute on function public.qa_qid(text) to authenticated;
insert into qa_remito_ids(k) values ('job');
select set_config('request.jwt.claim.sub',public.qa_qid('actor')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',public.qa_qid('actor'),'role','authenticated')::text,true);
insert into public.service_jobs(id,company_id,title,customer_id,status,created_by) values(public.qa_qid('job'),public.qa_qid('company'),'QA Trabajo',public.qa_qid('customer'),'OPEN',public.qa_qid('actor'));

insert into qa_remito_ids(k) values ('standalone'),('linked'),('standalone2'),('bad'),('return1'),('return2'),('return3');

COMMIT;
