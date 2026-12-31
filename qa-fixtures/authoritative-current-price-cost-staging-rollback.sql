-- Synthetic data only; run inside an outer BEGIN/ROLLBACK after 076500 and 076800.
create temporary table qa_price_ids(k text primary key,id uuid not null default gen_random_uuid()) on commit drop;
insert into qa_price_ids(k) values ('company'),('other'),('actor'),('viewer'),('member'),('view_member'),('other_member'),('item'),('other_item'),('cheap'),('free'),('known_zero'),('supplier'),('supplier2'),('list1'),('list2'),('otherlist');
create function pg_temp.qprice(p text) returns uuid language sql stable as $$select id from qa_price_ids where k=p$$;
insert into auth.users(id,email,raw_user_meta_data,aud,role)
 select id,'qa-pricing-'||id||'@example.invalid','{"full_name":"QA precios"}','authenticated','authenticated'
 from qa_price_ids where k in ('actor','viewer');
select set_config('request.jwt.claim.sub',pg_temp.qprice('actor')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qprice('actor'),'role','authenticated')::text,true);
insert into public.companies(id,name,slug,status,created_by)
 select id,'QA precios '||k,'qa-pricing-'||id,'ACTIVE',pg_temp.qprice('actor')
 from qa_price_ids where k in ('company','other');
insert into public.company_users(id,user_id,company_id,status) values
 (pg_temp.qprice('member'),pg_temp.qprice('actor'),pg_temp.qprice('company'),'ACTIVE'),
 (pg_temp.qprice('view_member'),pg_temp.qprice('viewer'),pg_temp.qprice('company'),'ACTIVE'),
 (pg_temp.qprice('other_member'),pg_temp.qprice('actor'),pg_temp.qprice('other'),'ACTIVE');
insert into public.company_user_permissions(company_user_id,permission_id,effect)
 select pg_temp.qprice('member'),id,'ALLOW' from public.permissions;
insert into public.company_user_permissions(company_user_id,permission_id,effect)
 select pg_temp.qprice('view_member'),id,'ALLOW' from public.permissions where code in ('price_lists.view','stock.view');
insert into public.items(id,company_id,name,sku,unit,category,created_by) values
 (pg_temp.qprice('item'),pg_temp.qprice('company'),'QA margen','10011','un','QA',pg_temp.qprice('actor')),
 (pg_temp.qprice('cheap'),pg_temp.qprice('company'),'QA barato','10012','un','QA',pg_temp.qprice('actor')),
 (pg_temp.qprice('free'),pg_temp.qprice('company'),'QA sin costo','10013','un','QA',pg_temp.qprice('actor')),
 (pg_temp.qprice('known_zero'),pg_temp.qprice('company'),'QA bonificado','10015','un','QA',pg_temp.qprice('actor')),
 (pg_temp.qprice('other_item'),pg_temp.qprice('other'),'QA otro','10014','un','QA',pg_temp.qprice('actor'));
insert into public.suppliers(id,company_id,name) values
 (pg_temp.qprice('supplier'),pg_temp.qprice('company'),'QA proveedor'),
 (pg_temp.qprice('supplier2'),pg_temp.qprice('other'),'QA proveedor otro');
insert into public.company_settings(company_id,price_rounding_enabled,price_rounding_increment)
 values(pg_temp.qprice('company'),true,500) on conflict(company_id) do update set price_rounding_enabled=true,price_rounding_increment=500;
insert into public.price_lists(id,company_id,supplier_id,name,created_by,flete_pct,utilidad_pct,impuesto_pct) values
 (pg_temp.qprice('list1'),pg_temp.qprice('company'),pg_temp.qprice('supplier'),'QA principal',pg_temp.qprice('actor'),10,20,10),
 (pg_temp.qprice('list2'),pg_temp.qprice('company'),pg_temp.qprice('supplier'),'QA otra lista',pg_temp.qprice('actor'),10,20,10),
 (pg_temp.qprice('otherlist'),pg_temp.qprice('other'),pg_temp.qprice('supplier2'),'QA lista externa',pg_temp.qprice('actor'),10,20,10);
