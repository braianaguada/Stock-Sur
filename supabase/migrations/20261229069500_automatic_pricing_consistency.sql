-- Automatic authoritative snapshots, differential legacy repair and consistent safe rounding.
-- This migration follows 069 (price history); previous events and document snapshots are immutable.
begin;
create or replace function public._purchase_effective_price(
 p_formula numeric,p_manual boolean,p_override numeric,p_active boolean,p_pending boolean,p_round boolean,p_increment numeric
) returns numeric language sql immutable set search_path=pg_catalog,public as $$
 select case when not coalesce(p_active,false) then null
  when coalesce(p_manual,false) and p_override>=0 and p_override<'Infinity'::numeric then p_override
  when coalesce(p_pending,true) or p_formula is null or p_formula<0 or p_formula>='Infinity'::numeric then null
  when coalesce(p_round,false) and p_increment in (100,500,1000) and round(p_formula/p_increment)>0
   then round(p_formula/p_increment)*p_increment
  else p_formula end
$$;
revoke all on function public._purchase_effective_price(numeric,boolean,numeric,boolean,boolean,boolean,numeric) from public,anon,authenticated;

-- Only invoked by existing authorized triggers and the legacy guarded RPC.
-- Lock each list before reading its configuration; cost writes and list config writes serialize.
create function public._sync_current_price_snapshots(p_company uuid,p_list uuid,p_item uuid,p_actor uuid)
returns integer language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_count integer;
begin
 perform l.id from public.price_lists l
 where l.company_id=p_company and (p_list is null or l.id=p_list)
 order by l.id for update;
 insert into public.price_list_items as existing(company_id,price_list_id,item_id,is_active,base_cost,flete_pct,utilidad_pct,impuesto_pct,
  calculated_price,needs_recalculation,last_calculated_at,last_calculated_by)
 select l.company_id,l.id,i.id,true,coalesce(b.base_cost,0),l.flete_pct,l.utilidad_pct,l.impuesto_pct,
  public.compute_price_list_value(b.base_cost,l.flete_pct,l.utilidad_pct,l.impuesto_pct),false,now(),p_actor
 from public.price_lists l join public.items i on i.company_id=l.company_id and i.is_active
 left join public.item_pricing_base b on b.company_id=i.company_id and b.item_id=i.id
 where l.company_id=p_company and (p_list is null or l.id=p_list) and (p_item is null or i.id=p_item)
 on conflict(price_list_id,item_id) do update set
  is_active=true,base_cost=excluded.base_cost,flete_pct=excluded.flete_pct,
  utilidad_pct=excluded.utilidad_pct,impuesto_pct=excluded.impuesto_pct,
  calculated_price=excluded.calculated_price,needs_recalculation=false,last_calculated_at=now(),last_calculated_by=p_actor
 where existing.company_id=excluded.company_id
 and row(existing.is_active,existing.base_cost,existing.flete_pct,existing.utilidad_pct,existing.impuesto_pct,
   existing.calculated_price,existing.needs_recalculation) is distinct from
  row(true,excluded.base_cost,excluded.flete_pct,excluded.utilidad_pct,excluded.impuesto_pct,excluded.calculated_price,false);
 get diagnostics v_count=row_count;
 update public.price_list_items r set is_active=false
 where r.company_id=p_company and (p_list is null or r.price_list_id=p_list)
  and (p_item is null or r.item_id=p_item) and r.is_active
  and not exists(select 1 from public.items i where i.company_id=r.company_id and i.id=r.item_id and i.is_active);
 -- A list is never called updated solely because the last product happened to be processed.
 update public.price_lists l set status=case when exists(
  select 1 from public.items i left join public.item_pricing_base b on b.company_id=i.company_id and b.item_id=i.id
  left join public.price_list_items r on r.company_id=i.company_id and r.item_id=i.id and r.price_list_id=l.id and r.is_active
  where i.company_id=l.company_id and i.is_active
   and (r.item_id is null or r.needs_recalculation or r.base_cost is distinct from coalesce(b.base_cost,0)
    or row(r.flete_pct,r.utilidad_pct,r.impuesto_pct) is distinct from row(l.flete_pct,l.utilidad_pct,l.impuesto_pct)
    or r.calculated_price is distinct from public.compute_price_list_value(b.base_cost,l.flete_pct,l.utilidad_pct,l.impuesto_pct))
 ) then 'PENDING' else 'UPDATED' end,
 last_recalculated_at=case when v_count>0 then now() else l.last_recalculated_at end,
 last_recalculated_by=case when v_count>0 then p_actor else l.last_recalculated_by end
 where l.company_id=p_company and (p_list is null or l.id=p_list);
 return v_count;
