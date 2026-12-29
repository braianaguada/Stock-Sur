begin;
-- Read-only additive reporting. Existing v2 RPCs and operational flows remain intact.
-- Historical cost = positive base_cost_snapshot from existing commercial dashboard contract;
-- not FIFO cost allocations, not today's cost. No data repair or inferred cost.
create function public._dashboard_analysis_assert_scope(
  p_company_id uuid,p_from date,p_to date,p_compare_from date,p_compare_to date
) returns void language plpgsql stable security invoker set search_path = public as $$
begin
  if auth.uid() is null or p_company_id is null
    or not public.is_company_member(auth.uid(),p_company_id)
    or not public.has_company_permission(auth.uid(),p_company_id,'cash.view') then
    raise exception using errcode='42501', message='No tienes permisos para ver estas métricas';
  end if;
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to)
    or p_to<p_from or p_to-p_from>=366 then
    raise exception using errcode='22023',message='Rango inválido: máximo 366 días';
  end if;
  if (p_compare_from is null) <> (p_compare_to is null)
    or (p_compare_from is not null and (
      not isfinite(p_compare_from) or not isfinite(p_compare_to)
      or p_compare_to<p_compare_from or p_compare_to>=p_from
      or p_compare_to-p_compare_from<>p_to-p_from)) then
    raise exception using errcode='22023',message='La comparación debe ser anterior y tener la misma duración';
  end if;
end $$;

-- Internal source only. Callers must check membership and capabilities before invocation.
-- The financial population is identical to v2: every emitted commercial line of
-- the owning document. Invalid/missing historical origins and catalog joins must
-- never erase revenue or cost. Missing item associations use only local snapshots;
-- returns without a valid local commercial origin have no customer attribution.
create function public._dashboard_analysis_lines(p_company_id uuid,p_from date,p_to date,p_item_id uuid default null)
returns table(
  document_id uuid, document_type text, issue_date date, number integer, point_of_sale integer,
  customer_id uuid, item_id uuid, name text, sku text, unit text, brand text, model text, attributes text,
  category text, sign numeric, quantity numeric, revenue numeric, cost numeric
) language sql stable security invoker set search_path = public as $$
  select d.id,d.doc_type::text,d.issue_date,d.document_number,d.point_of_sale,
    case when d.doc_type='REMITO_DEVOLUCION' then o.customer_id else d.customer_id end,
    i.id,
    coalesce(i.name,dl.description,'Producto'),
    coalesce(i.sku,dl.sku_snapshot),
    coalesce(nullif(public.normalize_sale_unit(dl.unit),''),'Sin unidad'),
    i.brand,i.model,i.attributes,
    coalesce(nullif(btrim(i.category),''),'Sin categoría'),
    case when d.doc_type='REMITO_DEVOLUCION' then -1 else 1 end::numeric,
    coalesce(dl.quantity,0)::numeric,
    coalesce(dl.line_total,dl.quantity*dl.unit_price,0)::numeric
      / (1+greatest(coalesce(dl.tax_pct,0),0)/100),
    case when dl.base_cost_snapshot>0 then dl.quantity*dl.base_cost_snapshot else null end
  from public.documents d
  join public.document_lines dl on dl.document_id=d.id
  left join public.items i on i.id=dl.item_id and i.company_id=d.company_id
  left join public.documents o on d.doc_type='REMITO_DEVOLUCION'
    and o.id=d.origin_document_id and o.company_id=d.company_id
    and o.doc_type='REMITO' and o.status='EMITIDO'
    and coalesce(o.customer_kind,'GENERAL')<>'INTERNO'
  where d.company_id=p_company_id and d.issue_date between p_from and p_to
    and d.status='EMITIDO' and d.doc_type in ('REMITO','REMITO_DEVOLUCION')
    and coalesce(d.customer_kind,'GENERAL')<>'INTERNO'
    and (p_item_id is null or i.id=p_item_id);
$$;

