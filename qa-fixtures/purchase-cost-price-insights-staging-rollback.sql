-- Synthetic only, run inside enclosing BEGIN/ROLLBACK after exact 069 candidate.

create temporary table qa_purchase_ids(k text primary key,id uuid not null default gen_random_uuid()) on commit drop;
insert into qa_purchase_ids(k) values ('company'),('other'),('actor'),('viewer'),('member'),('view_member'),('item'),('usd_item'),('supplier'),('order'),('close_order'),('line'),('usd_line'),('close_line'),('req1'),('req2'),('req3'),('req4');
create function pg_temp.qid(p text) returns uuid language sql stable as $$select id from qa_purchase_ids where k=p$$;
insert into auth.users(id,email,raw_user_meta_data,aud,role) select id,'qa-purchase-'||id||'@example.invalid','{"full_name":"QA Compra"}','authenticated','authenticated' from qa_purchase_ids where k in ('actor','viewer');
select set_config('request.jwt.claim.sub',pg_temp.qid('actor')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qid('actor'),'role','authenticated')::text,true);
insert into public.companies(id,name,slug,status,created_by) select id,'QA Compra '||k,'qa-purchase-'||id,'ACTIVE',pg_temp.qid('actor') from qa_purchase_ids where k in ('company','other');
insert into public.company_users(id,user_id,company_id,status) values(pg_temp.qid('member'),pg_temp.qid('actor'),pg_temp.qid('company'),'ACTIVE'),(pg_temp.qid('view_member'),pg_temp.qid('viewer'),pg_temp.qid('company'),'ACTIVE');
insert into public.company_user_permissions(company_user_id,permission_id,effect) select pg_temp.qid('member'),id,'ALLOW' from public.permissions;
insert into public.company_user_permissions(company_user_id,permission_id,effect) select pg_temp.qid('view_member'),id,'ALLOW' from public.permissions where code in ('suppliers.view','stock.view');
insert into public.items(id,company_id,name,sku,unit,category,created_by) values(pg_temp.qid('item'),pg_temp.qid('company'),'QA manguera','10001','m','QA',pg_temp.qid('actor')),(pg_temp.qid('usd_item'),pg_temp.qid('company'),'QA tubo','10002','m','QA',pg_temp.qid('actor'));
insert into public.suppliers(id,company_id,name) values(pg_temp.qid('supplier'),pg_temp.qid('company'),'QA Proveedor');