end $$;
revoke all on function public._sync_current_price_snapshots(uuid,uuid,uuid,uuid) from public,anon,authenticated;

create or replace function public.ensure_price_list_items_for_company_item(p_company_id uuid,p_item_id uuid)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if exists(select 1 from public.items i where i.company_id=p_company_id and i.id=p_item_id and i.is_active) then
  perform public._sync_current_price_snapshots(p_company_id,null,p_item_id,auth.uid());
 end if;
end $$;
revoke all on function public.ensure_price_list_items_for_company_item(uuid,uuid) from public,anon,authenticated;

create or replace function public.mark_price_lists_pending_for_item_base_change()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 -- This also repairs a missed/stale snapshot following an identical cost update.
 perform public.ensure_price_list_items_for_company_item(new.company_id,new.item_id);
 return new;
end $$;
revoke all on function public.mark_price_lists_pending_for_item_base_change() from public,anon,authenticated;

create or replace function public.mark_price_list_pending_on_config_change()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if row(new.flete_pct,new.utilidad_pct,new.impuesto_pct) is not distinct from row(old.flete_pct,old.utilidad_pct,old.impuesto_pct) then return new; end if;
 insert into public.price_list_items as existing(company_id,price_list_id,item_id,is_active,base_cost,flete_pct,utilidad_pct,impuesto_pct,
  calculated_price,needs_recalculation,last_calculated_at,last_calculated_by)
 select new.company_id,new.id,i.id,true,coalesce(b.base_cost,0),new.flete_pct,new.utilidad_pct,new.impuesto_pct,
  public.compute_price_list_value(b.base_cost,new.flete_pct,new.utilidad_pct,new.impuesto_pct),false,now(),new.updated_by
 from public.items i left join public.item_pricing_base b on b.company_id=i.company_id and b.item_id=i.id
 where i.company_id=new.company_id and i.is_active
 on conflict(price_list_id,item_id) do update set is_active=true,base_cost=excluded.base_cost,flete_pct=excluded.flete_pct,
  utilidad_pct=excluded.utilidad_pct,impuesto_pct=excluded.impuesto_pct,calculated_price=excluded.calculated_price,
  needs_recalculation=false,last_calculated_at=now(),last_calculated_by=new.updated_by
 where existing.company_id=excluded.company_id
 and row(existing.is_active,existing.base_cost,existing.flete_pct,existing.utilidad_pct,existing.impuesto_pct,
   existing.calculated_price,existing.needs_recalculation) is distinct from
  row(true,excluded.base_cost,excluded.flete_pct,excluded.utilidad_pct,excluded.impuesto_pct,excluded.calculated_price,false);
 new.status:='UPDATED'; new.last_recalculated_at:=now();new.last_recalculated_by:=new.updated_by;new.updated_at:=now();
 return new;
end $$;
revoke all on function public.mark_price_list_pending_on_config_change() from public,anon,authenticated;

