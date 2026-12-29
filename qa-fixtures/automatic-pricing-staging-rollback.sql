-- Run under a privileged test connection within a BEGIN/ROLLBACK wrapper after 069500.
create temporary table qa_price_ids(k text primary key,id uuid not null default gen_random_uuid()) on commit drop;
insert into qa_price_ids(k) values ('company'),('other'),('actor'),('viewer'),('member'),('view_member'),('other_member'),('item'),('other_item'),('cheap'),('free'),('supplier'),('supplier2'),('list1'),('list2'),('otherlist');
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
do $$ declare c uuid:=pg_temp.qprice('company'); i uuid:=pg_temp.qprice('item'); l uuid:=pg_temp.qprice('list1'); v jsonb; summary jsonb;begin
 perform public.update_item_base_cost(c,i,1000);
 perform public.update_item_base_cost(c,pg_temp.qprice('cheap'),100);
 if (select count(*) from public.price_list_items where company_id=c and item_id=i and calculated_price=1452 and not needs_recalculation)<>2 then raise exception 'QA automatic both lists'; end if;
 -- Persisted formula is 1452, display 1500; net margin = (1500 / 1.1 - 1100)/(1500 / 1.1) = 19.333... .
 v:=public.list_pricing_items_page(c,l,'',1,10,'all');
 if (v->>'totalItems')::int<>3 then raise exception 'QA list page %',v;end if;
 summary:=public.get_price_list_metrics(c,l,false,0)->'marginSummary';
 if (summary->>'evaluableCount')::int<>2 or (summary->>'missingCostCount')::int<>1 or
 abs((summary->>'averageMarginPct')::numeric-(19.3333333333333+16.6666666666667)/2)>0.001 then
 raise exception 'QA metrics use authoritative rounding, not client flags %',summary;end if;
end $$;
reset role;
-- Simulate historical drift where the pending flag was false, and a missing row; only test records.
update public.price_list_items set base_cost=900,calculated_price=1222,needs_recalculation=false,
 final_price_override=999,manual_price_enabled=true,manual_price_note='QA mantener'
 where price_list_id=pg_temp.qprice('list1') and item_id=pg_temp.qprice('item');
delete from public.price_list_items where price_list_id=pg_temp.qprice('list2') and item_id=pg_temp.qprice('item');
set local role authenticated;
do $$ declare c uuid:=pg_temp.qprice('company'); i uuid:=pg_temp.qprice('item'); l uuid:=pg_temp.qprice('list1'); v jsonb;begin
 v:=public.get_price_list_metrics(c,l,true,500);
 if not exists(select 1 from jsonb_array_elements(v->'counts') x where x->>'price_list_id'=l::text and (x->>'pending')::int=1)
 or not exists(select 1 from jsonb_array_elements(v->'counts') x where x->>'price_list_id'=pg_temp.qprice('list2')::text and (x->>'pending')::int=1)
 then raise exception 'QA false UPDATED and missing row must be detected %',v;end if;
 perform public.update_item_base_cost(c,i,1000);
 if (select count(*) from public.price_list_items where company_id=c and item_id=i and calculated_price=1452 and not needs_recalculation)<>2 then raise exception 'QA same cost repairs drift';end if;
 if not exists(select 1 from public.price_list_items where company_id=c and price_list_id=l and item_id=i and manual_price_enabled and final_price_override=999 and manual_price_note='QA mantener') then raise exception 'QA manual price retained';end if;
 if (select count(*) from public.item_pricing_base_history where company_id=c and item_id=i)<>1 then raise exception 'QA fake cost history';end if;
 update public.price_lists set utilidad_pct=30,updated_by=pg_temp.qprice('actor') where id=l and company_id=c;
 if not exists(select 1 from public.price_list_items where company_id=c and item_id=i and price_list_id=l and calculated_price=1573 and manual_price_enabled and final_price_override=999 and not needs_recalculation) then raise exception 'QA config trigger preserved override';end if;
 if not exists(select 1 from public.price_list_items where company_id=c and item_id=i and price_list_id=pg_temp.qprice('list2') and calculated_price=1452) then raise exception 'QA unrelated list changed';end if;
 update public.price_list_items set manual_price_enabled=false,final_price_override=null where company_id=c and price_list_id=l and item_id=i;
 v:=public.list_item_purchase_price_history(c,i,l,90,250);
 if not exists(select 1 from jsonb_array_elements(v->'rows') x where (x->>'effective_price')::numeric=999)
 or not exists(select 1 from jsonb_array_elements(v->'rows') x where (x->>'effective_price')::numeric=1500 and not (x->>'manual_price_enabled')::bool) then raise exception 'QA price history %',v;end if;
 if public.recalculate_price_list(l,null)<>0 then raise exception 'QA unnecessary recalculation';end if;
 begin perform public.update_item_base_cost(pg_temp.qprice('other'),pg_temp.qprice('other_item'),777);raise exception 'QA cross-company cost permission';exception when insufficient_privilege then null;end;
end $$;
reset role;
do $$begin
 if not exists(select 1 from public.price_list_items where price_list_id=pg_temp.qprice('otherlist') and item_id=pg_temp.qprice('other_item') and calculated_price=0) then raise exception 'QA other company modified';end if;
 if public._purchase_effective_price(245.57,false,null,true,false,true,500) is distinct from 245.57 then raise exception 'QA positive price became zero';end if;
 if public._purchase_effective_price(0,true,0,true,false,true,500) is distinct from 0 then raise exception 'QA explicit zero manual override changed';end if;
end $$;
select set_config('request.jwt.claim.sub',pg_temp.qprice('viewer')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qprice('viewer'),'role','authenticated')::text,true);
set local role authenticated;
do $$begin
 begin perform public.update_item_base_cost(pg_temp.qprice('company'),pg_temp.qprice('item'),500);raise exception 'QA readonly wrote cost';exception when insufficient_privilege then null;end;
 begin perform public.recalculate_price_list(pg_temp.qprice('list1'),null);raise exception 'QA readonly recalculated';exception when insufficient_privilege then null;end;
 if (public.get_price_list_metrics(pg_temp.qprice('company'),pg_temp.qprice('list1'),false,0)->'marginSummary'->>'evaluableCount')::int<>2 then raise exception 'QA view permission metrics';end if;
end $$;
reset role;
select 'PASS: stale unflagged rows repaired, automatic cost/config, manual override, positive safe rounding, rounded net margin, history, same-cost no false history and tenant permissions' as result;