insert into qa_purchase_ids(k) values('price_list');
insert into public.company_settings(company_id,price_rounding_enabled,price_rounding_increment) values(pg_temp.qid('company'),false,500) on conflict(company_id) do update set price_rounding_enabled=false,price_rounding_increment=500;
insert into public.price_lists(id,company_id,supplier_id,name,created_by,flete_pct,utilidad_pct,impuesto_pct) values(pg_temp.qid('price_list'),pg_temp.qid('company'),pg_temp.qid('supplier'),'QA lista precio',pg_temp.qid('actor'),10,55,21);
insert into public.supplier_purchase_orders(id,company_id,supplier_id,order_number,status,supplier_name_snapshot,totals_by_currency,created_by) values(pg_temp.qid('order'),pg_temp.qid('company'),pg_temp.qid('supplier'),101,'SENT','QA Proveedor','{"ARS":900000}',pg_temp.qid('actor'));
insert into public.supplier_purchase_order_lines(id,company_id,purchase_order_id,line_order,product_name_snapshot,raw_description_snapshot,quantity,currency,unit_cost) values(pg_temp.qid('line'),pg_temp.qid('company'),pg_temp.qid('order'),1,'QA manguera','Rollo 100m',9,'ARS',100000);
grant select on qa_purchase_ids to authenticated; grant execute on function pg_temp.qid(text) to authenticated;
set local role authenticated;
do $$declare c uuid:=pg_temp.qid('company'); i uuid:=pg_temp.qid('item'); li uuid:=pg_temp.qid('price_list'); r jsonb; hist jsonb; source jsonb; begin
perform public.register_purchase_order_receipt(c,pg_temp.qid('order'),pg_temp.qid('req1'),'QA lote 500',jsonb_build_array(jsonb_build_object('order_line_id',pg_temp.qid('line'),'item_id',i,'quantity',5,'conversion_factor',100,'stock_unit','m','sku','10001','currency','ARS','net_cost_per_order_unit',100000,'exchange_rate',1)));
perform public.register_purchase_order_receipt(c,pg_temp.qid('order'),pg_temp.qid('req2'),'QA lote 400',jsonb_build_array(jsonb_build_object('order_line_id',pg_temp.qid('line'),'item_id',i,'quantity',4,'conversion_factor',100,'stock_unit','m','sku','10001','currency','ARS','net_cost_per_order_unit',120000,'exchange_rate',1)));
r:=public.get_stock_purchase_valuation(c);
if (r->>'known_value')::numeric is distinct from 980000 or (r->>'known_items')::int<>1 or (r->>'unreconciled_items')::int<>0 then raise exception 'QA valuation 900m %',r;end if;
source:=public.list_item_purchase_lot_sources(c,i);
if jsonb_array_length(source)<>2 or not exists(select 1 from jsonb_array_elements(source) x where x->>'reference'='QA lote 500') then raise exception 'QA source links';end if;
perform public.update_item_base_cost(c,i,1000);
perform public.update_item_base_cost(c,i,1200);
insert into public.stock_movements(company_id,item_id,type,quantity,created_by) values(c,i,'OUT',600,pg_temp.qid('actor')),(c,pg_temp.qid('usd_item'),'IN',7,pg_temp.qid('actor'));
r:=public.get_stock_purchase_valuation(c);
if (r->>'known_value')::numeric is distinct from 360000 or (r->>'unvalued_items')::int<>1 then raise exception 'QA FIFO remaining and unknown %',r;end if;
end $$;
reset role;
-- Synthetic rows only: set definite formula, then manual override, then rounding and revert.
update public.price_list_items set base_cost=1200,calculated_price=2475.66,needs_recalculation=false,manual_price_enabled=false,final_price_override=null where price_list_id=pg_temp.qid('price_list') and item_id=pg_temp.qid('item');
update public.price_list_items set manual_price_enabled=true,final_price_override=999 where price_list_id=pg_temp.qid('price_list') and item_id=pg_temp.qid('item');
update public.company_settings set price_rounding_enabled=true,price_rounding_increment=500 where company_id=pg_temp.qid('company');
update public.price_list_items set manual_price_enabled=false,final_price_override=null where price_list_id=pg_temp.qid('price_list') and item_id=pg_temp.qid('item');
set local role authenticated;
do $$declare hist jsonb:=public.list_item_purchase_price_history(pg_temp.qid('company'),pg_temp.qid('item'),pg_temp.qid('price_list'),90,250); begin
if not exists(select 1 from jsonb_array_elements(hist->'rows') x where (x->>'effective_price')::numeric=999 and (x->>'manual_price_enabled')::bool) or not exists(select 1 from jsonb_array_elements(hist->'rows') x where (x->>'effective_price')::numeric=2500 and not (x->>'manual_price_enabled')::bool) then raise exception 'QA effective history snapshots';end if;
begin perform 1 from public.item_purchase_price_events;raise exception 'QA raw rows accessible';exception when insufficient_privilege then null;end;
end $$;
reset role;
select set_config('request.jwt.claim.sub',pg_temp.qid('viewer')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qid('viewer'),'role','authenticated')::text,true);
set local role authenticated;
do $$begin
begin perform public.list_item_purchase_price_history(pg_temp.qid('company'),pg_temp.qid('item'),pg_temp.qid('price_list'),90,250);raise exception 'QA unauthorized prices';exception when insufficient_privilege then null;end;
if (public.get_stock_purchase_valuation(pg_temp.qid('company'))->>'known_value')::numeric is distinct from 360000 then raise exception 'QA read stock';end if;
begin perform public.get_stock_purchase_valuation(pg_temp.qid('other'));raise exception 'QA unauthorized tenant';exception when insufficient_privilege then null;end;
end $$;
reset role;
select 'PASS: 900m $980000 -> FIFO 300m $360000, source order, unknown stock, actual price history/manual/rounding and permission separation' as result;