-- Same-value API cost saves may repair old snapshots, without adding fake cost history.
create or replace function public.update_item_base_cost(p_company_id uuid,p_item_id uuid,p_base_cost numeric)
returns public.item_pricing_base language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_actor uuid:=auth.uid(); v_current public.item_pricing_base%rowtype;
begin
 if v_actor is null or not coalesce(public.is_company_operable(p_company_id),false)
   or not coalesce(public.has_company_permission(v_actor,p_company_id,'price_lists.edit'),false) then
  raise exception using errcode='42501',message='Sin permiso para editar costos de esta empresa';
 end if;
 if p_base_cost is null or p_base_cost<0 or p_base_cost>='Infinity'::numeric then
  raise exception using errcode='22023',message='El costo base debe ser un número mayor o igual a cero';
 end if;
 if not exists(select 1 from public.items i where i.id=p_item_id and i.company_id=p_company_id and i.is_active) then
  raise exception using errcode='P0002',message='El producto no existe o no está activo';
 end if;
 insert into public.item_pricing_base(company_id,item_id,base_cost,updated_by) values(p_company_id,p_item_id,0,v_actor)
 on conflict(company_id,item_id) do nothing;
 select * into strict v_current from public.item_pricing_base where company_id=p_company_id and item_id=p_item_id for update;
 if v_current.base_cost is distinct from p_base_cost then
  insert into public.item_pricing_base_history(company_id,item_id,previous_base_cost,new_base_cost,changed_by)
   values(p_company_id,p_item_id,v_current.base_cost,p_base_cost,v_actor);
  update public.item_pricing_base set base_cost=p_base_cost,updated_at=now(),updated_by=v_actor
   where company_id=p_company_id and item_id=p_item_id returning * into v_current;
 else
  perform public.ensure_price_list_items_for_company_item(p_company_id,p_item_id);
 end if;
 return v_current;
end $$;
revoke all on function public.update_item_base_cost(uuid,uuid,numeric) from public,anon,authenticated;
grant execute on function public.update_item_base_cost(uuid,uuid,numeric) to authenticated;

-- Retain the old RPC solely for old clients. It now repairs missing and divergent values, not only a stale boolean.
create or replace function public.recalculate_price_list(p_price_list_id uuid,p_actor uuid default auth.uid())
returns integer language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_actor uuid:=auth.uid(); v_company uuid; v_count integer;
begin
 if v_actor is null or (p_actor is not null and p_actor is distinct from v_actor) then
  raise exception 'Sin permiso para recalcular esta lista' using errcode='42501';
 end if;
 select company_id into v_company from public.price_lists where id=p_price_list_id;
 if v_company is null or not coalesce(public.is_company_operable(v_company),false)
  or not coalesce(public.has_company_permission(v_actor,v_company,'price_lists.edit'),false) then
  raise exception 'Sin permiso para recalcular esta lista' using errcode='42501';
 end if;
 v_count:=public._sync_current_price_snapshots(v_company,p_price_list_id,null,v_actor);
 insert into public.price_list_history(company_id,price_list_id,event_type,affected_items_count,created_by,details)
  values(v_company,p_price_list_id,'RECALCULATED',v_count,v_actor,jsonb_build_object('scope','all_divergent_active_items'));
 return v_count;
end $$;
revoke all on function public.recalculate_price_list(uuid,uuid) from public,anon,authenticated;
grant execute on function public.recalculate_price_list(uuid,uuid) to authenticated;

-- Existing, actually divergent rows only. Do not touch overrides, stock, or stored sales.
do $$ declare c uuid; begin
 for c in select id from public.companies where status='ACTIVE' order by id loop
  perform public._sync_current_price_snapshots(c,null,null,null);
 end loop;
end $$;
-- Append the actual result of the new rounding rule for affected inexpensive products.
-- Never edit prior captured events (including the previous zero-price baseline).
do $$ declare r record; begin
 for r in select pi.company_id,pi.item_id,pi.price_list_id
  from public.price_list_items pi join public.company_settings s on s.company_id=pi.company_id
  where pi.is_active and not pi.needs_recalculation and not pi.manual_price_enabled and s.price_rounding_enabled
   and s.price_rounding_increment in (100,500,1000) and pi.calculated_price>0 and round(pi.calculated_price/s.price_rounding_increment)=0
 loop perform public._capture_purchase_price_events(r.company_id,r.item_id,r.price_list_id,'ROUNDING'); end loop;
end $$;


