begin;
-- Allow free-text quote lines, with or without a price list. The saved row is
-- still a draft and all commercial mutations remain inside the existing transaction.
-- Only PRESUPUESTO can contain unlinked lines; stock documents are catalog-only.
create or replace function public.save_document_draft_atomic(
  p_company_id uuid,
  p_document_id uuid,
  p_header jsonb,
  p_lines jsonb
) returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  actor uuid := auth.uid();
  header public.documents%rowtype;
  document_id uuid;
  existing public.documents%rowtype;
  line public.document_lines%rowtype;
  previous_lines public.document_lines[] := array[]::public.document_lines[];
  previous_override public.document_lines%rowtype;
  preserved_override_by uuid;
  preserved_override_at timestamptz;
  index_number integer := 0;
  manual_count integer;
  quoted_total numeric;
begin
  if actor is null
    or not coalesce(public.is_company_member(actor, p_company_id),false)
    or not exists(select 1 from public.companies where id = p_company_id and status = 'ACTIVE')
  then
    raise exception 'Sin acceso a la empresa del documento' using errcode = '42501';
  end if;
  if jsonb_typeof(p_header) is distinct from 'object' or jsonb_typeof(p_lines) is distinct from 'array'
    or jsonb_array_length(p_lines) = 0 then
    raise exception 'El borrador requiere datos y al menos una linea' using errcode = '22023';
  end if;
  header := jsonb_populate_record(null::public.documents, p_header);
  if header.doc_type is null or header.doc_type not in ('PRESUPUESTO','REMITO','REMITO_DEVOLUCION')
    or header.point_of_sale is null or header.point_of_sale < 1
    or header.customer_kind is null
    or header.total is null or header.total::text in ('NaN','Infinity','-Infinity') or header.total <= 0
    or header.subtotal is null or header.subtotal::text in ('NaN','Infinity','-Infinity') or header.subtotal < 0
    or header.tax_total is null or header.tax_total::text in ('NaN','Infinity','-Infinity') or header.tax_total < 0
  then
    raise exception 'Datos del borrador invalidos' using errcode = '22023';
  end if;
  -- Check authority before probing any linked company records through RLS.
  -- A read-only caller must receive 42501, not a validation result that depends
  -- on which customer, technician, service or price-list IDs they can read.
  if p_document_id is null then
    if not coalesce(public.has_company_permission(actor, p_company_id, 'documents.create'),false) then
      raise exception 'No tenes permiso para crear documentos' using errcode = '42501';
    end if;
  elsif not coalesce(public.has_company_permission(actor, p_company_id, 'documents.edit'),false) then
    raise exception 'No tenes permiso para editar documentos' using errcode = '42501';
  end if;

  if header.customer_id is not null and not exists(
    select 1 from public.customers where id = header.customer_id and company_id = p_company_id
  ) then raise exception 'Cliente no disponible para la empresa' using errcode = '23514'; end if;
  if header.technician_id is not null and not exists(
    select 1 from public.technicians where id = header.technician_id and company_id = p_company_id
  ) then raise exception 'Tecnico no disponible para la empresa' using errcode = '23514'; end if;
  if header.service_id is not null and not exists(
    select 1 from public.service_job_services where id = header.service_id and company_id = p_company_id
  ) then raise exception 'Servicio no disponible para la empresa' using errcode = '23514'; end if;
  if header.price_list_id is not null and not exists(
    select 1 from public.price_lists where id = header.price_list_id and company_id = p_company_id
  ) then raise exception 'Lista no disponible para la empresa' using errcode = '23514'; end if;

  if header.doc_type <> 'PRESUPUESTO' and header.price_list_id is null then
    raise exception 'Los remitos y devoluciones requieren una lista de precios' using errcode = '23514';
  end if;
  select count(*) into manual_count from jsonb_array_elements(p_lines) as entry
    where nullif(entry->>'item_id','') is null;
  if manual_count > 500 then
    raise exception 'El presupuesto admite hasta 500 lineas manuales' using errcode = '22023';
  end if;
  -- The legacy all-catalog path is unchanged. Free-text quotes use the original
  -- final-price convention (21% included) and reconcile with stored line cents.
  if manual_count > 0 then
    select sum(row.line_total) into quoted_total
      from jsonb_populate_recordset(null::public.document_lines,p_lines) as row;
    if quoted_total is null or quoted_total is distinct from header.total
      or header.subtotal is distinct from round(header.total/1.21,2)
      or header.tax_total is distinct from header.total-header.subtotal then
      raise exception 'El total, neto e IVA del presupuesto deben coincidir con sus lineas' using errcode='22023';
    end if;
  end if;

  if p_document_id is null then
    if header.doc_type = 'REMITO_DEVOLUCION' then
      raise exception 'La devolucion debe crearse desde su remito original' using errcode = '22023';
    end if;
    if not coalesce(public.has_company_permission(actor, p_company_id, 'documents.create'),false) then
      raise exception 'No tenes permiso para crear documentos' using errcode = '42501';
    end if;
    insert into public.documents (
      company_id, doc_type, status, point_of_sale, customer_id, technician_id, service_id,
      customer_name, customer_tax_condition, customer_tax_id, customer_kind, internal_remito_type,
      payment_terms, delivery_address, salesperson, valid_until, price_list_id, notes,
      subtotal, tax_total, total, created_by
    ) values (
      p_company_id, header.doc_type, 'BORRADOR', header.point_of_sale, header.customer_id, header.technician_id, header.service_id,
      header.customer_name, header.customer_tax_condition, header.customer_tax_id, header.customer_kind, header.internal_remito_type,
      header.payment_terms, header.delivery_address, header.salesperson, header.valid_until, header.price_list_id, header.notes,
      header.subtotal, header.tax_total, header.total, actor
    ) returning id into document_id;
  else
    if not coalesce(public.has_company_permission(actor, p_company_id, 'documents.edit'),false) then
      raise exception 'No tenes permiso para editar documentos' using errcode = '42501';
    end if;
    select * into existing from public.documents
      where id = p_document_id and company_id = p_company_id and status = 'BORRADOR'
      for update;
    if not found or existing.doc_type is distinct from header.doc_type then
      raise exception 'El documento ya no es un borrador editable' using errcode = '42501';
    end if;
    update public.documents set
      point_of_sale = header.point_of_sale, customer_id = header.customer_id,
      technician_id = header.technician_id, service_id = header.service_id,
      customer_name = header.customer_name, customer_tax_condition = header.customer_tax_condition,
      customer_tax_id = header.customer_tax_id, customer_kind = header.customer_kind,
      internal_remito_type = header.internal_remito_type, payment_terms = header.payment_terms,
      delivery_address = header.delivery_address, salesperson = header.salesperson, valid_until = header.valid_until,
      price_list_id = header.price_list_id, notes = header.notes,
      subtotal = header.subtotal, tax_total = header.tax_total, total = header.total, updated_at = now()
    where id = p_document_id and company_id = p_company_id and status = 'BORRADOR'
    returning id into document_id;
    if not found then raise exception 'El documento ya no es editable' using errcode = '42501'; end if;
    -- Snapshot the previous rows only after locking the actual company draft.
    -- A caller may retain existing override attribution but may not invent it.
    select coalesce(array_agg(dl), array[]::public.document_lines[]) into previous_lines
      from public.document_lines dl where dl.document_id = p_document_id;
    delete from public.document_lines dl where dl.document_id = p_document_id;
    -- Fail closed if RLS prevented deletion instead of appending duplicate lines.
    if exists(select 1 from public.document_lines dl where dl.document_id = p_document_id) then
      raise exception 'No se pudieron reemplazar las lineas anteriores' using errcode = '42501';
    end if;
  end if;

  for line in select * from jsonb_populate_recordset(null::public.document_lines, p_lines)
  loop
    index_number := index_number + 1;
    if line.description is null or trim(line.description) = ''
      or line.quantity is null or line.quantity::text in ('NaN','Infinity','-Infinity') or line.quantity <= 0
      or line.unit_price is null or line.unit_price::text in ('NaN','Infinity','-Infinity') or line.unit_price < 0
      or line.line_total is null or line.line_total::text in ('NaN','Infinity','-Infinity') or line.line_total < 0
    then
      raise exception 'Linea % invalida', index_number using errcode = '22023';
    end if;
    if line.pricing_mode is null or line.pricing_mode not in ('LIST_PRICE','MANUAL_PRICE','MANUAL_MARGIN')
      or line.tax_pct is null or line.tax_pct::text in ('NaN','Infinity','-Infinity') or line.tax_pct < 0 or line.tax_pct > 100
      or line.suggested_unit_price is null or line.suggested_unit_price::text in ('NaN','Infinity','-Infinity') or line.suggested_unit_price < 0
    then raise exception 'Precio de linea % invalido', index_number using errcode = '22023'; end if;
    if manual_count > 0 and (line.tax_pct <> 21
        or line.line_total is distinct from round(line.quantity * line.unit_price, 2)) then
      raise exception 'Importe o IVA de linea % inconsistente', index_number using errcode='22023';
    end if;
    if line.item_id is null then
      if header.doc_type <> 'PRESUPUESTO' then
        raise exception 'Los remitos y devoluciones requieren productos vinculados al catalogo' using errcode = '23514';
      end if;
      if line.pricing_mode <> 'MANUAL_PRICE'
        or line.unit is null or line.unit not in ('un', 'kg', 'g', 'lt', 'ml', 'm', 'cm')
        or (line.unit = 'un' and line.quantity <> trunc(line.quantity))
        or char_length(trim(line.description)) > 1000
        or line.line_total is distinct from round(line.quantity * line.unit_price, 2)
        or line.suggested_unit_price is distinct from line.unit_price
        or line.base_cost_snapshot is not null or line.list_flete_pct_snapshot is not null
        or line.list_utilidad_pct_snapshot is not null or line.list_impuesto_pct_snapshot is not null
        or line.manual_margin_pct is not null
      then
        raise exception 'Linea manual % invalida', index_number using errcode = '22023';
      end if;
    elsif header.price_list_id is null then
      raise exception 'Selecciona una lista para vincular productos del catalogo' using errcode = '23514';
    end if;
    if line.item_id is not null and not exists(
      select 1 from public.items where id = line.item_id and company_id = p_company_id
    ) then raise exception 'Producto de otra empresa o inexistente' using errcode = '23514'; end if;
    preserved_override_by := null;
    preserved_override_at := null;
    if line.pricing_mode in ('MANUAL_PRICE','MANUAL_MARGIN') and line.price_overridden_at is not null then
      -- Changing quantity or line order does not erase attribution of an unchanged
      -- price. Match only an actual prior snapshot from this locked document.
      select prev.* into previous_override from unnest(previous_lines) prev
      where prev.item_id is not distinct from line.item_id
        and prev.sku_snapshot is not distinct from line.sku_snapshot
        and prev.pricing_mode = line.pricing_mode
        and prev.unit_price is not distinct from line.unit_price
        and prev.manual_margin_pct is not distinct from line.manual_margin_pct
        and prev.price_overridden_by is not distinct from line.price_overridden_by
        and prev.price_overridden_at is not distinct from line.price_overridden_at
      order by (prev.line_order = index_number) desc, prev.line_order limit 1;
      if found then
        preserved_override_by := previous_override.price_overridden_by;
        preserved_override_at := previous_override.price_overridden_at;
      else
        preserved_override_by := actor;
        preserved_override_at := now();
      end if;
    end if;
    insert into public.document_lines (
      document_id, line_order, item_id, sku_snapshot, description, unit, quantity, unit_price,
      tax_pct, pricing_mode, suggested_unit_price, base_cost_snapshot, list_flete_pct_snapshot,
      list_utilidad_pct_snapshot, list_impuesto_pct_snapshot, manual_margin_pct,
      price_overridden_by, price_overridden_at, line_total, created_by
    ) values (
      document_id, index_number, line.item_id, line.sku_snapshot, line.description, line.unit, line.quantity, line.unit_price,
      line.tax_pct, line.pricing_mode, line.suggested_unit_price, line.base_cost_snapshot, line.list_flete_pct_snapshot,
      line.list_utilidad_pct_snapshot, line.list_impuesto_pct_snapshot, line.manual_margin_pct,
      preserved_override_by, preserved_override_at, line.line_total, actor
    );
  end loop;
  insert into public.document_events(document_id,event_type,payload,created_by)
  values(document_id,case when p_document_id is null then 'CREATED' else 'UPDATED' end,'{"source":"ui"}',actor);
  return document_id;
