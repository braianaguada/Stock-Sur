-- Phase 1 of smart purchasing: confirmed lot value, source links and forward-only sale price history.
-- No historical sale prices are reconstructed. The first point is the actual migration-time baseline.
begin;

create table public.item_purchase_price_events (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null references public.companies(id) on delete cascade,
 item_id uuid not null,
 price_list_id uuid not null,
 list_name text not null,
 captured_at timestamptz not null default clock_timestamp(),
 event_kind text not null check(event_kind in ('BASELINE','ROW','LIST_CONFIG','ROUNDING','REMOVED')),
 active boolean not null,
 base_cost numeric,
 freight_pct numeric,
 gain_pct numeric,
 tax_pct numeric,
 calculated_price numeric,
 manual_price_enabled boolean not null,
 manual_override numeric,
 pending boolean not null,
 rounding_enabled boolean not null,
 rounding_increment numeric,
 effective_price numeric
);
create index item_purchase_price_events_lookup_idx
 on public.item_purchase_price_events(company_id,item_id,price_list_id,captured_at desc,id desc);
alter table public.item_purchase_price_events enable row level security;
revoke all on public.item_purchase_price_events from public,anon,authenticated;

create function public._purchase_effective_price(p_formula numeric,p_manual boolean,p_override numeric,
 p_active boolean,p_pending boolean,p_round boolean,p_increment numeric)
returns numeric language sql immutable set search_path=pg_catalog,public as $$
 select case when not coalesce(p_active,false) then null
  when coalesce(p_manual,false) and p_override>=0 and p_override<'Infinity'::numeric then p_override
  when coalesce(p_pending,true) or p_formula is null or p_formula<0 or p_formula>='Infinity'::numeric then null
  when coalesce(p_round,false) and p_increment in (100,500,1000) then round(p_formula/p_increment)*p_increment
  else p_formula end
$$;
revoke all on function public._purchase_effective_price(numeric,boolean,numeric,boolean,boolean,boolean,numeric) from public,anon,authenticated;

create function public._capture_purchase_price_events(p_company uuid,p_item uuid,p_list uuid,p_kind text)
returns void language sql security definer set search_path=pg_catalog,public as $$
 insert into public.item_purchase_price_events(company_id,item_id,price_list_id,list_name,event_kind,active,base_cost,
  freight_pct,gain_pct,tax_pct,calculated_price,manual_price_enabled,manual_override,pending,
  rounding_enabled,rounding_increment,effective_price)
 select r.company_id,r.item_id,r.price_list_id,l.name,p_kind,r.is_active and p_kind<>'REMOVED',
   r.base_cost,l.flete_pct,l.utilidad_pct,l.impuesto_pct,r.calculated_price,r.manual_price_enabled,
   r.final_price_override,r.needs_recalculation,coalesce(s.price_rounding_enabled,false),s.price_rounding_increment,
   public._purchase_effective_price(r.calculated_price,r.manual_price_enabled,r.final_price_override,
    r.is_active and p_kind<>'REMOVED',r.needs_recalculation,s.price_rounding_enabled,s.price_rounding_increment)
 from public.price_list_items r
 join public.price_lists l on l.id=r.price_list_id and l.company_id=r.company_id
 left join public.company_settings s on s.company_id=r.company_id
 where r.company_id=p_company and (p_item is null or r.item_id=p_item)
   and (p_list is null or r.price_list_id=p_list)
   and (p_kind not in ('BASELINE','ROUNDING','LIST_CONFIG') or r.is_active)
   and (p_kind<>'ROUNDING' or not r.manual_price_enabled)
$$;
revoke all on function public._capture_purchase_price_events(uuid,uuid,uuid,text) from public,anon,authenticated;

create function public._purchase_price_row_event()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if tg_op='DELETE' then
   perform public._capture_purchase_price_events(old.company_id,old.item_id,old.price_list_id,'REMOVED'); return old;
 end if;
 if tg_op='UPDATE' and row(new.base_cost,new.calculated_price,new.manual_price_enabled,new.final_price_override,new.needs_recalculation,new.is_active)
  is not distinct from row(old.base_cost,old.calculated_price,old.manual_price_enabled,old.final_price_override,old.needs_recalculation,old.is_active)
 then return new;end if;
 perform public._capture_purchase_price_events(new.company_id,new.item_id,new.price_list_id,'ROW');
 return new;
