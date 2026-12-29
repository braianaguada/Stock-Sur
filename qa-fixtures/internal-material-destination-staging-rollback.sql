create temporary table qa_remito_ids(k text primary key,id uuid not null default gen_random_uuid()) on commit drop;
insert into qa_remito_ids(k) values ('company'),('other'),('actor'),('viewer'),('member'),('view_member'),('item'),('customer'),('tech'),('cc'),('cash'),('internal'),('cc_line'),('cash_line'),('internal_line'),('r1'),('r2'),('r3'),('r4'),('r5');
create function pg_temp.qid(p text) returns uuid language sql stable as $$select id from qa_remito_ids where k=p$$;
insert into auth.users(id,email,raw_user_meta_data,aud,role) select id,'qa-remito-'||id||'@example.invalid','{"full_name":"QA Remito"}','authenticated','authenticated' from qa_remito_ids where k in ('actor','viewer');
select set_config('request.jwt.claim.sub',pg_temp.qid('actor')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qid('actor'),'role','authenticated')::text,true);
insert into public.companies(id,name,slug,status,created_by) select id,'QA Remito '||k,'qa-remito-'||id,'ACTIVE',pg_temp.qid('actor') from qa_remito_ids where k in ('company','other');
insert into public.company_users(id,user_id,company_id,status) values(pg_temp.qid('member'),pg_temp.qid('actor'),pg_temp.qid('company'),'ACTIVE'),(pg_temp.qid('view_member'),pg_temp.qid('viewer'),pg_temp.qid('company'),'ACTIVE');
insert into public.company_user_permissions(company_user_id,permission_id,effect) select pg_temp.qid('member'),id,'ALLOW' from public.permissions;
insert into public.company_user_permissions(company_user_id,permission_id,effect) select pg_temp.qid('view_member'),id,'ALLOW' from public.permissions where code='documents.view';
insert into public.items(id,company_id,name,sku,unit,category,created_by) values(pg_temp.qid('item'),pg_temp.qid('company'),'QA manguera','10001','m','QA',pg_temp.qid('actor'));
insert into public.customers(id,company_id,name,is_occasional,created_by) values(pg_temp.qid('customer'),pg_temp.qid('company'),'QA Cliente',false,pg_temp.qid('actor'));
insert into public.technicians(id,company_id,name,created_by) values(pg_temp.qid('tech'),pg_temp.qid('company'),'QA Técnico',pg_temp.qid('actor'));
insert into public.stock_movements(company_id,item_id,type,quantity,unit_cost_ars,created_by) values (pg_temp.qid('company'),pg_temp.qid('item'),'IN',500,1000,pg_temp.qid('actor')),(pg_temp.qid('company'),pg_temp.qid('item'),'IN',400,1200,pg_temp.qid('actor'));
insert into public.documents(id,company_id,doc_type,status,issue_date,point_of_sale,customer_kind,customer_id,customer_name,payment_terms,subtotal,tax_total,total,created_by)
values(pg_temp.qid('cc'),pg_temp.qid('company'),'REMITO','BORRADOR',current_date,1,'GENERAL',pg_temp.qid('customer'),'QA Cliente','30 días',100,21,121,pg_temp.qid('actor')),
(pg_temp.qid('cash'),pg_temp.qid('company'),'REMITO','BORRADOR',current_date,1,'GENERAL',pg_temp.qid('customer'),'QA Cliente','Contado',100,21,121,pg_temp.qid('actor'));
insert into public.documents(id,company_id,doc_type,status,issue_date,point_of_sale,customer_kind,technician_id,internal_remito_type,subtotal,tax_total,total,created_by)
values(pg_temp.qid('internal'),pg_temp.qid('company'),'REMITO','BORRADOR',current_date,1,'INTERNO',pg_temp.qid('tech'),'CUENTA_CORRIENTE',0,0,0,pg_temp.qid('actor'));
insert into public.document_lines(id,document_id,item_id,sku_snapshot,description,unit,quantity,unit_price,line_total,tax_pct,base_cost_snapshot,line_order,created_by)
values(pg_temp.qid('cc_line'),pg_temp.qid('cc'),pg_temp.qid('item'),'10001','QA manguera','m',5,24.2,121,21,15,1,pg_temp.qid('actor')),
(pg_temp.qid('cash_line'),pg_temp.qid('cash'),pg_temp.qid('item'),'10001','QA manguera','m',5,24.2,121,21,15,1,pg_temp.qid('actor')),
(pg_temp.qid('internal_line'),pg_temp.qid('internal'),pg_temp.qid('item'),'10001','QA manguera','m',5,0,0,0,15,1,pg_temp.qid('actor'));
grant select on qa_remito_ids to authenticated;
grant execute on function pg_temp.qid(text) to authenticated;
insert into qa_remito_ids(k) values ('job');
select set_config('request.jwt.claim.sub',pg_temp.qid('actor')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qid('actor'),'role','authenticated')::text,true);
insert into public.service_jobs(id,company_id,title,customer_id,status,created_by) values(pg_temp.qid('job'),pg_temp.qid('company'),'QA Trabajo',pg_temp.qid('customer'),'OPEN',pg_temp.qid('actor'));

