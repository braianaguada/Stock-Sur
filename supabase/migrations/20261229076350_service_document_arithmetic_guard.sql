begin;
-- Protect new or edited service drafts; never rewrite issued or historical rows.
create or replace function public.save_service_document(
  p_document_id uuid,
  p_company_id uuid,
  p_customer_id uuid,
  p_status public.service_document_status,
  p_reference text,
  p_issue_date date,
  p_valid_until date,
  p_delivery_time text,
  p_payment_terms text,
  p_delivery_location text,
  p_intro_text text,
  p_closing_text text,
  p_currency text,
  p_lines jsonb,
  p_exchange_rate_source text default null,
  p_exchange_rate numeric default null,
  p_exchange_rate_date date default null,
  p_exchange_rate_fetched_at timestamptz default null,
  p_exchange_rate_snapshot_label text default null,
  p_show_exchange_rate_note boolean default true,
  p_pricing_mode text default 'DETAILED',
  p_global_total numeric default null,
  p_hide_line_prices boolean default false
)
returns public.service_documents
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_doc public.service_documents%rowtype;
  v_total numeric(14,2) := 0;
  v_pricing_mode text := coalesce(p_pricing_mode, 'DETAILED');
  v_currency text := coalesce(p_currency, 'ARS');
  v_line jsonb; v_quantity numeric; v_price numeric; v_amount numeric;
  v_prior_id uuid; v_used_legacy_ids uuid[]:=array[]::uuid[];