end $$;
revoke all on function public._purchase_price_row_event() from public,anon,authenticated;
create trigger purchase_price_row_event after insert or update of base_cost,calculated_price,manual_price_enabled,final_price_override,needs_recalculation,is_active
 on public.price_list_items for each row execute function public._purchase_price_row_event();
create trigger purchase_price_removed_event before delete on public.price_list_items
 for each row execute function public._purchase_price_row_event();

create function public._purchase_price_config_event()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if tg_table_name='company_settings' then
  if row(new.price_rounding_enabled,new.price_rounding_increment) is distinct from row(old.price_rounding_enabled,old.price_rounding_increment) then
   perform public._capture_purchase_price_events(new.company_id,null,null,'ROUNDING');
  end if;
 else
  if row(new.flete_pct,new.utilidad_pct,new.impuesto_pct,new.name) is distinct from row(old.flete_pct,old.utilidad_pct,old.impuesto_pct,old.name) then
   perform public._capture_purchase_price_events(new.company_id,null,new.id,'LIST_CONFIG');
  end if;
 end if;
 return new;
end $$;
revoke all on function public._purchase_price_config_event() from public,anon,authenticated;
create trigger zz_purchase_price_rounding_event after update of price_rounding_enabled,price_rounding_increment on public.company_settings
 for each row execute function public._purchase_price_config_event();
create trigger zz_purchase_price_list_event after update of flete_pct,utilidad_pct,impuesto_pct,name on public.price_lists
 for each row execute function public._purchase_price_config_event();

-- One baseline per active row, with capture date now, not guessed from prior sales.
do $$declare c uuid;begin
 for c in select id from public.companies where status='ACTIVE' loop
  perform public._capture_purchase_price_events(c,null,null,'BASELINE');
 end loop;
end $$;

create function public.list_item_purchase_price_history(p_company_id uuid,p_item_id uuid,p_price_list_id uuid,p_days integer default 90,p_limit integer default 250)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare result jsonb;
begin
 if auth.uid() is null or not coalesce(public.is_company_operable(p_company_id),false)
  or not coalesce(public.is_company_member(auth.uid(),p_company_id),false)
  or not coalesce(public.has_company_permission(auth.uid(),p_company_id,'price_lists.view'),false)
 then raise exception 'Sin permiso para consultar precios' using errcode='42501';end if;
 if p_days is null or p_days not between 1 and 3650 or p_limit is null or p_limit not between 1 and 500
  or p_price_list_id is null or not exists(select 1 from public.items where id=p_item_id and company_id=p_company_id)
 then raise exception 'Consulta inválida' using errcode='22023';end if;
 with filtered as (
  select captured_at,event_kind,list_name,active,base_cost,freight_pct,gain_pct,tax_pct,calculated_price,manual_price_enabled,manual_override,pending,rounding_enabled,rounding_increment,effective_price,id
  from public.item_purchase_price_events where company_id=p_company_id and item_id=p_item_id and price_list_id=p_price_list_id
    and captured_at>=now()-make_interval(days=>p_days)
 ), page as (select * from filtered order by captured_at desc,id desc limit p_limit)
 select jsonb_build_object('rows',coalesce((select jsonb_agg(to_jsonb(page) order by captured_at,id) from page),'[]'::jsonb),
   'total',(select count(*) from filtered),'truncated',(select count(*)>p_limit from filtered),
   'first_capture',(select min(captured_at) from public.item_purchase_price_events where company_id=p_company_id and item_id=p_item_id and price_list_id=p_price_list_id)) into result;
 return result;
end $$;
revoke all on function public.list_item_purchase_price_history(uuid,uuid,uuid,integer,integer) from public,anon,authenticated;
grant execute on function public.list_item_purchase_price_history(uuid,uuid,uuid,integer,integer) to authenticated;

