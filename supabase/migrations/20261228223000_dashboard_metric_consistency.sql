begin;

-- Dashboard reporting only. No writes to operational documents, stock or cash.
-- Cash totals use the same signed adjustment and expense semantics as Caja.
-- Profit is known-line contribution excluding missing/zero base-cost snapshots.
-- The frontend requires metricVersion=2 before displaying corrected figures.
create or replace function public.get_dashboard_timeseries(
  p_company_id uuid,
  p_granularity text,
  p_from date,
  p_to date
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_granularity text := lower(btrim(coalesce(p_granularity, '')));
  v_step interval;
  v_first_bucket date;
  v_max_days integer;
  v_buckets jsonb;
  v_payment_methods jsonb;
  v_can_view_cash boolean;
begin
  if p_company_id is null then
    raise exception using
      errcode = '22023',
      message = 'La empresa es obligatoria';
  end if;

  if p_from is null or p_to is null then
    raise exception using
      errcode = '22023',
      message = 'El rango de fechas es obligatorio';
  end if;

  if p_from > p_to then
    raise exception using
      errcode = '22023',
      message = 'La fecha inicial no puede ser posterior a la fecha final';
  end if;

  case v_granularity
    when 'day' then
      v_step := interval '1 day';
      v_first_bucket := p_from;
      v_max_days := 366;
    when 'week' then
      v_step := interval '1 week';
      v_first_bucket := date_trunc('week', p_from)::date;
      v_max_days := 1095;
    when 'month' then
      v_step := interval '1 month';
      v_first_bucket := date_trunc('month', p_from)::date;
      v_max_days := 3653;
    else
      raise exception using
        errcode = '22023',
        message = 'La granularidad debe ser day, week o month';
  end case;

  if (p_to - p_from + 1) > v_max_days then
    raise exception using
      errcode = '22023',
      message = format(
        'El rango máximo para granularidad %s es de %s días',
        v_granularity,
        v_max_days
      );
  end if;

  if v_actor is null
    or not public.is_company_member(v_actor, p_company_id)
  then
    raise exception using
      errcode = '42501',
      message = 'No tienes acceso activo a la empresa indicada';
  end if;

  v_can_view_cash := public.has_company_permission(v_actor, p_company_id, 'cash.view');

  with bucket_series as (
    select generated_at::date as period_start
    from generate_series(
      v_first_bucket::timestamp,
      p_to::timestamp,
      v_step
    ) generated_at
  ),
  sales_by_bucket as (
    select
      case v_granularity
        when 'day' then cs.business_date
        when 'week' then date_trunc('week', cs.business_date)::date
        else date_trunc('month', cs.business_date)::date
      end as period_start,
      sum(cs.amount_total)::numeric as total,
      coalesce(sum(cs.amount_total) filter (where cs.payment_method::text in ('EFECTIVO', 'EFECTIVO_REMITO', 'EFECTIVO_FACTURABLE')), 0)::numeric as physical,
      coalesce(sum(cs.amount_total) filter (where cs.payment_method::text = 'CUENTA_CORRIENTE'), 0)::numeric as credit,
      coalesce(sum(cs.amount_total) filter (where cs.payment_method::text not in ('CUENTA_CORRIENTE', 'SERVICIOS_REMITO')), 0)::numeric as collected,
      count(*)::integer as sale_count
    from public.cash_sales cs
    where v_can_view_cash
      and cs.company_id = p_company_id
      and cs.business_date between p_from and p_to
      and cs.status <> 'ANULADA'
    group by 1
  ),
  expenses_by_bucket as (
    select
      case v_granularity
        when 'day' then ce.business_date
        when 'week' then date_trunc('week', ce.business_date)::date
        else date_trunc('month', ce.business_date)::date
      end as period_start,
      sum(ce.amount_total)::numeric as total,
      coalesce(sum(ce.amount_total) filter (where ce.expense_kind = 'CAJA'), 0)::numeric as physical,
      count(*)::integer as expense_count
    from public.cash_expenses ce
    where v_can_view_cash
      and ce.company_id = p_company_id
      and ce.business_date between p_from and p_to
      and ce.cancelled_at is null
    group by 1
  ),
  adjustments_by_bucket as (
    select
      case v_granularity
        when 'day' then ca.business_date
        when 'week' then date_trunc('week', ca.business_date)::date
        else date_trunc('month', ca.business_date)::date
      end as period_start,
      sum(ca.signed_amount)::numeric as total,
      count(*)::integer as adjustment_count
    from public.cash_adjustments ca
    where v_can_view_cash
      and ca.company_id = p_company_id
      and ca.business_date between p_from and p_to
      and ca.cancelled_at is null
    group by 1
  ),
  document_profit_lines as (
    select
      case v_granularity
        when 'day' then d.issue_date
        when 'week' then date_trunc('week', d.issue_date)::date
        else date_trunc('month', d.issue_date)::date
      end as period_start,
      d.id as document_id,
      case when d.doc_type = 'REMITO_DEVOLUCION' then -1 else 1 end::numeric as sign,
      coalesce(dl.line_total, dl.quantity * dl.unit_price, 0)::numeric as gross_line,
      greatest(coalesce(dl.tax_pct, 0), 0)::numeric as tax_pct,
      coalesce(dl.base_cost_snapshot, 0) > 0 as cost_known,
      greatest(coalesce(dl.base_cost_snapshot, 0), 0)::numeric
        * greatest(coalesce(dl.quantity, 0), 0)::numeric as product_cost
    from public.documents d
    join public.document_lines dl on dl.document_id = d.id
    where v_can_view_cash
      and d.company_id = p_company_id
      and d.issue_date between p_from and p_to
      and d.status = 'EMITIDO'
      and d.doc_type in ('REMITO', 'REMITO_DEVOLUCION')
      and coalesce(d.customer_kind, 'GENERAL') <> 'INTERNO'
  ),
  profit_by_bucket as (
    select
      dpl.period_start,
      sum(
        dpl.sign
          * case
              when dpl.tax_pct > 0
                then dpl.gross_line / (1 + dpl.tax_pct / 100)
              else dpl.gross_line
            end
      )::numeric as net_revenue,
      sum(
        dpl.sign
          * (
              case
                when dpl.tax_pct > 0
                  then dpl.gross_line / (1 + dpl.tax_pct / 100)
                else dpl.gross_line
              end
              - dpl.product_cost
            )
      ) filter (where dpl.cost_known)::numeric as gross_profit,
      coalesce(sum(dpl.sign * dpl.gross_line / (1 + dpl.tax_pct / 100)) filter (where dpl.cost_known), 0)::numeric as known_net_revenue,
      count(*) filter (where dpl.cost_known)::integer as known_cost_lines,
      count(*)::integer as line_count,
      coalesce(sum(dpl.sign * dpl.gross_line), 0)::numeric as gross_revenue,
      coalesce(sum(dpl.sign * dpl.product_cost) filter (where dpl.cost_known), 0)::numeric as known_cost,
      count(distinct dpl.document_id)::integer as document_count
    from document_profit_lines dpl
    group by dpl.period_start
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'periodStart', greatest(b.period_start, p_from),
        'periodEnd', least((b.period_start + v_step)::date - 1, p_to),
        'sales', coalesce(s.total, 0) + coalesce(a.total, 0),
        'registeredSales', coalesce(s.total, 0),
        'creditSales', coalesce(s.credit, 0),
        'collectedSales', coalesce(s.collected, 0),
        'physicalCash', coalesce(s.physical, 0),
        'physicalCashExpected', coalesce(s.physical, 0) - coalesce(e.physical, 0),
        'adjustments', coalesce(a.total, 0),
        'adjustmentCount', coalesce(a.adjustment_count, 0),
        'salesCount', coalesce(s.sale_count, 0),
        'expenses', coalesce(e.total, 0),
        'expenseCount', coalesce(e.expense_count, 0),
        'cashNet', coalesce(s.total, 0) + coalesce(a.total, 0) - coalesce(e.total, 0),
        'netRevenue', coalesce(p.net_revenue, 0),
        'grossProfit', coalesce(p.gross_profit, 0),
        'grossRevenue', coalesce(p.gross_revenue, 0),
        'knownCost', coalesce(p.known_cost, 0),
        'knownNetRevenue', coalesce(p.known_net_revenue, 0),
        'knownCostLines', coalesce(p.known_cost_lines, 0),
        'lineCount', coalesce(p.line_count, 0),
        'documentCount', coalesce(p.document_count, 0)
      )
      order by b.period_start
    ),
    '[]'::jsonb
  )
  into v_buckets
  from bucket_series b
  left join sales_by_bucket s using (period_start)
  left join expenses_by_bucket e using (period_start)
  left join adjustments_by_bucket a using (period_start)
  left join profit_by_bucket p using (period_start);

  select coalesce(jsonb_agg(jsonb_build_object(
    'method', ranked.method, 'total', ranked.total, 'count', ranked.count
  ) order by ranked.total desc), '[]'::jsonb)
  into v_payment_methods
  from (
    select method, sum(total)::numeric as total, sum(count)::integer as count
    from (
      select cs.payment_method::text as method, sum(cs.amount_total)::numeric as total, count(*)::integer as count
      from public.cash_sales cs
      where v_can_view_cash
        and cs.company_id = p_company_id
        and cs.business_date between p_from and p_to
        and cs.status <> 'ANULADA'
      group by cs.payment_method
      union all
      select 'SERVICIOS_REMITO', sum(ca.signed_amount), 0
      from public.cash_adjustments ca
      where v_can_view_cash and ca.company_id = p_company_id
        and ca.business_date between p_from and p_to and ca.cancelled_at is null
      having count(*) > 0
    ) movements
    group by method
  ) ranked;

  return jsonb_build_object(
    'metricVersion', 2,
    'canViewCash', v_can_view_cash,
    'granularity', v_granularity,
    'from', p_from,
    'to', p_to,
    'buckets', v_buckets,
    'paymentMethods', v_payment_methods
  );