delete from public.company_users where id=pg_temp.qprice('other_member') and company_id=pg_temp.qprice('other');
grant select on qa_price_ids to authenticated; grant execute on function pg_temp.qprice(text) to authenticated;
set local role authenticated;
do $$declare c uuid:=pg_temp.qprice('company'); l uuid:=pg_temp.qprice('list1'); zero uuid:=pg_temp.qprice('known_zero'); unknown uuid:=pg_temp.qprice('free'); v jsonb;
begin
 perform public.update_item_base_cost(c,pg_temp.qprice('item'),1000);
 perform public.update_item_base_cost(c,pg_temp.qprice('cheap'),100);
 perform public.update_item_base_cost(c,zero,0);
 if not exists(select 1 from public.item_pricing_base where company_id=c and item_id=zero and cost_known and base_cost=0)
 or exists(select 1 from public.item_pricing_base where company_id=c and item_id=unknown and cost_known) then raise exception 'QA provenance';end if;
 update public.price_list_items set manual_price_enabled=true,final_price_override=1210 where company_id=c and price_list_id=l and item_id in (zero,unknown);
 v:=public.get_price_list_metrics(c,l,false,0)->'marginSummary';
 if (v->>'evaluableCount')::int<>3 or (v->>'missingCostCount')::int<>1 or abs((v->>'averageMarginPct')::numeric-(19.3333333333333+16.6666666666667+100)/3)>0.001 then raise exception 'QA zero margin metrics %',v;end if;
 v:=public.list_pricing_items_page(c,l,'QA bonificado',1,10,'all');
 if v->'items'->0->>'cost_known' is distinct from 'true' or (v->'items'->0->>'base_cost')::numeric<>0 or (v->'items'->0->>'final_price_override')::numeric<>1210 then raise exception 'QA price list explicit zero %',v;end if;
 v:=public.list_pricing_items_page(c,l,'QA sin costo',1,10,'all');
 if v->'items'->0->>'cost_known' is distinct from 'false' then raise exception 'QA price list unknown %',v;end if;
 v:=public.list_items_page(c,'QA sin costo','active','all','all','all','name','asc',1,10);
 if v->'items'->0->>'cost_known' is distinct from 'false' or jsonb_typeof(v->'items'->0->'base_cost')<>'null' then raise exception 'QA catalog unknown %',v;end if;
 v:=public.list_items_page(c,'QA bonificado','active','all','all','all','name','asc',1,10);
 if v->'items'->0->>'cost_known' is distinct from 'true' or (v->'items'->0->>'base_cost')::numeric<>0 then raise exception 'QA catalog zero %',v;end if;
 v:=public.search_quick_prices(c,l,'QA bonificado',1);
 if v->'items'->0->>'cost_known' is distinct from 'true' or (v->'items'->0->>'final_price_override')::numeric<>1210 then raise exception 'QA quick known zero %',v;end if;
 v:=public.search_quick_prices(c,l,'QA sin costo',1);
 if v->'items'->0->>'cost_known' is distinct from 'false' or (v->'items'->0->>'final_price_override')::numeric<>1210 then raise exception 'QA quick manual independent %',v;end if;
end $$;
reset role;
-- Only synthetic historical drift: verify unchecked stale price snapshots are not shown as formula-current.
update public.price_list_items set base_cost=95, calculated_price=123,needs_recalculation=false where company_id=pg_temp.qprice('company') and price_list_id=pg_temp.qprice('list1') and item_id=pg_temp.qprice('cheap');
set local role authenticated;
do $$declare c uuid:=pg_temp.qprice('company'); l uuid:=pg_temp.qprice('list1'); v jsonb;begin
 v:=public.search_quick_prices(c,l,'QA barato',1);
 if v->'items'->0->>'needs_recalculation' is distinct from 'true' then raise exception 'QA quick stale %',v;end if;
 v:=public.list_pricing_items_page(c,l,'QA barato',1,10,'all');
 if v->'items'->0->>'needs_recalculation' is distinct from 'true' then raise exception 'QA list stale %',v;end if;
end $$;
reset role;
select set_config('request.jwt.claim.sub',pg_temp.qprice('viewer')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qprice('viewer'),'role','authenticated')::text,true);
set local role authenticated;
do $$declare c uuid:=pg_temp.qprice('company'); l uuid:=pg_temp.qprice('list1'); v jsonb;begin
 v:=public.list_pricing_items_page(c,l,'QA bonificado',1,10,'all');
 if v->'items'->0->>'cost_known' is distinct from 'true' then raise exception 'QA readonly known zero %',v;end if;
 begin perform public.list_pricing_items_page(pg_temp.qprice('other'),pg_temp.qprice('otherlist'),'',1,10,'all');raise exception 'QA other tenant';exception when insufficient_privilege then null;end;
end $$;
reset role;
select 'PASS: authoritative cost provenance, explicit zero margin, manual independent from unknown, stale quick/list formulas, readonly tenant scope' result;
