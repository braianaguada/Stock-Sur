-- Synthetic QA only; execute with 076500 inside an outer transaction ending ROLLBACK.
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
declare c uuid:=pg_temp.qdc('company'); u uuid:=pg_temp.qdc('unknown'); z uuid:=pg_temp.qdc('zero'); p uuid:=pg_temp.qdc('positive'); l uuid:=pg_temp.qdc('list');
 quote_id uuid; target uuid; mixed uuid; mixed_target uuid; duplicate_id uuid; ret_id uuid; origin_line uuid; manual_id uuid; result jsonb; comp public.documents; blocked boolean;
 h jsonb:=jsonb_build_object('doc_type','PRESUPUESTO','point_of_sale',1,'customer_kind','GENERAL','customer_id',pg_temp.qdc('customer'),'customer_name','QA Cliente','payment_terms','Contado','price_list_id',l,'subtotal',300,'tax_total',63,'total',363);
 lu jsonb; lz jsonb; lp jsonb; lm jsonb;
begin
 if (select cost_known from public.item_pricing_base where company_id=c and item_id=u) is distinct from false then raise exception 'QA initial default zero not unknown';end if;
 perform public.update_item_base_cost(c,z,0);
 perform public.update_item_base_cost(c,p,100);
 if (select cost_known from public.item_pricing_base where company_id=c and item_id=z) is distinct from true
 or (select cost_known from public.item_pricing_base where company_id=c and item_id=p) is distinct from true then raise exception 'QA explicit cost provenance';end if;
 update public.price_list_items set manual_price_enabled=true,final_price_override=121 where company_id=c and price_list_id=l and item_id=u;
 lu:=jsonb_build_object('item_id',u,'sku_snapshot','77001','description','QA desconocido','unit','m','quantity',1,'unit_price',121,'line_total',121,'tax_pct',21,'pricing_mode','MANUAL_PRICE','suggested_unit_price',121,'base_cost_snapshot',999,'base_cost_snapshot_known',true);
 lz:=lu||jsonb_build_object('item_id',z,'sku_snapshot','77002','description','QA cero explícito');
 lp:=lu||jsonb_build_object('item_id',p,'sku_snapshot','77003','description','QA costo conocido');
 quote_id:=public.save_document_draft_atomic(c,null,h,jsonb_build_array(lu,lz,lp));
 if not exists(select 1 from public.document_lines where document_id=quote_id and item_id=u and base_cost_snapshot is null and not base_cost_snapshot_known)
 or not exists(select 1 from public.document_lines where document_id=quote_id and item_id=z and base_cost_snapshot=0 and base_cost_snapshot_known)
 or not exists(select 1 from public.document_lines where document_id=quote_id and item_id=p and base_cost_snapshot=100 and base_cost_snapshot_known)
 then raise exception 'QA server must derive actual cost provenance, not client';end if;
 blocked:=false;begin perform public.save_document_draft_atomic(c,null,h||jsonb_build_object('subtotal',100,'tax_total',21,'total',121),jsonb_build_array(lu||jsonb_build_object('pricing_mode','MANUAL_MARGIN')));exception when invalid_parameter_value then blocked:=true;end;
 if not blocked then raise exception 'QA unknown cost manual margin allowed';end if;
 perform public.update_item_base_cost(c,z,500);
 perform public.save_document_draft_atomic(c,quote_id,h||jsonb_build_object('subtotal',400,'tax_total',84,'total',484),jsonb_build_array(lu,lz||jsonb_build_object('quantity',2,'line_total',242),lp));
 if not exists(select 1 from public.document_lines where document_id=quote_id and item_id=z and quantity=2 and base_cost_snapshot=0 and base_cost_snapshot_known) then raise exception 'QA quantity edit changed old cost snapshot';end if;
 perform public.transition_document_status(quote_id,'ENVIADO');
 target:=public.approve_budget_create_remito(quote_id);
 if not exists(select 1 from public.document_lines where document_id=target and item_id=z and base_cost_snapshot=0 and base_cost_snapshot_known)
 or not exists(select 1 from public.document_lines where document_id=target and item_id=u and base_cost_snapshot is null and not base_cost_snapshot_known) then raise exception 'QA conversion lost provenance';end if;
 comp:=public.duplicate_document(target);duplicate_id:=comp.id;
 if not exists(select 1 from public.document_lines where document_id=duplicate_id and item_id=z and base_cost_snapshot=0 and base_cost_snapshot_known) then raise exception 'QA duplicate lost provenance';end if;
 perform public.issue_document(target);
 select id into origin_line from public.document_lines where document_id=target and item_id=z;
 result:=public.save_remito_return_atomic(c,target,null,jsonb_build_array(jsonb_build_object('origin_line_id',origin_line,'quantity',1)),'QA retorno',true,gen_random_uuid(),null);
 ret_id:=coalesce(result->>'documentId',result->>'document_id')::uuid;
 if not exists(select 1 from public.document_lines where document_id=ret_id and item_id=z and base_cost_snapshot=0 and base_cost_snapshot_known) then raise exception 'QA return lost provenance';end if;
 lm:=jsonb_build_object('description','QA manual','unit','m','quantity',1,'unit_price',121,'line_total',121,'tax_pct',21,'pricing_mode','MANUAL_PRICE','suggested_unit_price',121);
 mixed:=public.save_document_draft_atomic(c,null,h||jsonb_build_object('subtotal',200,'tax_total',42,'total',242),jsonb_build_array(lp,lm));
 perform public.transition_document_status(mixed,'ENVIADO');
 select id into manual_id from public.document_lines where document_id=mixed and item_id is null;
 mixed_target:=public.approve_budget_create_remito_with_links(c,mixed,l,jsonb_build_array(jsonb_build_object('line_id',manual_id,'item_id',z)));
 if not exists(select 1 from public.document_lines where document_id=mixed_target and item_id=p and base_cost_snapshot=100 and base_cost_snapshot_known)
 or not exists(select 1 from public.document_lines where document_id=mixed_target and item_id=z and base_cost_snapshot is null and base_cost_snapshot_known is null) then raise exception 'QA mixed conversion provenance';end if;
 perform set_config('qa.cost.target',target::text,true);
 perform set_config('qa.cost.return',ret_id::text,true);
end $$;
reset role;
do $$
declare c uuid:=pg_temp.qdc('company'); z uuid:=pg_temp.qdc('zero'); u uuid:=pg_temp.qdc('unknown'); target uuid:=current_setting('qa.cost.target')::uuid; ret_id uuid:=current_setting('qa.cost.return')::uuid;
begin
 if not exists(select 1 from public._dashboard_analysis_lines(c,current_date-1,current_date+1,null) where document_id=target and item_id=z and cost=0)
 or not exists(select 1 from public._dashboard_analysis_lines(c,current_date-1,current_date+1,null) where document_id=ret_id and item_id=z and cost=0)
 or not exists(select 1 from public._dashboard_analysis_lines(c,current_date-1,current_date+1,null) where document_id=target and item_id=u and cost is null)
 then raise exception 'QA analytics explicit zero/partial unknown cost';end if;
end $$;
select 'PASS 076500: unknown/default zero, explicit zero, positive, server derived snapshot, quantity edit, standard and mixed conversion, duplicate, return and dashboard' as result;
