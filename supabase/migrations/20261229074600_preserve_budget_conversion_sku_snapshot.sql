begin;
-- Approved catalog identity is immutable. Only a previously free-text line receives the newly linked SKU.
-- Preserve all existing status/permission, compatibility, totals and idempotency rules.
-- Explicit catalog resolution for sent/approved quotes with free-text lines.
-- The original quote's lines and prices are historical: never rewrite them.
-- This creates only a remito draft; issue_document remains the sole stock path.
create or replace function public.approve_budget_create_remito_with_links(
  p_company_id uuid,
  p_document_id uuid,
  p_price_list_id uuid,
  p_links jsonb
) returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  actor uuid := auth.uid();
  source public.documents%rowtype;
  target_id uuid;
  manual_count int;
begin
  if actor is null
    or not coalesce(public.is_company_member(actor,p_company_id),false)
    or not exists(select 1 from public.companies where id=p_company_id and status='ACTIVE')
    or not coalesce(public.has_company_permission(actor,p_company_id,'documents.approve'),false)
    or not coalesce(public.has_company_permission(actor,p_company_id,'documents.create'),false)
  then raise exception 'Sin permiso para aprobar y crear remitos en esta empresa' using errcode='42501'; end if;

  -- Share the original conversion RPC's advisory lock and duplicate prevention.
  perform pg_advisory_xact_lock(hashtextextended('budget-approval:' || p_document_id::text,0));
  select * into source from public.documents where id=p_document_id and company_id=p_company_id;
  if not found or source.doc_type <> 'PRESUPUESTO' or source.status not in ('ENVIADO','APROBADO') then
    raise exception 'Presupuesto enviado no disponible' using errcode='22023';
  end if;
  select id into target_id from public.documents
    where company_id=p_company_id and source_document_id=source.id
      and doc_type='REMITO' and status <> 'ANULADO' order by created_at limit 1;
  if found then return target_id; end if;

  if p_price_list_id is null or not exists(
    select 1 from public.price_lists where id=p_price_list_id and company_id=p_company_id
  ) then raise exception 'Lista de precios no disponible para la empresa' using errcode='23514'; end if;
  if jsonb_typeof(p_links) is distinct from 'array' or jsonb_array_length(p_links)>500 then
    raise exception 'Vinculos invalidos' using errcode='22023';
  end if;
  select count(*) into manual_count from public.document_lines where document_id=source.id and item_id is null;
  if not exists(select 1 from public.document_lines where document_id=source.id) or jsonb_array_length(p_links) <> manual_count then
    raise exception 'Vincula todas las lineas manuales del presupuesto' using errcode='23514';
  end if;
  if exists(
    select 1 from jsonb_to_recordset(p_links) as m(line_id uuid,item_id uuid)
    where m.line_id is null or m.item_id is null or not exists(
      select 1 from public.document_lines dl where dl.id=m.line_id and dl.document_id=source.id and dl.item_id is null
    )
  ) or (
    select count(distinct m.line_id) from jsonb_to_recordset(p_links) as m(line_id uuid,item_id uuid)
  ) <> manual_count then raise exception 'Cada linea manual requiere un vinculo unico del presupuesto' using errcode='23514'; end if;

  -- Validate every resolved catalog row, including original linked rows. A different
  -- unit requires an explicitly revised quote rather than silently changing quantities.
  if exists(
    select 1 from public.document_lines dl
    left join jsonb_to_recordset(p_links) as m(line_id uuid,item_id uuid) on m.line_id=dl.id
    left join public.items i on i.id=coalesce(dl.item_id,m.item_id) and i.company_id=p_company_id
    where dl.document_id=source.id and (
      i.id is null or not coalesce(i.is_active,false)
      or public.normalize_sale_unit(dl.unit) <> public.normalize_sale_unit(i.unit)
      or (public.normalize_sale_unit(i.unit)='un' and dl.quantity<>trunc(dl.quantity))
      or not exists(
        select 1 from public.price_list_items pli where pli.company_id=p_company_id and pli.price_list_id=p_price_list_id
          and pli.item_id=i.id and pli.is_active
      )
    )
  ) then raise exception 'Cada producto debe estar activo en la lista y tener la misma unidad que el presupuesto' using errcode='23514'; end if;

  if source.status='ENVIADO' then perform public.transition_document_status(source.id,'APROBADO'); end if;

  insert into public.documents (
    company_id, doc_type, status, point_of_sale, customer_id, technician_id,
    customer_name, customer_tax_condition, customer_tax_id, customer_kind,
    payment_terms, delivery_address, salesperson, price_list_id, notes,
    source_document_id, source_document_type, source_document_number_snapshot,
    subtotal,tax_total,total,created_by
  ) values (
    p_company_id,'REMITO','BORRADOR',source.point_of_sale,
    case when source.customer_kind='INTERNO' then null else source.customer_id end,
    case when source.customer_kind='INTERNO' then null else source.technician_id end,
    case when source.customer_kind='INTERNO' then null else source.customer_name end,
    case when source.customer_kind='INTERNO' then null else source.customer_tax_condition end,
    case when source.customer_kind='INTERNO' then null else source.customer_tax_id end,
    case when source.customer_kind='INTERNO' then 'GENERAL'::public.document_customer_kind else source.customer_kind end,
    case when source.customer_kind='INTERNO' then null else source.payment_terms end,
    source.delivery_address,source.salesperson,p_price_list_id,source.notes,
    source.id,source.doc_type,lpad(source.point_of_sale::text,4,'0')||'-'||lpad(source.document_number::text,8,'0'),
    source.subtotal,source.tax_total,source.total,actor
  ) returning id into target_id;

  insert into public.document_lines(
    document_id,line_order,item_id,sku_snapshot,description,unit,quantity,unit_price,
    tax_pct,pricing_mode,suggested_unit_price,base_cost_snapshot,list_flete_pct_snapshot,
    list_utilidad_pct_snapshot,list_impuesto_pct_snapshot,manual_margin_pct,
    price_overridden_by,price_overridden_at,discount_pct,line_total,created_by
  ) select target_id,dl.line_order,i.id,
    case when dl.item_id is not null then dl.sku_snapshot else i.sku end,
    dl.description,dl.unit,dl.quantity,dl.unit_price,
    dl.tax_pct,'MANUAL_PRICE',dl.unit_price,dl.base_cost_snapshot,dl.list_flete_pct_snapshot,
    dl.list_utilidad_pct_snapshot,dl.list_impuesto_pct_snapshot,null,actor,now(),dl.discount_pct,dl.line_total,actor
  from public.document_lines dl
  left join jsonb_to_recordset(p_links) as m(line_id uuid,item_id uuid) on m.line_id=dl.id
  join public.items i on i.id=coalesce(dl.item_id,m.item_id) and i.company_id=p_company_id
  where dl.document_id=source.id order by dl.line_order;

  insert into public.document_events(document_id,event_type,payload,created_by) values
    (target_id,'CREATED',jsonb_build_object('source','budget_conversion_with_links','source_document_id',source.id),actor),
    (source.id,'REMITO_CREATED_FROM_BUDGET',jsonb_build_object('target_document_id',target_id),actor);
  return target_id;
end;
$$;
revoke all on function public.approve_budget_create_remito_with_links(uuid,uuid,uuid,jsonb) from public,anon;
grant execute on function public.approve_budget_create_remito_with_links(uuid,uuid,uuid,jsonb) to authenticated;
commit;