create function public.list_item_purchase_lot_sources(p_company_id uuid,p_item_id uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
begin
 if auth.uid() is null or not coalesce(public.is_company_operable(p_company_id),false)
  or not coalesce(public.is_company_member(auth.uid(),p_company_id),false)
  or not coalesce(public.has_company_permission(auth.uid(),p_company_id,'stock.view'),false)
  or not coalesce(public.has_company_permission(auth.uid(),p_company_id,'suppliers.view'),false)
 then raise exception 'Sin permiso para consultar compras' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('lot_id',l.id,'order_id',o.id,'order_number',o.order_number,
  'receipt_id',r.id,'reference',r.reference,'supplier',o.supplier_name_snapshot,'currency',rl.currency,
  'net_cost_per_order_unit',rl.net_cost_per_order_unit,'exchange_rate',rl.exchange_rate,'conversion_factor',rl.conversion_factor)
  order by l.acquired_at,l.id)
 from public.stock_cost_lots l
 join public.purchase_order_receipt_lines rl on rl.movement_id=l.movement_id and rl.company_id=l.company_id and rl.item_id=l.item_id
 join public.purchase_order_receipts r on r.id=rl.receipt_id and r.company_id=l.company_id
 join public.supplier_purchase_orders o on o.id=r.purchase_order_id and o.company_id=l.company_id
 where l.company_id=p_company_id and l.item_id=p_item_id),'[]'::jsonb);
end $$;
revoke all on function public.list_item_purchase_lot_sources(uuid,uuid) from public,anon,authenticated;
grant execute on function public.list_item_purchase_lot_sources(uuid,uuid) to authenticated;

-- Known capital only; zero, unvalued stock and mismatch are separate.
create function public.get_stock_purchase_valuation(p_company_id uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare result jsonb;
begin
 if auth.uid() is null or not coalesce(public.is_company_operable(p_company_id),false)
  or not coalesce(public.is_company_member(auth.uid(),p_company_id),false)
  or not coalesce(public.has_company_permission(auth.uid(),p_company_id,'stock.view'),false)
 then raise exception 'Sin permiso para consultar stock' using errcode='42501';end if;
 with stock as (
  select item_id,sum(public.stock_quantity_delta(type::text,quantity)) qty
  from public.stock_movements where company_id=p_company_id group by item_id
 ), lot_balance as (
  select l.item_id,l.id,l.unit_cost_ars,coalesce(sum(a.quantity),0) qty
  from public.stock_cost_lots l left join public.stock_cost_allocations a on a.lot_id=l.id and a.company_id=l.company_id and a.item_id=l.item_id
  where l.company_id=p_company_id group by l.item_id,l.id,l.unit_cost_ars
 ), lots as (
  select item_id,sum(qty) qty,coalesce(sum(qty) filter(where qty>0 and unit_cost_ars is not null),0) known_qty,
   coalesce(sum(qty) filter(where qty>0 and unit_cost_ars is null),0) unknown_qty,
   coalesce(sum(qty*unit_cost_ars) filter(where qty>0 and unit_cost_ars is not null),0) known_value
  from lot_balance group by item_id
 ), data as (
  select i.id,i.unit,coalesce(s.qty,0) stock_qty,coalesce(l.qty,0) lot_qty,coalesce(l.known_qty,0) known_qty,
   coalesce(l.unknown_qty,0) unknown_qty,coalesce(l.known_value,0) known_value
  from public.items i left join stock s on s.item_id=i.id left join lots l on l.item_id=i.id
  where i.company_id=p_company_id and (coalesce(s.qty,0)<>0 or coalesce(l.qty,0)<>0 or coalesce(l.known_qty,0)>0 or coalesce(l.unknown_qty,0)>0)
 ), units as (
  select unit,sum(known_qty) known_qty,sum(unknown_qty) unknown_qty from data where stock_qty=lot_qty group by unit
 )
 select jsonb_build_object('known_value',coalesce(sum(known_value) filter(where stock_qty=lot_qty),0),
  'unreconciled_value',coalesce(sum(known_value) filter(where stock_qty<>lot_qty),0),
  'known_items',count(*) filter(where known_qty>0 and stock_qty=lot_qty),
  'unvalued_items',count(*) filter(where unknown_qty>0 and stock_qty=lot_qty),
  'unreconciled_items',count(*) filter(where stock_qty<>lot_qty),
  'negative_items',count(*) filter(where stock_qty<0),
  'positive_items',count(*) filter(where stock_qty>0),
  'by_unit',coalesce((select jsonb_agg(to_jsonb(units) order by unit) from units),'[]'::jsonb)) into result from data;
 return result;
end $$;
revoke all on function public.get_stock_purchase_valuation(uuid) from public,anon,authenticated;
grant execute on function public.get_stock_purchase_valuation(uuid) to authenticated;
commit;
