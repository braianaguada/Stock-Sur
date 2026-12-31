-- Read-only consistency: preserve RLS and previous RPC signatures; no price, lot or document mutations. Depends on authoritative cost_known from 076500.
begin;
create or replace function public.list_items_page(
  p_company_id uuid, p_search text default '', p_status text default 'active',
  p_category text default 'all', p_supplier text default 'all', p_stock text default 'all',
  p_sort text default 'name', p_direction text default 'asc',
  p_page integer default 1, p_page_size integer default 10
)
returns jsonb language plpgsql stable security invoker set search_path = public, pg_temp
as $$
declare v_result jsonb;
begin
  if auth.uid() is null or not public.is_company_member(auth.uid(), p_company_id)
    or not exists(select 1 from public.companies where id = p_company_id and status = 'ACTIVE') then
    raise exception 'Sin acceso al catálogo de esta empresa' using errcode = '42501';
  end if;
  if p_page is null or p_page < 1 or p_page_size is null or p_page_size not between 1 and 200
    or p_status not in ('active','inactive','all') or p_stock not in ('all','in_stock','no_stock')
    or p_sort not in ('sku','name','supplier','brand','model','attributes','category','is_active','created_at','stock')
    or p_direction not in ('asc','desc') then
    raise exception 'Página o filtros de ítems inválidos' using errcode = '22023';
  end if;
  with stock as materialized (
    select sm.item_id, sum(public.stock_quantity_delta(sm.type::text, sm.quantity)) as stock
    from public.stock_movements sm where sm.company_id = p_company_id group by sm.item_id
  ), catalog as materialized (
    select i.id,i.sku,i.name,i.supplier,i.brand,i.model,i.attributes,i.unit,i.category,
      i.demand_profile,i.demand_monthly_estimate,i.is_active,i.created_at,i.updated_at,i.characteristics_v2,i.legacy_name_before_normalization,coalesce(s.stock,0) as stock
    from public.items i left join stock s on s.item_id = i.id where i.company_id = p_company_id
  ), filtered as materialized (
    select c.* from catalog c
    where (p_status = 'all' or c.is_active = (p_status = 'active'))
      and (p_category = 'all' or c.category = p_category)
      and (p_supplier = 'all' or c.supplier = p_supplier)
      and (p_stock = 'all' or (p_stock = 'in_stock' and c.stock > 0) or (p_stock = 'no_stock' and c.stock <= 0))
      and public.catalog_search_matches(p_search, concat_ws(' ',c.sku,c.name,c.supplier,
        c.brand,c.model,c.attributes,c.category,c.unit,c.legacy_name_before_normalization,public.item_characteristics_search_text(c.characteristics_v2),
        (select string_agg(a.alias,' ') from public.item_aliases a
          where a.company_id = p_company_id and a.item_id = c.id)))
  ), paging as (
    select count(*) as total, least(p_page::bigint,greatest(1::bigint,(count(*) + p_page_size - 1)/p_page_size)) as page
    from filtered
  ), visible as materialized (
    select f.* from filtered f
    order by
      case when p_sort = 'stock' and p_direction = 'asc' then stock end asc nulls last,
      case when p_sort = 'stock' and p_direction = 'desc' then stock end desc nulls last,
      case when p_direction = 'asc' and p_sort <> 'stock' then
        case p_sort when 'is_active' then is_active::text when 'created_at' then created_at::text
        else public.normalize_document_search(to_jsonb(f)->>p_sort) end end asc nulls last,
      case when p_direction = 'desc' and p_sort <> 'stock' then
        case p_sort when 'is_active' then is_active::text when 'created_at' then created_at::text
        else public.normalize_document_search(to_jsonb(f)->>p_sort) end end desc nulls last,
      name,id
    limit p_page_size offset ((select page from paging)-1)*p_page_size
  ), page_rows as (
    select v.*, row_number() over () as page_position from visible v
  )
  select jsonb_build_object('total',p.total,'page',p.page,
    'items',coalesce((select jsonb_agg((to_jsonb(v) - 'page_position' - 'legacy_name_before_normalization') || jsonb_build_object(
      'supplier_id',details.supplier_id,'description',details.description,'technical_notes',details.technical_notes,
      'structured_attributes',details.structured_attributes,'weight',details.weight,'weight_unit',details.weight_unit,
      'length',details.length,'width',details.width,'height',details.height,'dimension_unit',details.dimension_unit,
      'base_cost',case when pb.cost_known then pb.base_cost end,'cost_known',coalesce(pb.cost_known,false),'main_price_original',price.calculated_price,'main_price_list_name',price.name,
      'main_price_override',price.final_price_override,'main_price_manual_enabled',price.manual_price_enabled,
      'main_price_freight_pct',price.flete_pct,'main_price_tax_pct',price.impuesto_pct,
      'main_price_pending',price.needs_recalculation) order by v.page_position)
      from page_rows v join public.items details on details.company_id=p_company_id and details.id=v.id left join public.item_pricing_base pb on pb.company_id = p_company_id and pb.item_id = v.id
      left join lateral (
        select pi.calculated_price,pi.final_price_override,pi.manual_price_enabled,
          (coalesce(pi.needs_recalculation,true) or pi.base_cost is distinct from coalesce(pb.base_cost,0)
            or row(pi.flete_pct,pi.utilidad_pct,pi.impuesto_pct) is distinct from row(pl.flete_pct,pl.utilidad_pct,pl.impuesto_pct)
            or pi.calculated_price is distinct from public.compute_price_list_value(pb.base_cost,pl.flete_pct,pl.utilidad_pct,pl.impuesto_pct)) as needs_recalculation,pl.name,pl.flete_pct,pl.impuesto_pct
        from public.price_list_items pi
        join public.price_lists pl on pl.id = pi.price_list_id and pl.company_id = p_company_id
        where pi.company_id = p_company_id and pi.item_id = v.id and pi.is_active
        order by (lower(btrim(pl.name)) = 'consumidor final') desc, (pl.status = 'UPDATED') desc,pl.name,pl.id limit 1
      ) price on true),'[]'::jsonb),
    'stats',(select jsonb_build_object('total',count(*),'active',count(*) filter(where is_active),
      'inStock',count(*) filter(where is_active and stock > 0),'noStock',count(*) filter(where is_active and stock <= 0)) from catalog),
    'categories',coalesce((select jsonb_agg(category order by category) from
      (select distinct category from catalog where category is not null) c),'[]'::jsonb),
    'suppliers',coalesce((select jsonb_agg(supplier order by supplier) from
      (select distinct supplier from catalog where supplier is not null) s),'[]'::jsonb))
  into v_result from paging p;
  return v_result;