create or replace function public.list_pricing_items_page(
 p_company_id uuid,p_list_id uuid default null,p_search text default '',p_page integer default 1,
 p_page_size integer default 10,p_stock_filter text default 'all'
) returns jsonb language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare result jsonb;
begin
 if auth.uid() is null or not public.is_company_member(auth.uid(),p_company_id)
  or not exists(select 1 from public.companies where id=p_company_id and status='ACTIVE') then
  raise exception 'Sin acceso a los precios de esta empresa' using errcode='42501';
 end if;
 if p_page is null or p_page<1 or p_page_size is null or p_page_size<1 or p_page_size>200
  or p_stock_filter is null or p_stock_filter not in ('all','in_stock','no_stock') then
  raise exception 'Paginacion o filtro invalido' using errcode='22023';
 end if;
 if p_list_id is not null and not exists(select 1 from public.price_lists where company_id=p_company_id and id=p_list_id) then
  raise exception 'La lista no pertenece a la empresa activa' using errcode='42501';
 end if;
 with matches as materialized (
  select i.id from public.items i where i.company_id=p_company_id and i.is_active
   and (btrim(coalesce(p_search,''))='' or public.catalog_search_matches(p_search,concat_ws(' ',i.id,i.sku,i.name,i.attributes,i.brand,i.model,i.category,i.unit,
    (select string_agg(a.alias,' ') from public.item_aliases a where a.company_id=p_company_id and a.item_id=i.id))))
   and (p_stock_filter='all' or case when p_stock_filter='in_stock' then
    coalesce((select sum(public.stock_quantity_delta(s.type::text,s.quantity)) from public.stock_movements s where s.company_id=p_company_id and s.item_id=i.id),0)>0
    else coalesce((select sum(public.stock_quantity_delta(s.type::text,s.quantity)) from public.stock_movements s where s.company_id=p_company_id and s.item_id=i.id),0)<=0 end)
 ), totals as (select count(*) as total from matches), bounds as (
  select total,greatest(1,ceil(total::numeric/p_page_size)::integer) as pages from totals
 ), visible as materialized (
  select i.id,i.sku,i.name,i.attributes,i.brand,i.model,i.category,i.unit from matches m join public.items i on i.id=m.id and i.company_id=p_company_id order by i.name,i.id
  limit p_page_size offset ((select least(p_page,pages) from bounds)::bigint-1)*p_page_size
 ), rows as (
  select i.id as item_id,i.sku,i.name,i.attributes,i.brand,i.model,i.category,i.unit,
   coalesce(b.base_cost,0) as base_cost,h.previous_base_cost,
   case when h.previous_base_cost>0 then (coalesce(b.base_cost,0)-h.previous_base_cost)/h.previous_base_cost*100 end as cost_variation_pct,
   b.updated_at,b.updated_by,coalesce(pi.calculated_price,0) as calculated_price,pi.final_price_override,
   coalesce(pi.manual_price_enabled,false) as manual_price_enabled,pi.manual_price_note,pi.manual_price_updated_at,pi.manual_price_updated_by,
   (p_list_id is not null and (coalesce(pi.needs_recalculation,true) or pi.base_cost is distinct from coalesce(b.base_cost,0) or row(pi.flete_pct,pi.utilidad_pct,pi.impuesto_pct) is distinct from row(l.flete_pct,l.utilidad_pct,l.impuesto_pct) or pi.calculated_price is distinct from public.compute_price_list_value(b.base_cost,l.flete_pct,l.utilidad_pct,l.impuesto_pct))) as needs_recalculation,pi.last_calculated_at,pi.last_calculated_by,
   coalesce(s.stock,0) as stock
  from visible i left join public.item_pricing_base b on b.company_id=p_company_id and b.item_id=i.id
  left join lateral (select previous_base_cost from public.item_pricing_base_history where company_id=p_company_id and item_id=i.id order by changed_at desc,id desc limit 1) h on true
  left join public.price_lists l on l.company_id=p_company_id and l.id=p_list_id left join public.price_list_items pi on pi.company_id=p_company_id and pi.price_list_id=p_list_id and pi.item_id=i.id and pi.is_active
  left join lateral (select sum(public.stock_quantity_delta(type::text,quantity)) as stock from public.stock_movements where company_id=p_company_id and item_id=i.id) s on true
 ) select jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(r) order by name,item_id) from rows r),'[]'::jsonb),
  'totalItems',total,'totalPages',pages,'page',least(p_page,pages)) into result from bounds;
 return result;