end;
$$;
revoke all on function public.save_document_draft_atomic(uuid,uuid,jsonb,jsonb) from public,anon;
grant execute on function public.save_document_draft_atomic(uuid,uuid,jsonb,jsonb) to authenticated;


-- Serialize approval without requiring UPDATE access to an already sent budget.
create or replace function public.approve_budget_create_remito(p_document_id uuid)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_source public.documents%rowtype;
  v_target uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('budget-approval:' || p_document_id::text, 0));
  select * into v_source from public.documents where id = p_document_id;
  if not found then raise exception 'Presupuesto no disponible'; end if;
  if not public.has_company_permission(auth.uid(), v_source.company_id, 'documents.approve')
     or not public.has_company_permission(auth.uid(), v_source.company_id, 'documents.create') then
    raise exception 'Necesitas permisos para aprobar presupuestos y crear documentos';
  end if;
  if v_source.doc_type <> 'PRESUPUESTO' or v_source.status not in ('ENVIADO', 'APROBADO') then
    raise exception 'Solo se puede aprobar un presupuesto enviado';
  end if;

  -- The source lock serializes repeated clicks without generating duplicate drafts.
  select id into v_target from public.documents
  where company_id = v_source.company_id and source_document_id = v_source.id
    and doc_type = 'REMITO' and status <> 'ANULADO'
  order by created_at limit 1;
  if found then return v_target; end if;

  if v_source.price_list_id is null
     or not exists (select 1 from public.price_lists where id = v_source.price_list_id and company_id = v_source.company_id)
     or not exists (select 1 from public.document_lines where document_id = v_source.id)
     or exists (
       select 1 from public.document_lines dl
       where dl.document_id = v_source.id and (dl.item_id is null or not exists (
         select 1 from public.items i where i.id = dl.item_id and i.company_id = v_source.company_id
       ))
     ) then
    raise exception 'El presupuesto requiere una lista y todos los productos vinculados al catalogo antes de crear un remito';
  end if;
  if v_source.status = 'ENVIADO' then
    perform public.transition_document_status(v_source.id, 'APROBADO');
  end if;

  insert into public.documents (
    company_id, doc_type, status, point_of_sale, customer_id, technician_id,
    customer_name, customer_tax_condition, customer_tax_id, customer_kind,
    payment_terms, delivery_address, salesperson, price_list_id, notes,
    source_document_id, source_document_type, source_document_number_snapshot,
    subtotal, tax_total, total, created_by
  ) values (
    v_source.company_id, 'REMITO', 'BORRADOR', v_source.point_of_sale,
    case when v_source.customer_kind = 'INTERNO' then null else v_source.customer_id end,
    case when v_source.customer_kind = 'INTERNO' then null else v_source.technician_id end,
    case when v_source.customer_kind = 'INTERNO' then null else v_source.customer_name end,
    case when v_source.customer_kind = 'INTERNO' then null else v_source.customer_tax_condition end,
    case when v_source.customer_kind = 'INTERNO' then null else v_source.customer_tax_id end,
    case when v_source.customer_kind = 'INTERNO' then 'GENERAL'::public.document_customer_kind else v_source.customer_kind end,
    case when v_source.customer_kind = 'INTERNO' then null else v_source.payment_terms end,
    v_source.delivery_address, v_source.salesperson, v_source.price_list_id, v_source.notes,
    v_source.id, v_source.doc_type,
    lpad(v_source.point_of_sale::text, 4, '0') || '-' || lpad(v_source.document_number::text, 8, '0'),
    round(v_source.total / 1.21, 2), v_source.total - round(v_source.total / 1.21, 2), v_source.total, auth.uid()
  ) returning id into v_target;

  insert into public.document_lines (
    document_id, line_order, item_id, sku_snapshot, description, unit, quantity,
    unit_price, tax_pct, pricing_mode, suggested_unit_price, base_cost_snapshot,
    list_flete_pct_snapshot, list_utilidad_pct_snapshot, list_impuesto_pct_snapshot,
    manual_margin_pct, price_overridden_by, price_overridden_at, discount_pct, line_total, created_by
  ) select v_target, line_order, item_id, sku_snapshot, description, unit, quantity,
    unit_price, 21, pricing_mode, suggested_unit_price, base_cost_snapshot,
    list_flete_pct_snapshot, list_utilidad_pct_snapshot, list_impuesto_pct_snapshot,
    manual_margin_pct, price_overridden_by, price_overridden_at, discount_pct, line_total, auth.uid()
  from public.document_lines where document_id = v_source.id;

  insert into public.document_events(document_id, event_type, payload, created_by) values
    (v_target, 'CREATED', jsonb_build_object('source', 'budget_conversion', 'source_document_id', v_source.id), auth.uid()),
    (v_source.id, 'REMITO_CREATED_FROM_BUDGET', jsonb_build_object('target_document_id', v_target), auth.uid());
  return v_target;
end;
$$;
revoke all on function public.approve_budget_create_remito(uuid) from public, anon;
grant execute on function public.approve_budget_create_remito(uuid) to authenticated;
commit;