end;
$$;

create or replace function public.get_dashboard_period_product_insights(
  p_company_id uuid,
  p_from date,
  p_to date
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_result jsonb;
begin
  if p_company_id is null or p_from is null or p_to is null or p_from > p_to then
    raise exception using errcode = '22023', message = 'Rango de dashboard invalido';
  end if;
  if (p_to - p_from + 1) > 366 then
    raise exception using errcode = '22023', message = 'El rango maximo es de 366 dias';
  end if;
  if v_actor is null
    or not public.is_company_member(v_actor, p_company_id)
    or not public.has_company_permission(v_actor, p_company_id, 'cash.view') then
    raise exception using errcode = '42501', message = 'No tienes permisos para ver estas metricas';
  end if;

  with sold as (
    select
      dl.item_id,
      i.brand, i.model, i.attributes,
      coalesce(i.name, dl.description, 'Producto') as name,
      coalesce(i.sku, dl.sku_snapshot) as sku,
      coalesce(nullif(dl.unit, ''), i.unit, 'un') as unit,
      sum((case when d.doc_type = 'REMITO_DEVOLUCION' then -1 else 1 end) * coalesce(dl.quantity, 0))::numeric as quantity,
      sum((case when d.doc_type = 'REMITO_DEVOLUCION' then -1 else 1 end) * coalesce(dl.line_total, dl.quantity * dl.unit_price, 0) / (1 + greatest(coalesce(dl.tax_pct, 0), 0) / 100))::numeric as revenue,
      coalesce(sum((case when d.doc_type = 'REMITO_DEVOLUCION' then -1 else 1 end) * coalesce(dl.quantity, 0) * dl.base_cost_snapshot) filter (where dl.base_cost_snapshot > 0), 0)::numeric as cost,
      coalesce(sum((case when d.doc_type = 'REMITO_DEVOLUCION' then -1 else 1 end) * coalesce(dl.line_total, dl.quantity * dl.unit_price, 0) / (1 + greatest(coalesce(dl.tax_pct, 0), 0) / 100)) filter (where dl.base_cost_snapshot > 0), 0)::numeric as known_revenue,
      count(*) filter (where dl.base_cost_snapshot > 0)::integer as known_lines,
      count(*)::integer as line_count
    from public.documents d
    join public.document_lines dl on dl.document_id = d.id
    left join public.items i on i.id = dl.item_id and i.company_id = d.company_id
    where d.company_id = p_company_id
      and d.issue_date between p_from and p_to
      and d.status = 'EMITIDO'
      and d.doc_type in ('REMITO', 'REMITO_DEVOLUCION')
      and coalesce(d.customer_kind, 'GENERAL') <> 'INTERNO'
    group by dl.item_id, i.brand, i.model, i.attributes, coalesce(i.name, dl.description, 'Producto'), coalesce(i.sku, dl.sku_snapshot), coalesce(nullif(dl.unit, ''), i.unit, 'un')
  )
  select jsonb_build_object(
    'metricVersion', 2,
    'totals', jsonb_build_object(
      'revenue', coalesce(sum(revenue), 0),
      'cost', coalesce(sum(cost), 0),
      'grossProfit', coalesce(sum(known_revenue - cost), 0),
      'knownNetRevenue', coalesce(sum(known_revenue), 0),
      'knownCostLines', coalesce(sum(known_lines), 0),
      'lineCount', coalesce(sum(line_count), 0)
    ),
    'topItems', coalesce((
      select jsonb_agg(jsonb_build_object(
        'itemId', item_id, 'name', name, 'sku', sku, 'unit', unit,
        'brand', brand, 'model', model, 'attributes', attributes,
        'quantity', quantity, 'revenue', revenue, 'cost', cost,
        'grossProfit', known_revenue - cost,
        'knownCostLines', known_lines, 'lineCount', line_count
      ) order by revenue desc)
      from (select * from sold order by revenue desc limit 10) ranked
    ), '[]'::jsonb)
  ) into v_result
  from sold;

  return v_result;
end;
$$;

create or replace function public._get_dashboard_operational_overview_impl(p_company_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_result jsonb;
  v_can_cash boolean;
  v_can_customers boolean;
  v_can_documents boolean;
  v_can_billing boolean;
  v_today date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if v_actor is null or not public.is_company_member(v_actor, p_company_id) then
    raise exception 'No tienes acceso a la empresa indicada';
  end if;

  v_can_cash := public.has_company_permission(v_actor, p_company_id, 'cash.view');
  v_can_customers := public.has_company_permission(v_actor, p_company_id, 'customers.view');
  v_can_documents := public.has_company_permission(v_actor, p_company_id, 'documents.view');
  v_can_billing := public.has_company_permission(v_actor, p_company_id, 'billing.view');

  with
  active_items as (
    select id, name, sku, attributes, category
    from public.items
    where company_id = p_company_id
      and is_active = true
  ),
  stock_levels as (
    select
      sm.item_id,
      sum(case when sm.type = 'OUT' then -sm.quantity else sm.quantity end)::numeric as quantity
    from public.stock_movements sm
    where sm.company_id = p_company_id
    group by sm.item_id
  ),
  inventory as (
    select
      i.id,
      i.name,
      i.sku,
      i.attributes,
      coalesce(nullif(btrim(i.category), ''), 'Sin categoria') as category,
      greatest(coalesce(s.quantity, 0), 0)::numeric as quantity,
      greatest(coalesce(p.base_cost, 0), 0)::numeric as base_cost,
      greatest(coalesce(s.quantity, 0), 0)::numeric * greatest(coalesce(p.base_cost, 0), 0)::numeric as stock_value
    from active_items i
    left join stock_levels s on s.item_id = i.id
    left join public.item_pricing_base p
      on p.company_id = p_company_id
     and p.item_id = i.id
  ),
  inventory_metrics as (
    select
      coalesce(sum(stock_value), 0)::numeric as inventory_value,
      coalesce(sum(quantity), 0)::numeric as inventory_units,
      count(*) filter (where quantity > 0)::integer as items_with_stock,
      count(*)::integer as active_items,
      count(*) filter (where quantity > 0 and base_cost <= 0)::integer as items_without_cost,
      count(*) filter (where quantity > 0 and base_cost > 0)::integer as valued_items
    from inventory
  ),
  top_items as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'itemId', ranked.id,
      'name', trim(concat(ranked.name, case when nullif(btrim(ranked.attributes), '') is not null then ' - ' || ranked.attributes else '' end)),
      'sku', ranked.sku,
      'quantity', ranked.quantity,
      'baseCost', ranked.base_cost,
      'stockValue', ranked.stock_value
    ) order by ranked.stock_value desc), '[]'::jsonb) as value
    from (
      select *
      from inventory
      where stock_value > 0
      order by stock_value desc
      limit 5
    ) ranked
  ),
  category_values as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'category', ranked.category,
      'value', ranked.value
    ) order by ranked.value desc), '[]'::jsonb) as value
    from (
      select category, sum(stock_value)::numeric as value
      from inventory
      where stock_value > 0
      group by category
      order by value desc
      limit 5
    ) ranked
  ),
  month_buckets as (
    select generate_series(
      date_trunc('month', v_today) - interval '5 months',
      date_trunc('month', v_today),
      interval '1 month'
    )::date as month_start
  ),
  monthly_sales as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'month', to_char(b.month_start, 'YYYY-MM'),
      'total', coalesce(s.total, 0),
      'count', coalesce(s.count, 0)
    ) order by b.month_start), '[]'::jsonb) as value
    from month_buckets b
    left join (
      select
        date_trunc('month', business_date)::date as month_start,
        sum(amount_total)::numeric as total,
        count(*)::integer as count
      from public.cash_sales
      where company_id = p_company_id
        and v_can_cash
        and status <> 'ANULADA'
        and business_date <= v_today and business_date >= date_trunc('month', v_today) - interval '5 months'
      group by date_trunc('month', business_date)::date
    ) s on s.month_start = b.month_start
  ),
  operations as (
    select
      coalesce((select sum(amount_total) from public.cash_sales where v_can_cash and company_id = p_company_id and status <> 'ANULADA' and business_date = v_today), 0)::numeric as sales_today,
      coalesce((select count(*) from public.cash_sales where v_can_cash and company_id = p_company_id and status <> 'ANULADA' and business_date = v_today), 0)::integer as sales_today_count,
      coalesce((select sum(amount_total) from public.cash_sales where v_can_cash and company_id = p_company_id and status <> 'ANULADA' and business_date <= v_today and business_date >= date_trunc('month', v_today)::date), 0)::numeric as sales_month,
      coalesce((
        select sum(greatest(customer_balance, 0))
        from (
          select sum(case when entry_type = 'DEBIT' then amount else -amount end)::numeric as customer_balance
          from public.customer_account_entries
          where v_can_customers
            and company_id = p_company_id
          group by customer_id
        ) customer_balances
      ), 0)::numeric as accounts_receivable,
      coalesce((select count(*) from public.cash_sales where v_can_cash and company_id = p_company_id and status <> 'ANULADA' and status = 'PENDIENTE_COMPROBANTE'), 0)::integer as pending_receipts,
      coalesce((select count(*) from public.documents where v_can_documents and company_id = p_company_id and status = 'BORRADOR'), 0)::integer as draft_documents,
      coalesce((select count(*) from public.service_jobs where v_can_customers and company_id = p_company_id and archived_at is null and status in ('OPEN', 'IN_PROGRESS', 'ON_HOLD')), 0)::integer as open_jobs,
      coalesce((select count(*) from public.service_jobs where v_can_customers and company_id = p_company_id and archived_at is null and status in ('OPEN', 'IN_PROGRESS', 'ON_HOLD') and priority in ('HIGH', 'URGENT')), 0)::integer as priority_jobs,
      coalesce((select count(*) from public.service_documents where v_can_documents and company_id = p_company_id and status = 'SENT'), 0)::integer as sent_service_quotes,
      coalesce((select count(*) from public.billing_documents where v_can_billing and company_id = p_company_id and fiscal_status in ('DRAFT', 'READY_TO_AUTHORIZE', 'REJECTED')), 0)::integer as pending_billing
  )
  select jsonb_build_object(
    'metrics', jsonb_build_object(
      'inventoryValue', m.inventory_value,
      'inventoryUnits', m.inventory_units,
      'itemsWithStock', m.items_with_stock,
      'activeItems', m.active_items,
      'itemsWithoutCost', m.items_without_cost,
      'valuedItemsShare', case when m.items_with_stock > 0 then round((m.valued_items::numeric / m.items_with_stock) * 100) else 0 end,
      'salesToday', o.sales_today,
      'salesTodayCount', o.sales_today_count,
      'salesMonth', o.sales_month,
      'accountsReceivable', o.accounts_receivable
    ),
    'actions', jsonb_build_array(
      jsonb_build_object('key', 'missing-cost', 'label', 'Stock sin costo base', 'count', m.items_without_cost, 'detail', 'No entra en la valorizacion del capital.', 'href', '/price-lists?tab=base', 'tone', 'warning'),
      jsonb_build_object('key', 'pending-receipts', 'label', 'Ventas sin comprobante', 'count', o.pending_receipts, 'detail', 'Ventas de caja que aun requieren comprobante.', 'href', '/cash', 'tone', 'warning'),
      jsonb_build_object('key', 'open-jobs', 'label', 'Trabajos abiertos', 'count', o.open_jobs, 'detail', concat(o.priority_jobs, ' con prioridad alta o urgente.'), 'href', '/service-jobs', 'tone', case when o.priority_jobs > 0 then 'danger' else 'info' end),
      jsonb_build_object('key', 'sent-quotes', 'label', 'Presupuestos de servicio enviados', 'count', o.sent_service_quotes, 'detail', 'Esperan aprobacion o rechazo del cliente.', 'href', '/services/documents', 'tone', 'info'),
      jsonb_build_object('key', 'pending-billing', 'label', 'Facturacion pendiente', 'count', o.pending_billing, 'detail', 'Borradores, comprobantes por autorizar o rechazados.', 'href', '/billing', 'tone', 'warning'),
      jsonb_build_object('key', 'draft-documents', 'label', 'Documentos en borrador', 'count', o.draft_documents, 'detail', 'Documentos comerciales que todavia no se emitieron.', 'href', '/documents', 'tone', 'default')
    ),
    'monthlySales', ms.value,
    'topItemsByValue', ti.value,
    'categoryValues', cv.value
  )
  into v_result
  from inventory_metrics m
  cross join operations o
  cross join monthly_sales ms
  cross join top_items ti
  cross join category_values cv;

  return v_result;