create function public.get_dashboard_analysis_products(
  p_company_id uuid,p_from date,p_to date,
  p_rank_by text default 'revenue',p_unit text default null,p_category text default null,
  p_limit integer default 10,p_offset integer default 0,
  p_compare_from date default null,p_compare_to date default null
) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_customers boolean; v_documents boolean; v_stock boolean; v_result jsonb;
begin
  perform public._dashboard_analysis_assert_scope(p_company_id,p_from,p_to,p_compare_from,p_compare_to);
  if p_rank_by is null or p_rank_by not in ('revenue','quantity','profit')
    or p_limit is null or p_limit<1 or p_limit>100 or p_offset is null or p_offset<0
    or (p_rank_by='quantity' and (nullif(btrim(p_unit),'') is null or p_unit='Sin unidad')) then
    raise exception using errcode='22023',message='Ranking o paginación inválida';
  end if;
  v_customers:=public.has_company_permission(auth.uid(),p_company_id,'customers.view');
  v_documents:=public.has_company_permission(auth.uid(),p_company_id,'documents.view');
  v_stock:=public.has_company_permission(auth.uid(),p_company_id,'stock.view');
  with source as materialized (
    select * from public._dashboard_analysis_lines(p_company_id,p_from,p_to)
  ), prior as materialized (
    select * from public._dashboard_analysis_lines(p_company_id,p_compare_from,p_compare_to)
    where p_compare_from is not null
  ), current_filtered as materialized (
    select * from source where (p_unit is null or unit=p_unit) and (p_category is null or category=p_category)
  ), previous_filtered as materialized (
    select * from prior where (p_unit is null or unit=p_unit) and (p_category is null or category=p_category)
  ), totals as (
    select jsonb_build_object(
    'quantity', case when count(distinct unit) <= 1 and count(*) filter(where unit='Sin unidad')=0 then coalesce(sum(sign * quantity),0) else null end,
    'quantityIssued', case when count(distinct unit) <= 1 and count(*) filter(where unit='Sin unidad')=0 then coalesce(sum(quantity) filter(where sign=1),0) else null end,
    'quantityReturned', case when count(distinct unit) <= 1 and count(*) filter(where unit='Sin unidad')=0 then coalesce(sum(quantity) filter(where sign=-1),0) else null end,
    'revenue', coalesce(sum(sign * revenue),0),
    'issuedRevenue', coalesce(sum(revenue) filter(where sign=1),0),
    'returnedRevenue', coalesce(sum(revenue) filter(where sign=-1),0),
    'cost', case when count(*)=count(cost) then coalesce(sum(sign*cost),0) else null end,
    'grossProfit', case when count(*)=count(cost) then coalesce(sum(sign*(revenue-cost)),0) else null end,
    'knownCost', sum(sign*cost) filter(where cost is not null),
    'knownGrossProfit', sum(sign*(revenue-cost)) filter(where cost is not null),
    'knownNetRevenue', coalesce(sum(sign*revenue) filter(where cost is not null),0),
    'knownCostLines', count(cost), 'lineCount', count(*)) as metrics from current_filtered
  ), previous_totals as (
    select jsonb_build_object(
    'quantity', case when count(distinct unit) <= 1 and count(*) filter(where unit='Sin unidad')=0 then coalesce(sum(sign * quantity),0) else null end,
    'quantityIssued', case when count(distinct unit) <= 1 and count(*) filter(where unit='Sin unidad')=0 then coalesce(sum(quantity) filter(where sign=1),0) else null end,
    'quantityReturned', case when count(distinct unit) <= 1 and count(*) filter(where unit='Sin unidad')=0 then coalesce(sum(quantity) filter(where sign=-1),0) else null end,
    'revenue', coalesce(sum(sign * revenue),0),
    'issuedRevenue', coalesce(sum(revenue) filter(where sign=1),0),
    'returnedRevenue', coalesce(sum(revenue) filter(where sign=-1),0),
    'cost', case when count(*)=count(cost) then coalesce(sum(sign*cost),0) else null end,
    'grossProfit', case when count(*)=count(cost) then coalesce(sum(sign*(revenue-cost)),0) else null end,
    'knownCost', sum(sign*cost) filter(where cost is not null),
    'knownGrossProfit', sum(sign*(revenue-cost)) filter(where cost is not null),
    'knownNetRevenue', coalesce(sum(sign*revenue) filter(where cost is not null),0),
    'knownCostLines', count(cost), 'lineCount', count(*)) as metrics from previous_filtered
  ), products as (
    select item_id,name,sku,case when count(distinct unit)=1 then min(unit) end as unit,brand,model,attributes,category,jsonb_build_object(
    'quantity', case when count(distinct unit) <= 1 and count(*) filter(where unit='Sin unidad')=0 then coalesce(sum(sign * quantity),0) else null end,
    'quantityIssued', case when count(distinct unit) <= 1 and count(*) filter(where unit='Sin unidad')=0 then coalesce(sum(quantity) filter(where sign=1),0) else null end,
    'quantityReturned', case when count(distinct unit) <= 1 and count(*) filter(where unit='Sin unidad')=0 then coalesce(sum(quantity) filter(where sign=-1),0) else null end,
    'revenue', coalesce(sum(sign * revenue),0),
    'issuedRevenue', coalesce(sum(revenue) filter(where sign=1),0),
    'returnedRevenue', coalesce(sum(revenue) filter(where sign=-1),0),
    'cost', case when count(*)=count(cost) then coalesce(sum(sign*cost),0) else null end,
    'grossProfit', case when count(*)=count(cost) then coalesce(sum(sign*(revenue-cost)),0) else null end,
    'knownCost', sum(sign*cost) filter(where cost is not null),
    'knownGrossProfit', sum(sign*(revenue-cost)) filter(where cost is not null),
    'knownNetRevenue', coalesce(sum(sign*revenue) filter(where cost is not null),0),
    'knownCostLines', count(cost), 'lineCount', count(*)) as metrics
    from current_filtered group by item_id,name,sku,brand,model,attributes,category
  ), previous_products as (
    select item_id,name,sku,case when count(distinct unit)=1 then min(unit) end as unit,brand,model,attributes,category,jsonb_build_object(
    'quantity', case when count(distinct unit) <= 1 and count(*) filter(where unit='Sin unidad')=0 then coalesce(sum(sign * quantity),0) else null end,
    'quantityIssued', case when count(distinct unit) <= 1 and count(*) filter(where unit='Sin unidad')=0 then coalesce(sum(quantity) filter(where sign=1),0) else null end,
    'quantityReturned', case when count(distinct unit) <= 1 and count(*) filter(where unit='Sin unidad')=0 then coalesce(sum(quantity) filter(where sign=-1),0) else null end,
    'revenue', coalesce(sum(sign * revenue),0),
    'issuedRevenue', coalesce(sum(revenue) filter(where sign=1),0),
    'returnedRevenue', coalesce(sum(revenue) filter(where sign=-1),0),
    'cost', case when count(*)=count(cost) then coalesce(sum(sign*cost),0) else null end,
    'grossProfit', case when count(*)=count(cost) then coalesce(sum(sign*(revenue-cost)),0) else null end,
    'knownCost', sum(sign*cost) filter(where cost is not null),
    'knownGrossProfit', sum(sign*(revenue-cost)) filter(where cost is not null),
    'knownNetRevenue', coalesce(sum(sign*revenue) filter(where cost is not null),0),
    'knownCostLines', count(cost), 'lineCount', count(*)) as metrics
    from previous_filtered group by item_id,name,sku,brand,model,attributes,category
  ), ranked as (
    select p.*, case when p_compare_from is not null then coalesce((q.metrics->>'revenue')::numeric,0) end as prev_revenue,
      case when p_compare_from is not null and p.unit is not null and p.unit<>'Sin unidad' and (q.metrics is null or q.unit=p.unit) then coalesce((q.metrics->>'quantity')::numeric,0) end as prev_qty,
      case when (t.metrics->>'revenue')::numeric>0 then (p.metrics->>'revenue')::numeric/(t.metrics->>'revenue')::numeric*100 end as share,
      case p_rank_by when 'quantity' then (p.metrics->>'quantity')::numeric
        when 'profit' then (p.metrics->>'grossProfit')::numeric else (p.metrics->>'revenue')::numeric end as score
    from products p left join previous_products q on q.item_id is not distinct from p.item_id
      and q.name=p.name and q.sku is not distinct from p.sku
    cross join totals t
  ), page as (
    select * from ranked order by score desc nulls last,name,sku nulls last,unit,item_id nulls last offset p_offset limit p_limit
  ), category_groups as (
    select category,jsonb_build_object(
    'quantity', case when count(distinct unit) <= 1 and count(*) filter(where unit='Sin unidad')=0 then coalesce(sum(sign * quantity),0) else null end,
    'quantityIssued', case when count(distinct unit) <= 1 and count(*) filter(where unit='Sin unidad')=0 then coalesce(sum(quantity) filter(where sign=1),0) else null end,
    'quantityReturned', case when count(distinct unit) <= 1 and count(*) filter(where unit='Sin unidad')=0 then coalesce(sum(quantity) filter(where sign=-1),0) else null end,
    'revenue', coalesce(sum(sign * revenue),0),
    'issuedRevenue', coalesce(sum(revenue) filter(where sign=1),0),
    'returnedRevenue', coalesce(sum(revenue) filter(where sign=-1),0),
    'cost', case when count(*)=count(cost) then coalesce(sum(sign*cost),0) else null end,
    'grossProfit', case when count(*)=count(cost) then coalesce(sum(sign*(revenue-cost)),0) else null end,
    'knownCost', sum(sign*cost) filter(where cost is not null),
    'knownGrossProfit', sum(sign*(revenue-cost)) filter(where cost is not null),
    'knownNetRevenue', coalesce(sum(sign*revenue) filter(where cost is not null),0),
    'knownCostLines', count(cost), 'lineCount', count(*)) as metrics from current_filtered group by category
  ), customer_groups as (
    select case when c.id is null or c.is_occasional then null else c.id end as customer_id,
      case when c.id is null or c.is_occasional then 'Clientes ocasionales / sin identificar' else c.name end as customer_name,
      coalesce(sum(f.sign*f.revenue),0) as revenue
    from current_filtered f left join public.customers c on c.id=f.customer_id and c.company_id=p_company_id
    where v_customers group by 1,2
  ), customers_top as (
    select * from customer_groups order by revenue desc,customer_name,customer_id nulls last limit 10
  )
  select jsonb_build_object(
    'metricVersion',3,'from',p_from,'to',p_to,'compareFrom',p_compare_from,'compareTo',p_compare_to,
    'capabilities',jsonb_build_object('customers',v_customers,'documents',v_documents,'stock',v_stock),
    'totals',t.metrics || jsonb_build_object(
      'previousRevenue',case when p_compare_from is not null then (pt.metrics->>'revenue')::numeric end,
      'previousQuantity',case when p_compare_from is not null
        and (p_unit is not null or (select count(distinct unit) from (select unit from current_filtered union select unit from previous_filtered) u)<=1)
        and not exists (select 1 from (select unit from current_filtered union select unit from previous_filtered) u where unit='Sin unidad')
        then (pt.metrics->>'quantity')::numeric end),
    'totalRows',(select count(*) from ranked),
    'rows',coalesce((select jsonb_agg(jsonb_build_object(
      'itemId',item_id,'name',name,'sku',sku,'unit',unit,'brand',brand,'model',model,'attributes',attributes,'category',category,
      'previousRevenue',prev_revenue,'previousQuantity',prev_qty,'sharePct',share,
      'unitBreakdown',(select coalesce(jsonb_agg(jsonb_build_object('unit',ub.unit)||ub.metrics order by ub.unit),'[]'::jsonb)
        from (
          select f.unit, jsonb_build_object(
            'quantity',case when f.unit<>'Sin unidad' then sum(f.sign*f.quantity) end,
            'quantityIssued',case when f.unit<>'Sin unidad' then coalesce(sum(f.quantity) filter(where f.sign=1),0) end,
            'quantityReturned',case when f.unit<>'Sin unidad' then coalesce(sum(f.quantity) filter(where f.sign=-1),0) end,
            'revenue',sum(f.sign*f.revenue)) as metrics
          from current_filtered f where f.item_id is not distinct from page.item_id
            and f.name=page.name and f.sku is not distinct from page.sku group by f.unit
        ) ub)) || metrics
      order by score desc nulls last,name,sku nulls last,unit,item_id nulls last) from page),'[]'::jsonb),
    'categories',coalesce((select jsonb_agg(jsonb_build_object('category',category,'sharePct',
      case when (t.metrics->>'revenue')::numeric>0 then (g.metrics->>'revenue')::numeric/(t.metrics->>'revenue')::numeric*100 end)
      ||g.metrics order by (g.metrics->>'revenue')::numeric desc,category) from category_groups g),'[]'::jsonb),
    'customers',coalesce((select jsonb_agg(jsonb_build_object('customerId',customer_id,'name',customer_name,'revenue',g.revenue,'sharePct',
      case when (t.metrics->>'revenue')::numeric>0 then g.revenue/(t.metrics->>'revenue')::numeric*100 end)
      order by g.revenue desc,customer_name,customer_id nulls last) from customers_top g),'[]'::jsonb),
    'availableUnits',coalesce((select jsonb_agg(unit order by unit) from (select distinct unit from source union select distinct unit from prior) x),'[]'::jsonb),
    'availableCategories',coalesce((select jsonb_agg(category order by category) from (select distinct category from source union select distinct category from prior) x),'[]'::jsonb)
  ) into v_result from totals t cross join previous_totals pt;
  return v_result;