insert into qa_remito_ids(k) values ('standalone'),('linked'),('standalone2'),('bad'),('return1'),('return2'),('return3');
set local role authenticated;
do $$
declare co uuid:=pg_temp.qid('company'); tech uuid:=pg_temp.qid('tech'); item uuid:=pg_temp.qid('item'); job uuid:=pg_temp.qid('job'); doc uuid; doc2 uuid; service uuid; line uuid; ret uuid; r jsonb; ctx jsonb; row_data record; rejected boolean; p_lines jsonb; stock_before numeric; stock_after numeric;
begin
 if not (public.get_internal_material_capability(co)->>'can_create')::boolean then raise exception 'QA create capability';end if;
 if (public.get_internal_material_capability(pg_temp.qid('other'))->>'can_create')::boolean then raise exception 'QA cross-company capability';end if;
 p_lines:=jsonb_build_array(jsonb_build_object('item_id',item,'quantity',15,'unit','m'));
 select sum(public.stock_quantity_delta(type::text,quantity)) into stock_before from public.stock_movements where company_id=co and item_id=item;
 doc:=public.create_internal_material_withdrawal(co,pg_temp.qid('standalone'),tech,'  QA servicio sin trabajo  ',null,1,p_lines);
 if doc<>pg_temp.qid('standalone') or public.create_internal_material_withdrawal(co,doc,tech,'QA servicio sin trabajo',null,1,p_lines)<>doc then raise exception 'QA idempotent create';end if;
 if (select count(*) from public.documents where id=doc)<>1 then raise exception 'QA duplicate';end if;
 rejected:=false;begin perform public.create_internal_material_withdrawal(co,doc,tech,'Distinto',null,1,p_lines);exception when others then rejected:=true;end;if not rejected then raise exception 'QA divergent retry';end if;
 ctx:=public.get_internal_material_context(co,doc);
 if ctx->>'destination'<>'QA servicio sin trabajo' or ctx->>'service_id' is not null or (ctx->>'linked')::boolean then raise exception 'QA context';end if;
 select * into row_data from public.work_material_rows(co,null) where document_id=doc;
 if row_data.job_id is not null or row_data.service_title<>'QA servicio sin trabajo' or row_data.draft_quantity<>15 or row_data.delivered<>0 then raise exception 'QA standalone listed';end if;
 line:=row_data.line_id;
 if (public.get_internal_material_draft(co,doc)->>'status')<>'BORRADOR' then raise exception 'QA saved draft';end if;
 if (select sum(public.stock_quantity_delta(type::text,quantity)) from public.stock_movements where company_id=co and item_id=item)<>stock_before then raise exception 'QA draft touched stock';end if;
 -- Can edit explicit destination and materials; recipient/link stay stable.
 perform public.update_internal_material_withdrawal(co,doc,'QA destino corregido',p_lines);
 if public.get_internal_material_context(co,doc)->>'destination'<>'QA destino corregido' then raise exception 'QA edit';end if;
 select line_id into line from public.work_material_rows(co,null) where document_id=doc;
 rejected:=false;begin perform public.create_internal_material_withdrawal(co,pg_temp.qid('bad'),tech,'',null,1,p_lines);exception when others then rejected:=true;end;if not rejected then raise exception 'QA blank destination';end if;
 rejected:=false;begin perform public.create_internal_material_withdrawal(co,pg_temp.qid('bad'),tech,'Destino',null,1,jsonb_build_array(jsonb_build_object('item_id',item,'quantity',1.1234,'unit','m')));exception when others then rejected:=true;end;if not rejected then raise exception 'QA invalid quantity';end if;
 if (public.issue_document(doc)).status<>'EMITIDO' then raise exception 'QA issue';end if;
 if (select sum(public.stock_quantity_delta(type::text,quantity)) from public.stock_movements where company_id=co and item_id=item)<>stock_before-15 then raise exception 'QA OUT';end if;
 rejected:=false;begin perform public.update_internal_material_withdrawal(co,doc,'No cambiar',p_lines);exception when others then rejected:=true;end;if not rejected then raise exception 'QA emitted immutable';end if;
 r:=public.save_remito_return_atomic(co,doc,null,jsonb_build_array(jsonb_build_object('origin_line_id',line,'quantity',5)),'QA parcial',true,pg_temp.qid('return1'),null);
 ret:=(r->>'document_id')::uuid;
 if ret is null then ret:=(r->>'documentId')::uuid;end if;
 if ret is null then select id into ret from public.documents where origin_document_id=doc and status='EMITIDO'; end if;
 if public.get_internal_material_context(co,ret)->>'destination'<>'QA destino corregido' then raise exception 'QA return context';end if;
 select * into row_data from public.work_material_rows(co,null) where document_id=doc;
 if (row_data.delivered,row_data.returned,row_data.consumed,row_data.pending) is distinct from (15::numeric,5::numeric,0::numeric,10::numeric) then raise exception 'QA partial';end if;
 perform public.confirm_work_material(line,6,'QA verificación');
 rejected:=false;begin perform public.save_remito_return_atomic(co,doc,null,jsonb_build_array(jsonb_build_object('origin_line_id',line,'quantity',5)),'Exceso',true,pg_temp.qid('return3'),null);exception when others then rejected:=true;end;if not rejected then raise exception 'QA return beyond consumed';end if;
 perform public.confirm_work_material(line,0,'QA corrección consumo');
 perform public.save_remito_return_atomic(co,doc,null,jsonb_build_array(jsonb_build_object('origin_line_id',line,'quantity',10)),'QA totalidad',true,pg_temp.qid('return2'),null);
 select * into row_data from public.work_material_rows(co,null) where document_id=doc;
 if (row_data.delivered,row_data.returned,row_data.pending) is distinct from (15::numeric,15::numeric,0::numeric) then raise exception 'QA complete return';end if;
 if (select sum(public.stock_quantity_delta(type::text,quantity)) from public.stock_movements where company_id=co and item_id=item)<>stock_before then raise exception 'QA IN';end if;
 if exists(select 1 from public.cash_sales where document_id=doc or document_id in(select id from public.documents where origin_document_id=doc)) or exists(select 1 from public.customer_account_entries where document_id=doc or document_id in(select id from public.documents where origin_document_id=doc)) then raise exception 'QA financial side effect';end if;
 rejected:=false;begin perform public.create_document_share_link(doc,null);exception when others then rejected:=true;end;if not rejected then raise exception 'QA public internal share';end if;
 -- The pre-existing linked flow remains valid. New linked flow records independent destination.
 service:=public.save_work_service(co,job,null,'{"title":"QA Servicio","status":"PENDING"}'::jsonb,array[tech]);
 doc2:=public.create_internal_material_withdrawal(co,pg_temp.qid('linked'),tech,'QA otro destino',service,1,p_lines);
 ctx:=public.get_internal_material_context(co,doc2);
 if ctx->>'service_id'<>service::text or ctx->>'job_id'<>job::text or ctx->>'destination'<>'QA otro destino' then raise exception 'QA linked';end if;
 if not exists(select 1 from public.work_material_rows(co,job) where document_id=doc2) or exists(select 1 from public.work_material_rows(co,job) where document_id=doc) then raise exception 'QA linked-only filtering';end if;
 doc2:=public.create_work_material_withdrawal(service,tech,1,p_lines);
 if not (public.get_internal_material_context(co,doc2)->>'historical')::boolean then raise exception 'QA legacy linked compatible';end if;
 if public.get_internal_material_context(co,pg_temp.qid('internal')) is not null or (select internal_remito_type::text from public.documents where id=pg_temp.qid('internal'))<>'CUENTA_CORRIENTE' then raise exception 'QA no legacy reclassification';end if;
 doc2:=public.create_internal_material_withdrawal(co,pg_temp.qid('standalone2'),tech,'QA anulación',null,1,p_lines);
 perform public.issue_document(doc2); perform public.transition_document_status(doc2,'ANULADO');
 if (select sum(public.stock_quantity_delta(type::text,quantity)) from public.stock_movements where company_id=co and item_id=item)<>stock_before then raise exception 'QA annul restores stock';end if;
end $$;
reset role;
select set_config('request.jwt.claim.sub',pg_temp.qid('viewer')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qid('viewer'),'role','authenticated')::text,true);
set local role authenticated;
do $$ begin
 if (public.get_internal_material_capability(pg_temp.qid('company'))->>'can_create')::boolean then raise exception 'QA viewer create';end if;
 if public.get_internal_material_context(pg_temp.qid('company'),pg_temp.qid('standalone'))->>'destination'<>'QA destino corregido' then raise exception 'QA viewer read';end if;
 begin perform public.get_internal_material_context(pg_temp.qid('other'),pg_temp.qid('standalone'));raise exception 'QA cross tenant';exception when insufficient_privilege then null;end;
 begin perform public.create_internal_material_withdrawal(pg_temp.qid('company'),gen_random_uuid(),pg_temp.qid('tech'),'QA',null,1,'[]');raise exception 'QA viewer mutation';exception when insufficient_privilege then null;end;
end $$;
reset role;
select 'PASS: internal destination, standalone + linked, idempotency, stock-only issue/return/annul, historical guard and tenant permissions' as result;
