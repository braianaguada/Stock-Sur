-- Reconcile new or changed commercial rows; preserve exact legacy draft amounts.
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
  previous_cost public.document_lines%rowtype;
  used_previous_cost_ids uuid[] := array[]::uuid[];
  authoritative_cost numeric;
  preserved_override_by uuid;
  preserved_override_at timestamptz;
  index_number integer := 0;
  manual_count integer;
  quoted_total numeric;
  legacy_exact boolean := false;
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
  -- Only exact legacy draft amounts may remain unreconciled; no new financial mismatch.
  if p_document_id is not null then
    select * into existing from public.documents
      where id=p_document_id and company_id=p_company_id and status='BORRADOR' for update;
    if not found or existing.doc_type is distinct from header.doc_type then
      raise exception 'El documento ya no es un borrador editable' using errcode='42501';
    end if;
    select coalesce(array_agg(dl order by dl.line_order),array[]::public.document_lines[]) into previous_lines
      from public.document_lines dl where dl.document_id=p_document_id;
    legacy_exact := manual_count=0 and existing.price_list_id is not distinct from header.price_list_id
      and (existing.subtotal,existing.tax_total,existing.total) is not distinct from (header.subtotal,header.tax_total,header.total)
      and cardinality(previous_lines)=jsonb_array_length(p_lines)
      and not exists (
        select 1 from jsonb_array_elements(p_lines) with ordinality e(value,idx)
        cross join lateral jsonb_populate_record(null::public.document_lines,e.value) n
        where (n.item_id,n.sku_snapshot,n.description,n.unit,n.quantity,n.unit_price,n.tax_pct,coalesce(n.discount_pct,0),n.line_total)
          is distinct from ((previous_lines[e.idx::int]).item_id,(previous_lines[e.idx::int]).sku_snapshot,
           (previous_lines[e.idx::int]).description,(previous_lines[e.idx::int]).unit,(previous_lines[e.idx::int]).quantity,
           (previous_lines[e.idx::int]).unit_price,(previous_lines[e.idx::int]).tax_pct,
           coalesce((previous_lines[e.idx::int]).discount_pct,0),(previous_lines[e.idx::int]).line_total)
      );
  end if;
  if not legacy_exact then
    select sum(row.line_total) into quoted_total
      from jsonb_populate_recordset(null::public.document_lines,p_lines) as row;
    if quoted_total is null or quoted_total is distinct from header.total
      or header.subtotal is distinct from round(header.total/1.21,2)
      or header.tax_total is distinct from header.total-header.subtotal then
      raise exception 'El total, neto e IVA del documento deben coincidir con sus lineas' using errcode='22023';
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
    if not legacy_exact and (line.tax_pct <> 21 or coalesce(line.discount_pct,0)<>0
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
      select 1 from public.items i where i.id=line.item_id and i.company_id=p_company_id and i.is_active
        and public.normalize_sale_unit(i.unit)=public.normalize_sale_unit(line.unit)
        and (public.normalize_sale_unit(i.unit)<>'un' or line.quantity=trunc(line.quantity))
        and exists(select 1 from public.price_list_items pli where pli.company_id=p_company_id
          and pli.price_list_id=header.price_list_id and pli.item_id=i.id and pli.is_active)
    ) then raise exception 'Producto de linea % no disponible en la lista o con unidad diferente',index_number using errcode = '23514'; end if;
    -- Reject fabricated client provenance. Preserve an existing snapshot for the
    -- same unchanged catalog line (including a quantity-only edit); new/changed
    -- lines use the authoritative company base cost. Unknown is always NULL.
    line.base_cost_snapshot_known := null;
    if line.item_id is null then
      line.base_cost_snapshot := null;
    else
      select prev.* into previous_cost from unnest(previous_lines) prev
      where existing.price_list_id is not distinct from header.price_list_id
        and prev.item_id=line.item_id
        and prev.sku_snapshot is not distinct from line.sku_snapshot
        and prev.description is not distinct from line.description
        and public.normalize_sale_unit(prev.unit)=public.normalize_sale_unit(line.unit)
        and prev.unit_price is not distinct from line.unit_price
        and prev.pricing_mode is not distinct from line.pricing_mode
        and prev.manual_margin_pct is not distinct from line.manual_margin_pct
        and not prev.id=any(used_previous_cost_ids)
      order by (prev.line_order=index_number) desc,prev.line_order limit 1;
      if found then
        used_previous_cost_ids:=array_append(used_previous_cost_ids,previous_cost.id);
        line.base_cost_snapshot:=previous_cost.base_cost_snapshot;
        line.base_cost_snapshot_known:=previous_cost.base_cost_snapshot_known;
      else
        select b.base_cost into authoritative_cost from public.item_pricing_base b
        where b.company_id=p_company_id and b.item_id=line.item_id and b.cost_known;
        line.base_cost_snapshot:=authoritative_cost;
        line.base_cost_snapshot_known:=found;
      end if;
      if line.pricing_mode='MANUAL_MARGIN' and not (
        line.base_cost_snapshot_known is true or coalesce(line.base_cost_snapshot,0)>0
      ) then raise exception 'El margen manual requiere un costo base confirmado' using errcode='22023';end if;
    end if;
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
      tax_pct, pricing_mode, suggested_unit_price, base_cost_snapshot, base_cost_snapshot_known, list_flete_pct_snapshot,
      list_utilidad_pct_snapshot, list_impuesto_pct_snapshot, manual_margin_pct,
      price_overridden_by, price_overridden_at, discount_pct, line_total, created_by
    ) values (
      document_id, index_number, line.item_id, line.sku_snapshot, line.description, line.unit, line.quantity, line.unit_price,
      line.tax_pct, line.pricing_mode, line.suggested_unit_price, line.base_cost_snapshot, line.base_cost_snapshot_known, line.list_flete_pct_snapshot,
      line.list_utilidad_pct_snapshot, line.list_impuesto_pct_snapshot, line.manual_margin_pct,
      preserved_override_by, preserved_override_at, coalesce(line.discount_pct,0), line.line_total, actor
    );
  end loop;
  insert into public.document_events(document_id,event_type,payload,created_by)
  values(document_id,case when p_document_id is null then 'CREATED' else 'UPDATED' end,'{"source":"ui"}',actor);
  return document_id;