end;
$$;

create or replace function public.get_dashboard_operational_overview(p_company_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_can_stock boolean;
  v_result jsonb;
  v_actions jsonb;
begin
  if v_actor is null or not public.is_company_member(v_actor, p_company_id) then
    raise exception 'No tienes acceso a la empresa indicada';
  end if;

  v_can_stock := public.has_company_permission(v_actor, p_company_id, 'stock.view');
  v_result := public._get_dashboard_operational_overview_impl(p_company_id);

  v_result := jsonb_set(
    v_result,
    '{capabilities}',
    coalesce(v_result -> 'capabilities', '{}'::jsonb)
      || jsonb_build_object(
        'stock', v_can_stock,
        'cash', public.has_company_permission(v_actor, p_company_id, 'cash.view'),
        'customers', public.has_company_permission(v_actor, p_company_id, 'customers.view')
      ),
    true
  );

  if not v_can_stock then
    v_result := jsonb_set(
      v_result,
      '{metrics}',
      coalesce(v_result -> 'metrics', '{}'::jsonb)
        - 'inventoryValue'
        - 'inventoryUnits'
        - 'itemsWithStock'
        - 'activeItems'
        - 'itemsWithoutCost'
        - 'valuedItemsShare',
      true
    );

    select coalesce(jsonb_agg(action), '[]'::jsonb)
    into v_actions
    from jsonb_array_elements(coalesce(v_result -> 'actions', '[]'::jsonb)) action
    where action ->> 'key' <> 'missing-cost';

    v_result := jsonb_set(v_result, '{actions}', v_actions, true)
      - 'topItemsByValue'
      - 'categoryValues';
  end if;

  return v_result;
end;
$$;

revoke all on function public.get_dashboard_operational_overview(uuid) from public;
grant execute on function public.get_dashboard_operational_overview(uuid) to authenticated;

create or replace function public._get_dashboard_business_insights_impl(p_company_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_can_cash boolean;
  v_result jsonb;
  v_today date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if v_actor is null or not public.is_company_member(v_actor, p_company_id) then
    raise exception 'No tienes acceso a la empresa indicada';
  end if;

  v_can_cash := public.has_company_permission(v_actor, p_company_id, 'cash.view');

  with
  month_buckets as (
    select generate_series(
      date_trunc('month', v_today) - interval '5 months',
      date_trunc('month', v_today),
      interval '1 month'
    )::date as month_start
  ),
  monthly_sales as (
    select
      date_trunc('month', business_date)::date as month_start,
      sum(amount_total)::numeric as total,
      count(*)::integer as count
    from public.cash_sales
    where v_can_cash
      and company_id = p_company_id
      and status <> 'ANULADA'
      and business_date <= v_today and business_date >= date_trunc('month', v_today) - interval '5 months'
    group by date_trunc('month', business_date)::date
  ),
  monthly_expenses as (
    select
      date_trunc('month', business_date)::date as month_start,
      sum(amount_total)::numeric as total
    from public.cash_expenses
    where v_can_cash
      and company_id = p_company_id
      and cancelled_at is null
      and business_date <= v_today and business_date >= date_trunc('month', v_today) - interval '5 months'
    group by date_trunc('month', business_date)::date
  ),
  monthly_adjustments as (
    select date_trunc('month', business_date)::date as month_start, sum(signed_amount)::numeric as total
    from public.cash_adjustments
    where v_can_cash and company_id = p_company_id and cancelled_at is null
      and business_date between (date_trunc('month', v_today) - interval '5 months')::date and v_today
    group by 1
  ),
  monthly_cash as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'month', to_char(b.month_start, 'YYYY-MM'),
      'sales', coalesce(s.total, 0) + coalesce(a.total, 0),
      'expenses', coalesce(e.total, 0),
      'net', coalesce(s.total, 0) + coalesce(a.total, 0) - coalesce(e.total, 0),
      'count', coalesce(s.count, 0)
    ) order by b.month_start), '[]'::jsonb) as value
    from month_buckets b
    left join monthly_sales s on s.month_start = b.month_start
    left join monthly_expenses e on e.month_start = b.month_start
    left join monthly_adjustments a on a.month_start = b.month_start
  ),
  document_profit_lines as (
    select
      d.id as document_id,
      date_trunc('month', d.issue_date)::date as month_start,
      case when d.doc_type = 'REMITO_DEVOLUCION' then -1 else 1 end::numeric as sign,
      coalesce(dl.line_total, dl.quantity * dl.unit_price, 0)::numeric as gross_line,
      greatest(coalesce(dl.tax_pct, 0), 0)::numeric as tax_pct,
      coalesce(dl.base_cost_snapshot, 0) > 0 as cost_known,
      greatest(coalesce(dl.base_cost_snapshot, 0), 0)::numeric * greatest(coalesce(dl.quantity, 0), 0)::numeric as product_cost
    from public.documents d
    join public.document_lines dl on dl.document_id = d.id
    where v_can_cash
      and d.company_id = p_company_id
      and d.status = 'EMITIDO'
      and d.doc_type in ('REMITO', 'REMITO_DEVOLUCION')
      and coalesce(d.customer_kind, 'GENERAL') <> 'INTERNO'
      and d.issue_date <= v_today and d.issue_date >= date_trunc('month', v_today) - interval '5 months'
  ),
  monthly_profit_source as (
    select
      month_start,
      sum(sign * gross_line)::numeric as gross_revenue,
      sum(sign * case when tax_pct > 0 then gross_line / (1 + tax_pct / 100) else gross_line end)::numeric as net_revenue,
      sum(sign * case when tax_pct > 0 then gross_line - (gross_line / (1 + tax_pct / 100)) else 0 end)::numeric as tax_total,
      sum(sign * product_cost) filter (where cost_known)::numeric as product_cost,
      sum(sign * ((case when tax_pct > 0 then gross_line / (1 + tax_pct / 100) else gross_line end) - product_cost)) filter (where cost_known)::numeric as gross_profit,
      sum(sign * gross_line / (1 + tax_pct / 100)) filter (where cost_known)::numeric as known_net_revenue,
      count(distinct document_id)::integer as count
    from document_profit_lines
    group by month_start
  ),
  monthly_profit as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'month', to_char(b.month_start, 'YYYY-MM'),
      'grossRevenue', coalesce(p.gross_revenue, 0),
      'netRevenue', coalesce(p.net_revenue, 0),
      'tax', coalesce(p.tax_total, 0),
      'productCost', coalesce(p.product_cost, 0),
      'grossProfit', coalesce(p.gross_profit, 0),
      'profitMarginPct', case when coalesce(p.known_net_revenue, 0) <> 0 then round((coalesce(p.gross_profit, 0) / nullif(p.known_net_revenue, 0)) * 100, 1) else 0 end,
      'count', coalesce(p.count, 0)
    ) order by b.month_start), '[]'::jsonb) as value
    from month_buckets b
    left join monthly_profit_source p on p.month_start = b.month_start
  ),
  current_profit as (
    select
      coalesce(sum(gross_revenue), 0)::numeric as gross_revenue,
      coalesce(sum(net_revenue), 0)::numeric as net_revenue,
      coalesce(sum(tax_total), 0)::numeric as tax_total,
      coalesce(sum(product_cost), 0)::numeric as product_cost,
      coalesce(sum(gross_profit), 0)::numeric as gross_profit,
      coalesce(sum(known_net_revenue), 0)::numeric as known_net_revenue
    from monthly_profit_source
    where month_start = date_trunc('month', v_today)::date
  ),
  payment_methods as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'method', ranked.payment_method,
      'total', ranked.total,
      'count', ranked.count
    ) order by ranked.total desc), '[]'::jsonb) as value
    from (
      select payment_method::text, sum(amount_total)::numeric as total, count(*)::integer as count
      from public.cash_sales
      where v_can_cash
        and company_id = p_company_id
        and status <> 'ANULADA'
        and business_date <= v_today and business_date >= date_trunc('month', v_today)::date
      group by payment_method
      order by total desc
    ) ranked
  ),
  stock_levels as (
    select
      item_id,
      sum(case when type = 'OUT' then -quantity else quantity end)::numeric as quantity,
      max(created_at) filter (where type = 'OUT') as last_out_at,
      coalesce(sum(quantity) filter (where type = 'OUT' and created_at >= v_today - interval '30 days'), 0)::numeric as out_30
    from public.stock_movements
    where company_id = p_company_id
    group by item_id
  ),
  inventory_activity as (
    select
      i.id,
      trim(concat(i.name, case when nullif(btrim(i.attributes), '') is not null then ' - ' || i.attributes else '' end)) as name,
      greatest(coalesce(s.quantity, 0), 0)::numeric as quantity,
      greatest(coalesce(p.base_cost, 0), 0)::numeric as base_cost,
      greatest(coalesce(s.quantity, 0), 0)::numeric * greatest(coalesce(p.base_cost, 0), 0)::numeric as stock_value,
      s.last_out_at,
      coalesce(s.out_30, 0)::numeric as out_30
    from public.items i
    left join stock_levels s on s.item_id = i.id
    left join public.item_pricing_base p
      on p.company_id = p_company_id
     and p.item_id = i.id
    where i.company_id = p_company_id
      and i.is_active = true
  ),
  stock_metrics as (
    select
      coalesce(sum(stock_value) filter (where quantity > 0 and (last_out_at is null or last_out_at < v_today - interval '90 days')), 0)::numeric as slow_stock_value,
      count(*) filter (where quantity > 0 and (last_out_at is null or last_out_at < v_today - interval '90 days'))::integer as slow_stock_items
    from inventory_activity
  ),
  slow_stock as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'itemId', ranked.id,
      'name', ranked.name,
      'quantity', ranked.quantity,
      'stockValue', ranked.stock_value,
      'lastOutAt', ranked.last_out_at
    ) order by ranked.stock_value desc), '[]'::jsonb) as value
    from (
      select *
      from inventory_activity
      where quantity > 0
        and stock_value > 0
        and (last_out_at is null or last_out_at < v_today - interval '90 days')
      order by stock_value desc
      limit 5
    ) ranked
  ),
  stock_velocity as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'itemId', ranked.id,
      'name', ranked.name,
      'out30', ranked.out_30,
      'currentStock', ranked.quantity
    ) order by ranked.out_30 desc), '[]'::jsonb) as value
    from (
      select *
      from inventory_activity
      where out_30 > 0
      order by out_30 desc
      limit 5
    ) ranked
  ),
  current_metrics as (
    select
      coalesce((select sum(amount_total) from public.cash_sales where v_can_cash and company_id = p_company_id and status <> 'ANULADA' and business_date <= v_today and business_date >= date_trunc('month', v_today)::date), 0)::numeric as sales_month,
      coalesce((select count(*) from public.cash_sales where v_can_cash and company_id = p_company_id and status <> 'ANULADA' and business_date <= v_today and business_date >= date_trunc('month', v_today)::date), 0)::integer as sales_count,
      coalesce((select sum(amount_total) from public.cash_expenses where v_can_cash and company_id = p_company_id and cancelled_at is null and business_date <= v_today and business_date >= date_trunc('month', v_today)::date), 0)::numeric as expenses_month,
      coalesce((
        select sum(amount_total)
        from public.cash_sales
        where v_can_cash
          and company_id = p_company_id
          and status <> 'ANULADA'
          and business_date <= v_today and business_date >= date_trunc('month', v_today) - interval '1 month'
          and business_date < least(date_trunc('month', v_today),
            date_trunc('month', v_today) - interval '1 month'
            + ((v_today - date_trunc('month', v_today)::date) + 1) * interval '1 day')
      ), 0)::numeric as previous_sales_month
  )
  select jsonb_build_object(
    'metrics', jsonb_build_object(
      'expensesMonth', c.expenses_month,
      'cashNetMonth', c.sales_month + coalesce((select total from monthly_adjustments where month_start = date_trunc('month', v_today)::date), 0) - c.expenses_month,
      'averageTicket', case when c.sales_count > 0 then round(c.sales_month / c.sales_count, 2) else 0 end,
      'salesGrowthComparable', c.previous_sales_month > 0,
      'salesGrowthPct', case when c.previous_sales_month > 0 then round(((c.sales_month - c.previous_sales_month) / c.previous_sales_month) * 100, 1) else 0 end,
      'slowStockValue', s.slow_stock_value,
      'slowStockItems', s.slow_stock_items,
      'salesNetMonth', cp.net_revenue,
      'taxMonth', cp.tax_total,
      'productCostMonth', cp.product_cost,
      'grossProfitMonth', cp.gross_profit,
      'profitMarginPct', case when cp.known_net_revenue <> 0 then round((cp.gross_profit / nullif(cp.known_net_revenue, 0)) * 100, 1) else 0 end
    ),
    'monthlyCash', mc.value,
    'monthlyProfit', mp.value,
    'paymentMethods', pm.value,
    'slowStock', ss.value,
    'stockVelocity', sv.value
  )
  into v_result
  from current_metrics c
  cross join current_profit cp
  cross join stock_metrics s
  cross join monthly_cash mc
  cross join monthly_profit mp
  cross join payment_methods pm
  cross join slow_stock ss
  cross join stock_velocity sv;

  return v_result;
end;
$$;


revoke all on function public.get_dashboard_operational_overview(uuid) from public, anon;
revoke all on function public._get_dashboard_operational_overview_impl(uuid) from public, anon, authenticated;
revoke all on function public._get_dashboard_business_insights_impl(uuid) from public, anon, authenticated;
revoke all on function public.get_dashboard_period_product_insights(uuid,date,date) from public, anon;
revoke all on function public.get_dashboard_timeseries(uuid,text,date,date) from public, anon;
grant execute on function public.get_dashboard_period_product_insights(uuid,date,date) to authenticated;
grant execute on function public.get_dashboard_timeseries(uuid,text,date,date) to authenticated;
notify pgrst, 'reload schema';
commit;