end;
$$;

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
   and (btrim(coalesce(p_search,''))='' or public.catalog_search_matches(p_search,concat_ws(' ',i.id,i.sku,i.name,i.attributes,i.brand,i.model,i.category,i.unit,i.legacy_name_before_normalization,public.item_characteristics_search_text(i.characteristics_v2),
    (select string_agg(a.alias,' ') from public.item_aliases a where a.company_id=p_company_id and a.item_id=i.id))))
   and (p_stock_filter='all' or case when p_stock_filter='in_stock' then
    coalesce((select sum(public.stock_quantity_delta(s.type::text,s.quantity)) from public.stock_movements s where s.company_id=p_company_id and s.item_id=i.id),0)>0
    else coalesce((select sum(public.stock_quantity_delta(s.type::text,s.quantity)) from public.stock_movements s where s.company_id=p_company_id and s.item_id=i.id),0)<=0 end)
 ), totals as (select count(*) as total from matches), bounds as (
  select total,greatest(1,ceil(total::numeric/p_page_size)::integer) as pages from totals
 ), visible as materialized (
  select i.id,i.sku,i.name,i.attributes,i.brand,i.model,i.category,i.unit,i.characteristics_v2 from matches m join public.items i on i.id=m.id and i.company_id=p_company_id order by i.name,i.id
  limit p_page_size offset ((select least(p_page,pages) from bounds)::bigint-1)*p_page_size
 ), rows as (
  select i.id as item_id,i.sku,i.name,i.attributes,i.brand,i.model,i.category,i.unit,i.characteristics_v2,
   coalesce(b.base_cost,0) as base_cost,coalesce(b.cost_known,false) as cost_known,h.previous_base_cost,
   case when b.cost_known and h.previous_base_cost>0 then (coalesce(b.base_cost,0)-h.previous_base_cost)/h.previous_base_cost*100 end as cost_variation_pct,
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

create or replace function public.search_quick_prices(
  p_company_id uuid, p_price_list_id uuid, p_search text, p_page integer default 1
) returns jsonb language plpgsql stable security invoker set search_path = public, pg_temp
as $$
declare result jsonb;
begin
  if auth.uid() is null or not public.is_company_member(auth.uid(),p_company_id)
    or not exists(select 1 from public.companies where id = p_company_id and status = 'ACTIVE') then
    raise exception 'Sin acceso a los precios de esta empresa' using errcode = '42501';
  end if;
  if p_page is null or p_page < 1 then
    raise exception 'Pagina invalida' using errcode = '22023';
  end if;
  if not exists(select 1 from public.price_lists where company_id = p_company_id and id = p_price_list_id) then
    raise exception 'La lista no pertenece a la empresa activa' using errcode = '42501';
  end if;
  if btrim(coalesce(p_search,'')) = '' then
    return jsonb_build_object('items','[]'::jsonb,'hasMore',false);
  end if;
  with matches as materialized (
    select i.id as item_id,i.sku,i.name,i.attributes,i.brand,i.model,i.category,i.unit,i.characteristics_v2,
      null::numeric as previous_base_cost,coalesce(b.base_cost,0) as base_cost,coalesce(b.cost_known,false) as cost_known,null::numeric as cost_variation_pct,
      pi.calculated_price,pi.final_price_override,pi.manual_price_enabled,pi.manual_price_note,
      pi.manual_price_updated_at,pi.manual_price_updated_by,
      (coalesce(pi.needs_recalculation,true) or pi.base_cost is distinct from coalesce(b.base_cost,0)
       or row(pi.flete_pct,pi.utilidad_pct,pi.impuesto_pct) is distinct from row(l.flete_pct,l.utilidad_pct,l.impuesto_pct)
       or pi.calculated_price is distinct from public.compute_price_list_value(b.base_cost,l.flete_pct,l.utilidad_pct,l.impuesto_pct)) as needs_recalculation,
      pi.last_calculated_at,pi.last_calculated_by
    from public.price_list_items pi join public.items i on i.id = pi.item_id and i.company_id = p_company_id
    join public.price_lists l on l.id=pi.price_list_id and l.company_id=p_company_id
    left join public.item_pricing_base b on b.company_id=p_company_id and b.item_id=i.id
    where pi.company_id = p_company_id and pi.price_list_id = p_price_list_id and pi.is_active and i.is_active
      and public.catalog_search_matches(p_search,concat_ws(' ',i.id,i.sku,i.name,i.attributes,i.brand,i.model,i.category,i.unit,i.legacy_name_before_normalization,public.item_characteristics_search_text(i.characteristics_v2),
        (select string_agg(a.alias,' ') from public.item_aliases a where a.company_id = p_company_id and a.item_id = i.id)))
    order by i.name,i.id limit 31 offset (p_page::bigint-1)*30
  ), visible as materialized (select * from matches order by name,item_id limit 30)
  select jsonb_build_object('hasMore',(select count(*) > 30 from matches),
    'items',coalesce((select jsonb_agg(to_jsonb(v) || jsonb_build_object('stock',coalesce(s.stock,0)) order by v.name,v.item_id)
      from visible v left join lateral (
        select sum(public.stock_quantity_delta(sm.type::text,sm.quantity)) as stock from public.stock_movements sm
        where sm.company_id = p_company_id and sm.item_id = v.item_id
      ) s on true),'[]'::jsonb)) into result;
  return result;
end $$;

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
  select l.id price_list_id, b.base_cost as cost,coalesce(b.cost_known,false) as cost_known,l.flete_pct,l.impuesto_pct,l.utilidad_pct,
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
  select cost,cost_known,flete_pct,impuesto_pct,utilidad_pct,pending,
   manual_price_enabled and final_price_override>=0 as is_manual,
   case when manual_price_enabled and final_price_override>=0 then final_price_override
    when pending or not cost_known then null
    when rounding_enabled and increment in (100,500,1000) and calculated_price>0
     and round(calculated_price/increment)>0 then round(calculated_price/increment)*increment
    else calculated_price end as price
  from source where price_list_id=p_list_id
 ), margins as (
  select case when (not pending or is_manual) and cost_known and cost>=0 and cost<'Infinity'::numeric and price>0 then (1-cost*(1+greatest(0,flete_pct)/100)/(price/(1+greatest(0,impuesto_pct)/100)))*100 end as margin,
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

notify pgrst,'reload schema';
commit;