end $$;
revoke all on function public.list_pricing_items_page(uuid,uuid,text,integer,integer,text) from public,anon;
grant execute on function public.list_pricing_items_page(uuid,uuid,text,integer,integer,text) to authenticated;


-- Server-side metrics share the same operational price and fidelity check as the visible table.
-- The legacy rounding arguments are retained for compatibility; company settings are authoritative.
create or replace function public.get_price_list_metrics(
 p_company_id uuid,p_list_id uuid default null,p_round_enabled boolean default false,p_round_increment numeric default 100
) returns jsonb language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare result jsonb;
begin
 if auth.uid() is null or not public.is_company_member(auth.uid(),p_company_id)
  or not exists(select 1 from public.companies where id=p_company_id and status='ACTIVE') then
  raise exception 'Sin acceso a los precios de esta empresa' using errcode='42501';
 end if;
 if p_list_id is not null and not exists(select 1 from public.price_lists where company_id=p_company_id and id=p_list_id) then
  raise exception 'La lista no pertenece a la empresa activa' using errcode='42501';
 end if;
 with source as (
  select l.id price_list_id, b.base_cost as cost,l.flete_pct,l.impuesto_pct,l.utilidad_pct,
   pi.calculated_price,pi.manual_price_enabled,pi.final_price_override,
   coalesce(s.price_rounding_enabled,false) as rounding_enabled,s.price_rounding_increment as increment,
   pi.item_id is null or coalesce(pi.needs_recalculation,true) or pi.base_cost is distinct from coalesce(b.base_cost,0)
    or row(pi.flete_pct,pi.utilidad_pct,pi.impuesto_pct) is distinct from row(l.flete_pct,l.utilidad_pct,l.impuesto_pct)
    or pi.calculated_price is distinct from public.compute_price_list_value(b.base_cost,l.flete_pct,l.utilidad_pct,l.impuesto_pct) as pending
  from public.items i join public.price_lists l on l.company_id=i.company_id
  left join public.item_pricing_base b on b.company_id=i.company_id and b.item_id=i.id
  left join public.price_list_items pi on pi.company_id=i.company_id and pi.price_list_id=l.id and pi.item_id=i.id and pi.is_active
  left join public.company_settings s on s.company_id=i.company_id
  where i.company_id=p_company_id and i.is_active
 ), counts as (
  select l.id as price_list_id,count(src.price_list_id) as total,count(*) filter(where src.pending) as pending
   from public.price_lists l left join source src on src.price_list_id=l.id
   where l.company_id=p_company_id group by l.id
 ), prices as (
  select cost,flete_pct,impuesto_pct,utilidad_pct,pending,
   case when manual_price_enabled and final_price_override>=0 then final_price_override
    when pending then null
    when rounding_enabled and increment in (100,500,1000) and calculated_price>0
     and round(calculated_price/increment)>0 then round(calculated_price/increment)*increment
    else calculated_price end as price
  from source where price_list_id=p_list_id
 ), margins as (
  select case when not pending and cost>0 and price>0 then (1-cost*(1+greatest(0,flete_pct)/100)/(price/(1+greatest(0,impuesto_pct)/100)))*100 end as margin,
   greatest(0,utilidad_pct)/(100+greatest(0,utilidad_pct))*100 as target from prices
 ) select jsonb_build_object('counts',coalesce((select jsonb_agg(to_jsonb(c)) from counts c),'[]'::jsonb),
  'marginSummary',case when p_list_id is null then null else (select jsonb_build_object(
   'evaluableCount',count(margin),'belowTargetCount',count(*) filter(where margin<target-0.05),
   'missingCostCount',count(*) filter(where margin is null),'negativeMarginCount',count(*) filter(where margin<0),
   'averageMarginPct',avg(margin)) from margins) end) into result;
 return result;
end $$;
revoke all on function public.get_price_list_metrics(uuid,uuid,boolean,numeric) from public,anon;
grant execute on function public.get_price_list_metrics(uuid,uuid,boolean,numeric) to authenticated;

notify pgrst, 'reload schema';
commit;