begin
  if v_actor is null then
    raise exception 'Debes iniciar sesion para guardar documentos de servicio';
  end if;

  if v_currency not in ('ARS', 'USD') then
    raise exception 'Moneda invalida';
  end if;

  if v_pricing_mode not in ('DETAILED', 'GLOBAL_TOTAL') then
    raise exception 'Modo de precio invalido';
  end if;

  if v_pricing_mode = 'GLOBAL_TOTAL' and coalesce(p_global_total, -1) < 0 then
    raise exception 'El precio final global debe ser mayor o igual a cero';
  end if;


  -- Scope and lock an existing draft before comparing any historical line.
  if not public.is_company_member(v_actor,p_company_id) or not public.has_company_permission(v_actor,p_company_id,case when p_document_id is null then 'documents.create' else 'documents.edit' end) then
    raise exception 'Sin permiso para guardar documentos de esta empresa' using errcode='42501';
  end if;
  if p_document_id is not null then
    perform 1 from public.service_documents where id=p_document_id and company_id=p_company_id and status='DRAFT' for update;
    if not found then raise exception 'Documento de servicio no editable' using errcode='42501';end if;
  end if;
  if p_status is null then raise exception 'Estado inválido' using errcode='22023'; end if;
  if p_customer_id is not null and not exists(select 1 from public.customers where id=p_customer_id and company_id=p_company_id) then
    raise exception 'Cliente no disponible en esta empresa' using errcode='23514';
  end if;
  if v_currency='USD' and (p_exchange_rate is null or p_exchange_rate::text in ('NaN','Infinity','-Infinity') or round(p_exchange_rate,4)<=0) then
    raise exception 'Cotización USD inválida' using errcode='22023';
  end if;
  if v_pricing_mode='GLOBAL_TOTAL' and p_global_total::text in ('NaN','Infinity','-Infinity') then
    raise exception 'Importe global inválido' using errcode='22023';
  end if;
  if jsonb_typeof(coalesce(p_lines,'[]'::jsonb)) is distinct from 'array' then raise exception 'Líneas inválidas' using errcode='22023';end if;
  for v_line in select value from jsonb_array_elements(coalesce(p_lines,'[]'::jsonb)) where btrim(coalesce(value->>'description',''))<>'' loop
    v_quantity:=nullif(v_line->>'quantity','')::numeric;
    v_price:=nullif(v_line->>'unit_price','')::numeric;
    v_amount:=coalesce(nullif(v_line->>'line_total','')::numeric,0);
    if upper(coalesce(v_line->>'line_type','ITEM')) in ('TITLE','SUBTITLE') then
      if v_amount<>0 or v_amount::text in ('NaN','Infinity','-Infinity') then raise exception 'Las secciones no llevan importes' using errcode='22023';end if;
      continue;
    end if;
    if v_quantity is not null and (v_quantity<0 or v_quantity::text in ('NaN','Infinity','-Infinity')) then raise exception 'Cantidad inválida' using errcode='22023';end if;
    if v_pricing_mode='DETAILED' then
      if v_price is not null and (v_price<0 or v_price::text in ('NaN','Infinity','-Infinity')) then raise exception 'Precio unitario inválido' using errcode='22023';end if;
      if v_amount<0 or v_amount::text in ('NaN','Infinity','-Infinity') then raise exception 'Importe inválido' using errcode='22023';end if;
      -- Explicitly entered quantity and price (zero included) determine the exact
      -- amount at persisted scale. Legacy explicit totals with a missing field remain readable/editable.
      if v_quantity is not null and v_price is not null and round(v_amount,2) is distinct from round(round(v_quantity,3)*round(v_price,2),2) then
        raise exception 'El importe de una línea no coincide con cantidad y precio. Revisá el total.' using errcode='22023';
      elsif (v_quantity is null or v_price is null) and v_amount>0 then
        -- Only a one-to-one match to a persisted legacy line may retain an
        -- explicit total without both inputs. New lines must supply inputs.
        select old.id into v_prior_id from public.service_document_lines old
        where old.document_id=p_document_id and coalesce(old.line_type,'ITEM')='ITEM'
          and old.description=btrim(v_line->>'description')
          and old.quantity is not distinct from round(v_quantity,3)
          and old.unit is not distinct from nullif(v_line->>'unit','')
          and old.unit_price is not distinct from round(v_price,2)
          and old.line_total=round(v_amount,2)
          and not old.id=any(v_used_legacy_ids)
        order by old.sort_order,old.id limit 1;
        if not found then raise exception 'Ingresá cantidad y precio para un importe nuevo' using errcode='22023';end if;
        v_used_legacy_ids:=array_append(v_used_legacy_ids,v_prior_id);
      end if;
    end if;
  end loop;

  if p_document_id is null then
    if not public.is_company_member(v_actor, p_company_id)
       or not public.has_company_permission(v_actor, p_company_id, 'documents.create') then
      raise exception 'No tienes permisos para crear documentos de servicio';
    end if;

    insert into public.service_documents (
      company_id,
      customer_id,
      type,
      status,
      reference,
      issue_date,
      valid_until,
      delivery_time,
      payment_terms,
      delivery_location,
      intro_text,
      closing_text,
      subtotal,
      total,
      currency,
      exchange_rate_source,
      exchange_rate,
      exchange_rate_date,
      exchange_rate_fetched_at,
      exchange_rate_snapshot_label,
      show_exchange_rate_note,
      pricing_mode,
      global_total,
      hide_line_prices,
      created_by
    ) values (
      p_company_id,
      p_customer_id,
      'QUOTE',
      'DRAFT',
      p_reference,
      p_issue_date,
      p_valid_until,
      p_delivery_time,
      p_payment_terms,
      p_delivery_location,
      p_intro_text,
      p_closing_text,
      0,
      0,
      v_currency,
      case when v_currency = 'USD' then coalesce(p_exchange_rate_source, 'BNA') else null end,
      case when v_currency = 'USD' then p_exchange_rate else null end,
      case when v_currency = 'USD' then p_exchange_rate_date else null end,
      case when v_currency = 'USD' then p_exchange_rate_fetched_at else null end,
      case when v_currency = 'USD' then p_exchange_rate_snapshot_label else null end,
      coalesce(p_show_exchange_rate_note, true),
      v_pricing_mode,
      case when v_pricing_mode = 'GLOBAL_TOTAL' then p_global_total else null end,
      coalesce(p_hide_line_prices, v_pricing_mode = 'GLOBAL_TOTAL'),
      v_actor
    )
    returning * into v_doc;
  else
    if not exists (
      select 1
      from public.service_documents d
      where d.id = p_document_id
        and d.company_id = p_company_id
        and public.is_company_member(v_actor, d.company_id)
        and public.has_company_permission(v_actor, d.company_id, 'documents.edit')
    ) then
      raise exception 'No tienes permisos para editar documentos de servicio';
    end if;

    update public.service_documents
    set
      customer_id = p_customer_id,
      status = 'DRAFT',
      reference = p_reference,
      issue_date = p_issue_date,
      valid_until = p_valid_until,
      delivery_time = p_delivery_time,
      payment_terms = p_payment_terms,
      delivery_location = p_delivery_location,
      intro_text = p_intro_text,
      closing_text = p_closing_text,
      currency = v_currency,
      exchange_rate_source = case when v_currency = 'USD' then coalesce(p_exchange_rate_source, exchange_rate_source, 'BNA') else null end,
      exchange_rate = case when v_currency = 'USD' then p_exchange_rate else null end,
      exchange_rate_date = case when v_currency = 'USD' then p_exchange_rate_date else null end,
      exchange_rate_fetched_at = case when v_currency = 'USD' then p_exchange_rate_fetched_at else null end,
      exchange_rate_snapshot_label = case when v_currency = 'USD' then p_exchange_rate_snapshot_label else null end,
      show_exchange_rate_note = coalesce(p_show_exchange_rate_note, true),
      pricing_mode = v_pricing_mode,
      global_total = case when v_pricing_mode = 'GLOBAL_TOTAL' then p_global_total else null end,
      hide_line_prices = coalesce(p_hide_line_prices, v_pricing_mode = 'GLOBAL_TOTAL'),
      updated_at = now()
    where id = p_document_id
      and status = 'DRAFT'
    returning * into v_doc;

    if not found then
      raise exception 'Documento de servicio no encontrado o no editable';
    end if;

    delete from public.service_document_lines where document_id = v_doc.id;
  end if;

  insert into public.service_document_lines (
    document_id,
    description,
    quantity,
    unit,
    unit_price,
    line_total,
    sort_order
  )
  select
    v_doc.id,
    trim(coalesce(line_item.value->>'description', '')),
    nullif(line_item.value->>'quantity', '')::numeric,
    nullif(line_item.value->>'unit', ''),
    case when v_pricing_mode = 'GLOBAL_TOTAL' then null else nullif(line_item.value->>'unit_price', '')::numeric end,
    case when v_pricing_mode = 'GLOBAL_TOTAL' then 0 else coalesce(nullif(line_item.value->>'line_total', '')::numeric, 0) end,
    line_item.ord::integer
  from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) with ordinality as line_item(value, ord)
  where trim(coalesce(line_item.value->>'description', '')) <> ''
  order by line_item.ord;

  if v_pricing_mode = 'GLOBAL_TOTAL' then
    v_total := coalesce(p_global_total, 0);
  else
    select coalesce(sum(line_total), 0)
    into v_total
    from public.service_document_lines
    where document_id = v_doc.id;
  end if;

  update public.service_documents
  set subtotal = v_total,
      total = v_total
  where id = v_doc.id
  returning * into v_doc;

  -- A direct legacy caller may request sending/approval, but may never bypass
  -- the existing permission-checked state transition by saving a draft.
  if p_status <> 'DRAFT' then
    v_doc := public.transition_service_document_status(v_doc.id,p_status);
  end if;
  return v_doc;