end $$;

create function public.get_dashboard_analysis_product_detail(
  p_company_id uuid,p_item_id uuid,p_from date,p_to date,p_unit text default null,
  p_compare_from date default null,p_compare_to date default null,p_page integer default 1,p_page_size integer default 20
) returns jsonb language plpgsql stable security definer set search_path=public as $$
declare
  v_docs boolean; v_customers boolean; v_result jsonb;
begin
  perform public._dashboard_analysis_assert_scope(p_company_id,p_from,p_to,p_compare_from,p_compare_to);
  if not public.has_company_permission(auth.uid(),p_company_id,'stock.view') then
    raise exception using errcode='42501',message='No tienes permisos para ver este producto';
  end if;
  if p_item_id is null or p_page is null or p_page<1 or p_page_size is null or p_page_size<1 or p_page_size>100 then
    raise exception using errcode='22023',message='Producto o paginación inválida';
  end if;
  v_docs:=public.has_company_permission(auth.uid(),p_company_id,'documents.view');
  v_customers:=public.has_company_permission(auth.uid(),p_company_id,'customers.view');
  with current_filtered as materialized (
    select * from public._dashboard_analysis_lines(p_company_id,p_from,p_to,p_item_id) where p_unit is null or unit=p_unit
  ), previous_filtered as materialized (
    select * from public._dashboard_analysis_lines(p_company_id,p_compare_from,p_compare_to,p_item_id) where p_compare_from is not null and (p_unit is null or unit=p_unit)
  ), totals as (select jsonb_build_object(
    'quantity', case when count(distinct unit) <= 1 and count(*) filter(where unit='Sin unidad')=0 then coalesce(sum(sign * quantity),0) else null end,
    'quantityIssued', case when count(distinct unit) <= 1 and count(*) filter(where unit='Sin unidad')=0 then coalesce(sum(quantity) filter(where sign=1),0) else null end,
    'quantityReturned', case when count(distinct unit) <= 1 and count(*) filter(where unit='Sin unidad')=0 then coalesce(sum(quantity) filter(where sign=-1),0) else null end,
    'revenue', coalesce(sum(sign * revenue),0),
    'issuedRevenue', coalesce(sum(revenue) filter(where sign=1),0),
    'returnedRevenue', coalesce(sum(revenue) filter(where sign=-1),0),
    'cost', case when count(*)=count(cost) then coalesce(sum(sign*cost),0) else null end,
    'grossProfit', case when count(*)=count(cost) then coalesce(sum(sign*(revenue-cost)),0) else null end,
    'knownCost', sum(sign*cost) filter(where cost is not null),
    'knownGrossProfit', sum(sign*(revenue-cost)) filter(where cost is not null),
    'knownNetRevenue', coalesce(sum(sign*revenue) filter(where cost is not null),0),
    'knownCostLines', count(cost), 'lineCount', count(*)) as metrics from current_filtered),
  previous_totals as (select jsonb_build_object(
    'quantity', case when count(distinct unit) <= 1 and count(*) filter(where unit='Sin unidad')=0 then coalesce(sum(sign * quantity),0) else null end,
    'quantityIssued', case when count(distinct unit) <= 1 and count(*) filter(where unit='Sin unidad')=0 then coalesce(sum(quantity) filter(where sign=1),0) else null end,
    'quantityReturned', case when count(distinct unit) <= 1 and count(*) filter(where unit='Sin unidad')=0 then coalesce(sum(quantity) filter(where sign=-1),0) else null end,
    'revenue', coalesce(sum(sign * revenue),0),
    'issuedRevenue', coalesce(sum(revenue) filter(where sign=1),0),
    'returnedRevenue', coalesce(sum(revenue) filter(where sign=-1),0),
    'cost', case when count(*)=count(cost) then coalesce(sum(sign*cost),0) else null end,
    'grossProfit', case when count(*)=count(cost) then coalesce(sum(sign*(revenue-cost)),0) else null end,
    'knownCost', sum(sign*cost) filter(where cost is not null),
    'knownGrossProfit', sum(sign*(revenue-cost)) filter(where cost is not null),
    'knownNetRevenue', coalesce(sum(sign*revenue) filter(where cost is not null),0),
    'knownCostLines', count(cost), 'lineCount', count(*)) as metrics from previous_filtered),
  days as (
    select day::date as day from generate_series(p_from::timestamp,p_to::timestamp,'1 day'::interval) day
  ), by_day as (
    select issue_date,jsonb_build_object(
    'quantity', case when count(distinct unit) <= 1 and count(*) filter(where unit='Sin unidad')=0 then coalesce(sum(sign * quantity),0) else null end,
    'quantityIssued', case when count(distinct unit) <= 1 and count(*) filter(where unit='Sin unidad')=0 then coalesce(sum(quantity) filter(where sign=1),0) else null end,
    'quantityReturned', case when count(distinct unit) <= 1 and count(*) filter(where unit='Sin unidad')=0 then coalesce(sum(quantity) filter(where sign=-1),0) else null end,
    'revenue', coalesce(sum(sign * revenue),0),
    'issuedRevenue', coalesce(sum(revenue) filter(where sign=1),0),
    'returnedRevenue', coalesce(sum(revenue) filter(where sign=-1),0),
    'cost', case when count(*)=count(cost) then coalesce(sum(sign*cost),0) else null end,
    'grossProfit', case when count(*)=count(cost) then coalesce(sum(sign*(revenue-cost)),0) else null end,
    'knownCost', sum(sign*cost) filter(where cost is not null),
    'knownGrossProfit', sum(sign*(revenue-cost)) filter(where cost is not null),
    'knownNetRevenue', coalesce(sum(sign*revenue) filter(where cost is not null),0),
    'knownCostLines', count(cost), 'lineCount', count(*)) as metrics from current_filtered group by issue_date
  ), previous_day as (
    select issue_date,jsonb_build_object(
    'quantity', case when count(distinct unit) <= 1 and count(*) filter(where unit='Sin unidad')=0 then coalesce(sum(sign * quantity),0) else null end,
    'quantityIssued', case when count(distinct unit) <= 1 and count(*) filter(where unit='Sin unidad')=0 then coalesce(sum(quantity) filter(where sign=1),0) else null end,
    'quantityReturned', case when count(distinct unit) <= 1 and count(*) filter(where unit='Sin unidad')=0 then coalesce(sum(quantity) filter(where sign=-1),0) else null end,
    'revenue', coalesce(sum(sign * revenue),0),
    'issuedRevenue', coalesce(sum(revenue) filter(where sign=1),0),
    'returnedRevenue', coalesce(sum(revenue) filter(where sign=-1),0),
    'cost', case when count(*)=count(cost) then coalesce(sum(sign*cost),0) else null end,
    'grossProfit', case when count(*)=count(cost) then coalesce(sum(sign*(revenue-cost)),0) else null end,
    'knownCost', sum(sign*cost) filter(where cost is not null),
    'knownGrossProfit', sum(sign*(revenue-cost)) filter(where cost is not null),
    'knownNetRevenue', coalesce(sum(sign*revenue) filter(where cost is not null),0),
    'knownCostLines', count(cost), 'lineCount', count(*)) as metrics from previous_filtered group by issue_date
  ), docs as (
    select document_id,document_type,number,point_of_sale,issue_date,jsonb_build_object(
    'quantity', case when count(distinct unit) <= 1 and count(*) filter(where unit='Sin unidad')=0 then coalesce(sum(sign * quantity),0) else null end,
    'quantityIssued', case when count(distinct unit) <= 1 and count(*) filter(where unit='Sin unidad')=0 then coalesce(sum(quantity) filter(where sign=1),0) else null end,
    'quantityReturned', case when count(distinct unit) <= 1 and count(*) filter(where unit='Sin unidad')=0 then coalesce(sum(quantity) filter(where sign=-1),0) else null end,
    'revenue', coalesce(sum(sign * revenue),0),
    'issuedRevenue', coalesce(sum(revenue) filter(where sign=1),0),
    'returnedRevenue', coalesce(sum(revenue) filter(where sign=-1),0),
    'cost', case when count(*)=count(cost) then coalesce(sum(sign*cost),0) else null end,
    'grossProfit', case when count(*)=count(cost) then coalesce(sum(sign*(revenue-cost)),0) else null end,
    'knownCost', sum(sign*cost) filter(where cost is not null),
    'knownGrossProfit', sum(sign*(revenue-cost)) filter(where cost is not null),
    'knownNetRevenue', coalesce(sum(sign*revenue) filter(where cost is not null),0),
    'knownCostLines', count(cost), 'lineCount', count(*)) as metrics
    from current_filtered where v_docs group by document_id,document_type,number,point_of_sale,issue_date
  ), doc_page as (
    select * from docs order by issue_date desc,document_id offset ((p_page::bigint-1)*p_page_size) limit p_page_size
  ), units as (
    select count(distinct unit) as n,coalesce(bool_or(unit='Sin unidad'),false) as unknown_unit,min(unit) as single_unit from (select unit from current_filtered union select unit from previous_filtered) u
  ), empty_metrics as (select jsonb_build_object(
    'quantity', case when count(distinct unit) <= 1 and count(*) filter(where unit='Sin unidad')=0 then coalesce(sum(sign * quantity),0) else null end,
    'quantityIssued', case when count(distinct unit) <= 1 and count(*) filter(where unit='Sin unidad')=0 then coalesce(sum(quantity) filter(where sign=1),0) else null end,
    'quantityReturned', case when count(distinct unit) <= 1 and count(*) filter(where unit='Sin unidad')=0 then coalesce(sum(quantity) filter(where sign=-1),0) else null end,
    'revenue', coalesce(sum(sign * revenue),0),
    'issuedRevenue', coalesce(sum(revenue) filter(where sign=1),0),
    'returnedRevenue', coalesce(sum(revenue) filter(where sign=-1),0),
    'cost', case when count(*)=count(cost) then coalesce(sum(sign*cost),0) else null end,
    'grossProfit', case when count(*)=count(cost) then coalesce(sum(sign*(revenue-cost)),0) else null end,
    'knownCost', sum(sign*cost) filter(where cost is not null),
    'knownGrossProfit', sum(sign*(revenue-cost)) filter(where cost is not null),
    'knownNetRevenue', coalesce(sum(sign*revenue) filter(where cost is not null),0),
    'knownCostLines', count(cost), 'lineCount', count(*)) as metrics from current_filtered where false)
  select jsonb_build_object(
    'metricVersion',3,'from',p_from,'to',p_to,'compareFrom',p_compare_from,'compareTo',p_compare_to,
    'capabilities',jsonb_build_object('stock',true,'documents',v_docs,'customers',v_customers),
    'product',(select jsonb_build_object('itemId',i.id,'name',i.name,'sku',i.sku,'unit',coalesce(p_unit,case when u.n=1 then u.single_unit end),
      'brand',i.brand,'model',i.model,'attributes',i.attributes,'category',coalesce(nullif(btrim(i.category),''),'Sin categoría'),
      'previousRevenue',case when p_compare_from is not null then (pt.metrics->>'revenue')::numeric end,
      'previousQuantity',case when p_compare_from is not null and u.n<=1 and not u.unknown_unit then (pt.metrics->>'quantity')::numeric end,
      'sharePct',null,
      'unitBreakdown',(select coalesce(jsonb_agg(jsonb_build_object('unit',ub.unit)||ub.metrics order by ub.unit),'[]'::jsonb)
        from (select f.unit,jsonb_build_object(
          'quantity',case when f.unit<>'Sin unidad' then sum(f.sign*f.quantity) end,
          'quantityIssued',case when f.unit<>'Sin unidad' then coalesce(sum(f.quantity) filter(where f.sign=1),0) end,
          'quantityReturned',case when f.unit<>'Sin unidad' then coalesce(sum(f.quantity) filter(where f.sign=-1),0) end,
          'revenue',sum(f.sign*f.revenue)) as metrics from current_filtered f group by f.unit) ub)) || t.metrics from public.items i where i.company_id=p_company_id and i.id=p_item_id),
    'buckets',case when exists(select 1 from public.items i where i.company_id=p_company_id and i.id=p_item_id) then
      coalesce((select jsonb_agg(coalesce(d.metrics,e.metrics) || jsonb_build_object('periodStart',days.day,'periodEnd',days.day,
        'quantity',case when u.n<=1 and not u.unknown_unit then coalesce((d.metrics->>'quantity')::numeric,0) end,
        'quantityIssued',case when u.n<=1 and not u.unknown_unit then coalesce((d.metrics->>'quantityIssued')::numeric,0) end,
        'quantityReturned',case when u.n<=1 and not u.unknown_unit then coalesce((d.metrics->>'quantityReturned')::numeric,0) end,
        'previousRevenue',case when p_compare_from is not null then coalesce((pd.metrics->>'revenue')::numeric,0) end,
        'previousQuantity',case when p_compare_from is not null and u.n<=1 and not u.unknown_unit then coalesce((pd.metrics->>'quantity')::numeric,0) end)
        order by days.day) from days left join by_day d on d.issue_date=days.day
        left join previous_day pd on pd.issue_date=p_compare_from+(days.day-p_from)),'[]'::jsonb) else '[]'::jsonb end,
    'documents',coalesce((select jsonb_agg(jsonb_build_object('documentId',document_id,'documentType',document_type,
      'number',number,'pointOfSale',point_of_sale,'issueDate',issue_date)||metrics order by issue_date desc,document_id)
      from doc_page),'[]'::jsonb),
    'documentTotal',(select count(*) from docs)
  ) into v_result from totals t cross join previous_totals pt cross join units u cross join empty_metrics e;
  return v_result;
end $$;

revoke all on function public._dashboard_analysis_assert_scope(uuid,date,date,date,date) from public,anon,authenticated;
revoke all on function public._dashboard_analysis_lines(uuid,date,date,uuid) from public,anon,authenticated;
revoke all on function public.get_dashboard_analysis_products(uuid,date,date,text,text,text,integer,integer,date,date) from public,anon,authenticated;
revoke all on function public.get_dashboard_analysis_product_detail(uuid,uuid,date,date,text,date,date,integer,integer) from public,anon,authenticated;
grant execute on function public.get_dashboard_analysis_products(uuid,date,date,text,text,text,integer,integer,date,date) to authenticated;
grant execute on function public.get_dashboard_analysis_product_detail(uuid,uuid,date,date,text,date,date,integer,integer) to authenticated;
notify pgrst,'reload schema';
commit;