end;
$$;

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
         select 1 from public.items i where i.id=dl.item_id and i.company_id=v_source.company_id and i.is_active
           and public.normalize_sale_unit(i.unit)=public.normalize_sale_unit(dl.unit)
           and (public.normalize_sale_unit(i.unit)<>'un' or dl.quantity=trunc(dl.quantity))
           and exists(select 1 from public.price_list_items pli where pli.company_id=v_source.company_id
             and pli.price_list_id=v_source.price_list_id and pli.item_id=i.id and pli.is_active)
       ))
     ) then
    raise exception 'Cada producto debe estar activo en la lista y tener la misma unidad que el presupuesto' using errcode='23514';
  end if;
  -- Conversion never repairs or reprices an already-approved snapshot.
  if v_source.total is distinct from (select sum(dl.line_total) from public.document_lines dl where dl.document_id=v_source.id)
    or v_source.subtotal is distinct from round(v_source.total/1.21,2)
    or v_source.tax_total is distinct from v_source.total-v_source.subtotal
    or exists(select 1 from public.document_lines dl where dl.document_id=v_source.id and
      (dl.tax_pct<>21 or coalesce(dl.discount_pct,0)<>0 or dl.line_total is distinct from round(dl.quantity*dl.unit_price,2)))
  then raise exception 'El presupuesto tiene importes historicos inconsistentes; revisa un nuevo presupuesto antes de convertir' using errcode='22023'; end if;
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
    unit_price, tax_pct, pricing_mode, suggested_unit_price, base_cost_snapshot, base_cost_snapshot_known,
    list_flete_pct_snapshot, list_utilidad_pct_snapshot, list_impuesto_pct_snapshot,
    manual_margin_pct, price_overridden_by, price_overridden_at, discount_pct, line_total, created_by
  ) select v_target, line_order, item_id, sku_snapshot, description, unit, quantity,
    unit_price, 21, pricing_mode, suggested_unit_price, base_cost_snapshot, base_cost_snapshot_known,
    list_flete_pct_snapshot, list_utilidad_pct_snapshot, list_impuesto_pct_snapshot,
    manual_margin_pct, price_overridden_by, price_overridden_at, discount_pct, line_total, auth.uid()
  from public.document_lines where document_id = v_source.id;

  insert into public.document_events(document_id, event_type, payload, created_by) values
    (v_target, 'CREATED', jsonb_build_object('source', 'budget_conversion', 'source_document_id', v_source.id), auth.uid()),
    (v_source.id, 'REMITO_CREATED_FROM_BUDGET', jsonb_build_object('target_document_id', v_target), auth.uid());
  return v_target;
end;
$$;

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

  -- Conversion never repairs or reprices an already-approved snapshot.
  if source.total is distinct from (select sum(dl.line_total) from public.document_lines dl where dl.document_id=source.id)
    or source.subtotal is distinct from round(source.total/1.21,2)
    or source.tax_total is distinct from source.total-source.subtotal
    or exists(select 1 from public.document_lines dl where dl.document_id=source.id and
      (dl.tax_pct<>21 or coalesce(dl.discount_pct,0)<>0 or dl.line_total is distinct from round(dl.quantity*dl.unit_price,2)))
  then raise exception 'El presupuesto tiene importes historicos inconsistentes; revisa un nuevo presupuesto antes de convertir' using errcode='22023'; end if;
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
    tax_pct,pricing_mode,suggested_unit_price,base_cost_snapshot,base_cost_snapshot_known,list_flete_pct_snapshot,
    list_utilidad_pct_snapshot,list_impuesto_pct_snapshot,manual_margin_pct,
    price_overridden_by,price_overridden_at,discount_pct,line_total,created_by
  ) select target_id,dl.line_order,i.id,
    case when dl.item_id is not null then dl.sku_snapshot else i.sku end,
    dl.description,dl.unit,dl.quantity,dl.unit_price,
    dl.tax_pct,'MANUAL_PRICE',dl.unit_price,dl.base_cost_snapshot,dl.base_cost_snapshot_known,dl.list_flete_pct_snapshot,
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

