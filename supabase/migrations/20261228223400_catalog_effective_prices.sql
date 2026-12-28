begin;

-- Same invoker and result contract, with additive pricing metadata.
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
      i.demand_profile,i.demand_monthly_estimate,i.is_active,i.created_at,coalesce(s.stock,0) as stock
    from public.items i left join stock s on s.item_id = i.id where i.company_id = p_company_id
  ), filtered as materialized (
    select c.* from catalog c
    where (p_status = 'all' or c.is_active = (p_status = 'active'))
      and (p_category = 'all' or c.category = p_category)
      and (p_supplier = 'all' or c.supplier = p_supplier)
      and (p_stock = 'all' or (p_stock = 'in_stock' and c.stock > 0) or (p_stock = 'no_stock' and c.stock <= 0))
      and public.catalog_search_matches(p_search, concat_ws(' ',c.sku,c.name,c.supplier,
        c.brand,c.model,c.attributes,c.category,c.unit,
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
    'items',coalesce((select jsonb_agg((to_jsonb(v) - 'page_position') || jsonb_build_object(
      'supplier_id',details.supplier_id,'description',details.description,'technical_notes',details.technical_notes,
      'structured_attributes',details.structured_attributes,'weight',details.weight,'weight_unit',details.weight_unit,
      'length',details.length,'width',details.width,'height',details.height,'dimension_unit',details.dimension_unit,
      'base_cost',pb.base_cost,'main_price_original',price.calculated_price,'main_price_list_name',price.name,
      'main_price_override',price.final_price_override,'main_price_manual_enabled',price.manual_price_enabled,
      'main_price_freight_pct',price.flete_pct,'main_price_tax_pct',price.impuesto_pct,
      'main_price_pending',price.needs_recalculation) order by v.page_position)
      from page_rows v join public.items details on details.company_id=p_company_id and details.id=v.id left join public.item_pricing_base pb on pb.company_id = p_company_id and pb.item_id = v.id
      left join lateral (
        select pi.calculated_price,pi.final_price_override,pi.manual_price_enabled,pi.needs_recalculation,pl.name,pl.flete_pct,pl.impuesto_pct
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

commit;