end;
$$;

grant execute on function public.save_service_document(
  uuid,
  uuid,
  uuid,
  public.service_document_status,
  text,
  date,
  date,
  text,
  text,
  text,
  text,
  text,
  text,
  jsonb,
  text,
  numeric,
  date,
  timestamptz,
  text,
  boolean,
  text,
  numeric,
  boolean
) to authenticated;

create or replace function public.save_service_document_with_sections(
  p_document_id uuid, p_company_id uuid, p_customer_id uuid,
  p_status public.service_document_status, p_reference text, p_issue_date date,
  p_valid_until date, p_delivery_time text, p_payment_terms text,
  p_delivery_location text, p_intro_text text, p_closing_text text,
  p_currency text, p_lines jsonb,
  p_exchange_rate_source text default null, p_exchange_rate numeric default null,
  p_exchange_rate_date date default null, p_exchange_rate_fetched_at timestamptz default null,
  p_exchange_rate_snapshot_label text default null, p_show_exchange_rate_note boolean default true,
  p_pricing_mode text default 'DETAILED', p_global_total numeric default null,
  p_hide_line_prices boolean default false, p_include_tax boolean default false,
  p_tax_rate numeric default 21
)
returns public.service_documents
language plpgsql security definer set search_path = public
as $$
declare v_doc public.service_documents%rowtype; v_rate numeric;
begin
  if p_include_tax and (p_tax_rate is null or p_tax_rate<0 or p_tax_rate>100 or p_tax_rate::text in ('NaN','Infinity','-Infinity')) then
    raise exception 'Alícuota de IVA inválida' using errcode='22023';
  end if;
  v_rate := case when p_include_tax then greatest(0, least(coalesce(p_tax_rate, 21), 100)) else 0 end;
  v_doc := public.save_service_document(
    p_document_id, p_company_id, p_customer_id, case when p_status = 'SENT' then 'DRAFT'::public.service_document_status else p_status end, p_reference,
    p_issue_date, p_valid_until, p_delivery_time, p_payment_terms,
    p_delivery_location, p_intro_text, p_closing_text, p_currency, p_lines,
    p_exchange_rate_source, p_exchange_rate, p_exchange_rate_date,
    p_exchange_rate_fetched_at, p_exchange_rate_snapshot_label,
    p_show_exchange_rate_note, p_pricing_mode, p_global_total, p_hide_line_prices
  );

  update public.service_documents
  set include_tax = p_include_tax,
      tax_rate = coalesce(p_tax_rate, 21),
      tax_total = case when p_include_tax then round(subtotal * v_rate / 100, 2) else 0 end,
      total = subtotal + case when p_include_tax then round(subtotal * v_rate / 100, 2) else 0 end
  where id = v_doc.id
  returning * into v_doc;

  update public.service_document_lines line
  set line_type = source.line_type,
      is_bold = source.is_bold,
      is_underlined = source.is_underlined
  from (
    select ord::integer as sort_order,
      case upper(coalesce(value->>'line_type', 'ITEM'))
        when 'TITLE' then 'TITLE' when 'SUBTITLE' then 'SUBTITLE' else 'ITEM'
      end as line_type,
      coalesce((value->>'is_bold')::boolean, false) as is_bold,
      coalesce((value->>'is_underlined')::boolean, false) as is_underlined
    from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) with ordinality input(value, ord)
    where trim(coalesce(value->>'description', '')) <> ''
  ) source
  where line.document_id = v_doc.id and line.sort_order = source.sort_order;
  if p_status = 'SENT' then
    v_doc := public.transition_service_document_status(v_doc.id, 'SENT');
  end if;
  return v_doc;
end;
$$;

revoke all on function public.save_service_document_with_sections(uuid, uuid, uuid, public.service_document_status, text, date, date, text, text, text, text, text, text, jsonb, text, numeric, date, timestamptz, text, boolean, text, numeric, boolean, boolean, numeric) from public;
grant execute on function public.save_service_document_with_sections(uuid, uuid, uuid, public.service_document_status, text, date, date, text, text, text, text, text, text, jsonb, text, numeric, date, timestamptz, text, boolean, text, numeric, boolean, boolean, numeric) to authenticated;

notify pgrst,'reload schema';
commit;
