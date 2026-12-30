-- Synthetic fixture only; run within BEGIN/ROLLBACK after migration 074600.
create temporary table qa_conversion_identity_ids(k text primary key,id uuid not null default gen_random_uuid()) on commit drop;
insert into qa_conversion_identity_ids(k) values ('company'),('actor'),('member'),('item'),('supplier'),('list');
create function pg_temp.qconversion(p text) returns uuid language sql stable as $$select id from qa_conversion_identity_ids where k=p$$;
insert into auth.users(id,email,raw_user_meta_data,aud,role)
 select id,'qa-conversion-identity-'||id||'@example.invalid','{"full_name":"QA conversion"}','authenticated','authenticated'
 from qa_conversion_identity_ids where k='actor';
select set_config('request.jwt.claim.sub',pg_temp.qconversion('actor')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qconversion('actor'),'role','authenticated')::text,true);
insert into public.companies(id,name,slug,status,created_by) values
 (pg_temp.qconversion('company'),'QA conversion identity','qa-conversion-identity-'||pg_temp.qconversion('company'),'ACTIVE',pg_temp.qconversion('actor'));
insert into public.company_users(id,user_id,company_id,status) values
 (pg_temp.qconversion('member'),pg_temp.qconversion('actor'),pg_temp.qconversion('company'),'ACTIVE');
insert into public.company_user_permissions(company_user_id,permission_id,effect)
 select pg_temp.qconversion('member'),id,'ALLOW' from public.permissions;
insert into public.items(id,company_id,name,sku,unit,category,created_by) values
 (pg_temp.qconversion('item'),pg_temp.qconversion('company'),'QA producto original','70001','m','QA',pg_temp.qconversion('actor'));
insert into public.suppliers(id,company_id,name) values(pg_temp.qconversion('supplier'),pg_temp.qconversion('company'),'QA supplier');
insert into public.price_lists(id,company_id,supplier_id,name,created_by,flete_pct,utilidad_pct,impuesto_pct)
 values(pg_temp.qconversion('list'),pg_temp.qconversion('company'),pg_temp.qconversion('supplier'),'QA conversion prices',pg_temp.qconversion('actor'),10,55,21);
grant select on qa_conversion_identity_ids to authenticated;
grant execute on function pg_temp.qconversion(text) to authenticated;
set local role authenticated;
do $$
declare
 c uuid:=pg_temp.qconversion('company'); i uuid:=pg_temp.qconversion('item'); l uuid:=pg_temp.qconversion('list');
 pure_manual uuid; mixed uuid; pure_catalog uuid; wrong_unit uuid; target uuid; manual_line uuid; source uuid;
 before_lines jsonb; blocked boolean; row_count integer;
 h jsonb:=jsonb_build_object('doc_type','PRESUPUESTO','point_of_sale',1,'customer_kind','GENERAL','customer_name','Cliente ocasional','payment_terms','Contado','subtotal',100,'tax_total',21,'total',121);
 m jsonb:=jsonb_build_object('item_id',null,'description','QA producto manual','unit','m','quantity',1,'unit_price',121,'line_total',121,'tax_pct',21,'pricing_mode','MANUAL_PRICE','suggested_unit_price',121);
 cat jsonb;
begin
 perform public.update_item_base_cost(c,i,100);
 cat:=m||jsonb_build_object('item_id',i,'sku_snapshot','70001','description','QA producto original');
 pure_manual:=public.save_document_draft_atomic(c,null,h,jsonb_build_array(m));
 mixed:=public.save_document_draft_atomic(c,null,h||jsonb_build_object('price_list_id',l,'subtotal',200,'tax_total',42,'total',242),jsonb_build_array(m,cat));
 pure_catalog:=public.save_document_draft_atomic(c,null,h||jsonb_build_object('price_list_id',l),jsonb_build_array(cat));
 wrong_unit:=public.save_document_draft_atomic(c,null,h||jsonb_build_object('price_list_id',l),jsonb_build_array(cat));
 foreach source in array array[pure_manual,mixed,pure_catalog,wrong_unit] loop
   perform public.transition_document_status(source,'ENVIADO');
 end loop;
 update public.items set sku='70002',name='QA nombre nuevo',unit='un' where id=i and company_id=c;
 blocked:=false;
 begin perform public.approve_budget_create_remito_with_links(c,wrong_unit,l,'[]'::jsonb);
 exception when check_violation then blocked:=true; end;
 if not blocked or (select status from public.documents where id=wrong_unit)<>'ENVIADO'
   or exists(select 1 from public.documents where source_document_id=wrong_unit) then raise exception 'QA changed unit must block conversion';end if;
 update public.items set unit='m' where id=i and company_id=c;
 foreach source in array array[pure_manual,mixed,pure_catalog] loop
   select jsonb_agg(to_jsonb(dl) order by dl.line_order) into before_lines from public.document_lines dl where document_id=source;
   select id into manual_line from public.document_lines where document_id=source and item_id is null limit 1;
   target:=public.approve_budget_create_remito_with_links(c,source,l,
     case when manual_line is null then '[]'::jsonb else jsonb_build_array(jsonb_build_object('line_id',manual_line,'item_id',i)) end);
   if target is distinct from public.approve_budget_create_remito_with_links(c,source,l,'[]'::jsonb) then raise exception 'QA idempotent conversion'; end if;
   if before_lines is distinct from (select jsonb_agg(to_jsonb(dl) order by dl.line_order) from public.document_lines dl where document_id=source) then raise exception 'QA original lines mutated'; end if;
   if exists(select 1 from public.document_lines old join public.document_lines new on new.document_id=target and new.line_order=old.line_order where old.document_id=source and
      (new.sku_snapshot is distinct from case when old.item_id is null then '70002' else '70001' end
       or new.description is distinct from old.description or new.unit is distinct from old.unit or new.quantity is distinct from old.quantity
       or new.unit_price is distinct from old.unit_price or new.line_total is distinct from old.line_total or new.tax_pct is distinct from old.tax_pct or new.item_id<>i))
    then raise exception 'QA conversion identity differs'; end if;
   select count(*) into row_count from public.document_lines where document_id=target;
   if row_count<>(select count(*) from public.document_lines where document_id=source) then raise exception 'QA lines lost'; end if;
   if not exists(select 1 from public.documents d join public.documents s on s.id=source where d.id=target and d.status='BORRADOR' and d.doc_type='REMITO'
      and d.subtotal=s.subtotal and d.tax_total=s.tax_total and d.total=s.total and s.status='APROBADO') then raise exception 'QA status/amount changed';end if;
 end loop;
 if exists(select 1 from public.stock_movements where company_id=c) then raise exception 'QA stock changed before issue';end if;
end $$;
reset role;
select 'PASS 074600: pure manual, mixed and pure catalog conversion, renamed SKU, quantity/unit guard, historical source/idempotency/amts/stock preserved' as result;
