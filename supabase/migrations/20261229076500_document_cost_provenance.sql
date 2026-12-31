begin;
-- Provenance is additive: legacy zero defaults are not inferred to be real costs.
-- No document or historical financial record is rewritten.
alter table public.item_pricing_base add column cost_known boolean not null default false;
update public.item_pricing_base b set cost_known=true
where (b.base_cost>0 and b.base_cost<'Infinity'::numeric) or (b.base_cost=0 and exists(
 select 1 from lateral (select h.new_base_cost,h.changed_by from public.item_pricing_base_history h
 where h.company_id=b.company_id and h.item_id=b.item_id order by h.changed_at desc,h.id desc limit 1) h
 where h.new_base_cost=0 and h.changed_by is not null));
alter table public.document_lines add column base_cost_snapshot_known boolean;
alter table public.document_lines add constraint document_lines_known_cost_valid
 check(base_cost_snapshot_known is distinct from true or (base_cost_snapshot is not null and base_cost_snapshot>=0 and base_cost_snapshot<'Infinity'::numeric));
-- Any explicit positive base cost is inherently known; default zero remains unknown.
create function public._mark_base_cost_known() returns trigger language plpgsql set search_path=pg_catalog,public as $$
begin
 if new.base_cost>0 and new.base_cost<'Infinity'::numeric then new.cost_known:=true;
 elsif tg_op='UPDATE' and old.base_cost>0 and new.base_cost=0 then new.cost_known:=true;end if;
 return new;
end $$;
revoke all on function public._mark_base_cost_known() from public,anon,authenticated;
create trigger mark_item_base_cost_known before insert or update of base_cost on public.item_pricing_base for each row execute function public._mark_base_cost_known();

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
  update public.item_pricing_base set base_cost=p_base_cost,cost_known=true,updated_at=now(),updated_by=v_actor
   where company_id=p_company_id and item_id=p_item_id returning * into v_current;
 else
  if not v_current.cost_known then
    update public.item_pricing_base set cost_known=true,updated_at=now(),updated_by=v_actor where company_id=p_company_id and item_id=p_item_id returning * into v_current;
  end if;
  perform public.ensure_price_list_items_for_company_item(p_company_id,p_item_id);
 end if;
 return v_current;
end $$;

create or replace function public.apply_confirmed_purchase_base_cost(p_company_id uuid,p_item_id uuid,p_event_id uuid,p_expected_cost numeric)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare newest record; old_cost numeric; result public.item_pricing_base;
begin
 if not public._purchase_intake_access(p_company_id,true) or not coalesce(public.has_company_permission(auth.uid(),p_company_id,'price_lists.edit'),false) then raise exception 'Sin permiso para cambiar costo base' using errcode='42501';end if;
 perform i.id from public.items i where i.company_id=p_company_id and i.id=p_item_id and i.is_active for update;
 if not found then raise exception 'Producto no disponible';end if;
 select l.id,c.event_id,c.net_unit_cost into newest
 from public.stock_cost_lots l left join public._current_purchase_cost_lots(p_company_id) c on c.lot_id=l.id
 where l.company_id=p_company_id and l.item_id=p_item_id and l.received_quantity>0 and l.kind in ('PURCHASE','UNVALUED')
 order by l.acquired_at desc,l.id desc limit 1;
 if not found or newest.event_id is distinct from p_event_id or newest.net_unit_cost is null then raise exception 'La factura no corresponde a la última partida; revisá las compras más recientes';end if;
 select base_cost into old_cost from public.item_pricing_base where company_id=p_company_id and item_id=p_item_id for update;
 if old_cost is distinct from p_expected_cost then raise exception 'El costo base cambió; revisá la comparación' using errcode='40001';end if;
 if not found then
   insert into public.item_pricing_base(company_id,item_id,base_cost,updated_by,cost_known) values(p_company_id,p_item_id,newest.net_unit_cost,auth.uid(),true)
    on conflict(company_id,item_id) do nothing returning * into result;
   if not found then raise exception 'El costo base cambió; volvé a consultar' using errcode='40001';end if;
 else
   result:=public.update_item_base_cost(p_company_id,p_item_id,newest.net_unit_cost);
 end if;
 return jsonb_build_object('item_id',p_item_id,'previous_cost',old_cost,'base_cost',result.base_cost,'event_id',p_event_id);
end $$;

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
      price_overridden_by, price_overridden_at, line_total, created_by
    ) values (
      document_id, index_number, line.item_id, line.sku_snapshot, line.description, line.unit, line.quantity, line.unit_price,
      line.tax_pct, line.pricing_mode, line.suggested_unit_price, line.base_cost_snapshot, line.base_cost_snapshot_known, line.list_flete_pct_snapshot,
      line.list_utilidad_pct_snapshot, line.list_impuesto_pct_snapshot, line.manual_margin_pct,
      preserved_override_by, preserved_override_at, line.line_total, actor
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

create or replace function public.duplicate_document(
  p_document_id uuid
)
returns public.documents
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_source public.documents%rowtype;
  v_duplicate public.documents%rowtype;
  v_source_number text;
begin
  if v_actor is null then
    raise exception 'Debes iniciar sesion para duplicar documentos';
  end if;

  select * into v_source
  from public.documents
  where id = p_document_id
  for share;

  if not found then
    raise exception 'Documento no encontrado';
  end if;

  if not public.has_company_permission(v_actor, v_source.company_id, 'documents.create') then
    raise exception 'No tienes permisos para crear documentos';
  end if;

  if v_source.doc_type not in ('PRESUPUESTO', 'REMITO') then
    raise exception 'Solo se pueden duplicar presupuestos y remitos';
  end if;

  if v_source.document_number is not null then
    v_source_number := format(
      '%s-%s',
      lpad(v_source.point_of_sale::text, 4, '0'),
      lpad(v_source.document_number::text, 8, '0')
    );
  end if;

  insert into public.documents (
    company_id,
    doc_type,
    status,
    point_of_sale,
    document_number,
    issue_date,
    customer_id,
    technician_id,
    origin_document_id,
    customer_name,
    customer_tax_condition,
    customer_tax_id,
    customer_kind,
    internal_remito_type,
    payment_terms,
    delivery_address,
    salesperson,
    valid_until,
    price_list_id,
    source_document_id,
    source_document_type,
    source_document_number_snapshot,
    notes,
    subtotal,
    discount_total,
    tax_total,
    total,
    created_by
  )
  values (
    v_source.company_id,
    v_source.doc_type,
    'BORRADOR',
    v_source.point_of_sale,
    null,
    (now() at time zone 'America/Argentina/Buenos_Aires')::date,
    v_source.customer_id,
    v_source.technician_id,
    null,
    v_source.customer_name,
    v_source.customer_tax_condition,
    v_source.customer_tax_id,
    v_source.customer_kind,
    v_source.internal_remito_type,
    v_source.payment_terms,
    v_source.delivery_address,
    v_source.salesperson,
    case when v_source.doc_type = 'PRESUPUESTO' then v_source.valid_until else null end,
    v_source.price_list_id,
    v_source.id,
    v_source.doc_type,
    v_source_number,
    v_source.notes,
    v_source.subtotal,
    v_source.discount_total,
    v_source.tax_total,
    v_source.total,
    v_actor
  )
  returning * into v_duplicate;

  insert into public.document_lines (
    document_id,
    line_order,
    item_id,
    sku_snapshot,
    description,
    unit,
    quantity,
    unit_price,
    discount_pct,
    tax_pct,
    pricing_mode,
    suggested_unit_price,
    base_cost_snapshot,
    base_cost_snapshot_known,
    list_flete_pct_snapshot,
    list_utilidad_pct_snapshot,
    list_impuesto_pct_snapshot,
    manual_margin_pct,
    price_overridden_by,
    price_overridden_at,
    line_total,
    created_by
  )
  select
    v_duplicate.id,
    line_order,
    item_id,
    sku_snapshot,
    description,
    unit,
    quantity,
    unit_price,
    discount_pct,
    tax_pct,
    pricing_mode,
    suggested_unit_price,
    base_cost_snapshot,
    base_cost_snapshot_known,
    list_flete_pct_snapshot,
    list_utilidad_pct_snapshot,
    list_impuesto_pct_snapshot,
    manual_margin_pct,
    price_overridden_by,
    price_overridden_at,
    line_total,
    v_actor
  from public.document_lines
  where document_id = v_source.id
  order by line_order;

  insert into public.document_events (
    document_id,
    event_type,
    payload,
    created_by
  )
  values (
    v_duplicate.id,
    'DUPLICATED_FROM_DOCUMENT',
    jsonb_build_object(
      'source_document_id', v_source.id,
      'source_doc_type', v_source.doc_type,
      'source_number', v_source_number
    ),
    v_actor
  );

  return v_duplicate;
end;
$$;

create or replace function public.save_remito_return_atomic(p_company_id uuid,p_origin_document_id uuid,p_return_document_id uuid,
 p_quantities jsonb,p_notes text,p_issue boolean,p_request_id uuid,p_expected_updated_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare o public.documents; d public.documents; op jsonb; previous public.remito_workflow_requests;
 payload jsonb; gross numeric; net_total numeric; discount_total_value numeric; saved_id uuid; expected_permission text;
begin
 perform public._remito_scope(p_company_id,'documents.view');
 expected_permission:=case when p_return_document_id is null then 'documents.create' else 'documents.edit' end;
 perform public._remito_scope(p_company_id,expected_permission);
 if coalesce(p_issue,false) then perform public._remito_scope(p_company_id,'documents.issue'); end if;
 if p_request_id is null or p_issue is null or char_length(coalesce(p_notes,''))>5000 then raise exception 'Solicitud inválida'; end if;
 payload:=jsonb_build_object('origin',p_origin_document_id,'return',p_return_document_id,'quantities',p_quantities,'notes',p_notes,'issue',p_issue,'expected',p_expected_updated_at);
 perform pg_advisory_xact_lock(hashtextextended(p_company_id::text||':'||auth.uid()::text||':'||p_request_id::text,0));
 select * into previous from public.remito_workflow_requests w where w.company_id=p_company_id and w.actor_id=auth.uid() and w.request_id=p_request_id;
 if found then
  if previous.operation<>'RETURN_DRAFT' or previous.payload is distinct from payload then raise exception 'El identificador ya pertenece a otra solicitud'; end if;
  return previous.result;
 end if;
 select * into o from public.documents where id=p_origin_document_id and company_id=p_company_id and doc_type='REMITO' for update;
 if not found or o.status<>'EMITIDO' then raise exception 'Remito original ya no está emitido'; end if;
 if p_return_document_id is not null then
  select * into d from public.documents where id=p_return_document_id and company_id=p_company_id and origin_document_id=o.id and doc_type='REMITO_DEVOLUCION' for update;
  if not found or d.status<>'BORRADOR' then raise exception 'Devolución ya no es un borrador'; end if;
  if p_expected_updated_at is null or d.updated_at is distinct from p_expected_updated_at then raise exception 'El borrador cambió; volvé a consultar antes de guardar'; end if;
 end if;
 perform 1 from public.items i where i.company_id=p_company_id and i.id in(select dl.item_id from public.document_lines dl where dl.document_id=o.id) order by i.id for update;
 select coalesce(sum(x.amount),0),coalesce(sum(x.net),0),coalesce(sum(x.discount_amount),0)
 into gross,net_total,discount_total_value from public._remito_return_calculate(o.id,d.id,p_quantities) x;
 if d.id is null then
  insert into public.documents(company_id,doc_type,status,point_of_sale,issue_date,customer_id,technician_id,
    customer_name,customer_tax_id,customer_tax_condition,customer_kind,internal_remito_type,payment_terms,
    delivery_address,salesperson,price_list_id,notes,origin_document_id,source_document_id,source_document_type,source_document_number_snapshot,
    total,subtotal,tax_total,discount_total,created_by)
  values(p_company_id,'REMITO_DEVOLUCION','BORRADOR',o.point_of_sale,(now() at time zone 'America/Argentina/Buenos_Aires')::date,
    case when o.customer_kind='INTERNO' or (o.technician_id is not null and o.customer_id is null) then null else o.customer_id end,o.technician_id,
    case when o.customer_kind='INTERNO' or (o.technician_id is not null and o.customer_id is null) then null else o.customer_name end,case when o.customer_kind='INTERNO' or (o.technician_id is not null and o.customer_id is null) then null else o.customer_tax_id end,
    case when o.customer_kind='INTERNO' or (o.technician_id is not null and o.customer_id is null) then null else o.customer_tax_condition end,
    case when o.customer_kind='INTERNO' or (o.technician_id is not null and o.customer_id is null) then 'INTERNO'::public.document_customer_kind else o.customer_kind end,case when o.customer_kind='INTERNO' then o.internal_remito_type else null end,
    case when o.customer_kind='INTERNO' or (o.technician_id is not null and o.customer_id is null) then null else o.payment_terms end,o.delivery_address,o.salesperson,o.price_list_id,
    nullif(btrim(coalesce(p_notes,'')),''),o.id,o.id,o.doc_type,
    lpad(o.point_of_sale::text,4,'0')||'-'||lpad(o.document_number::text,8,'0'),
    gross,net_total,gross-net_total,discount_total_value,auth.uid()) returning id into saved_id;
 else
  saved_id:=d.id;
  update public.documents set point_of_sale=o.point_of_sale,customer_id=case when o.customer_kind='INTERNO' or (o.technician_id is not null and o.customer_id is null) then null else o.customer_id end,
    customer_name=case when o.customer_kind='INTERNO' or (o.technician_id is not null and o.customer_id is null) then null else o.customer_name end,customer_tax_id=case when o.customer_kind='INTERNO' or (o.technician_id is not null and o.customer_id is null) then null else o.customer_tax_id end,
    customer_tax_condition=case when o.customer_kind='INTERNO' or (o.technician_id is not null and o.customer_id is null) then null else o.customer_tax_condition end,
    customer_kind=case when o.customer_kind='INTERNO' or (o.technician_id is not null and o.customer_id is null) then 'INTERNO'::public.document_customer_kind else o.customer_kind end,
    technician_id=o.technician_id,internal_remito_type=case when o.customer_kind='INTERNO' then o.internal_remito_type else null end,service_id=null,payment_terms=case when o.customer_kind='INTERNO' or (o.technician_id is not null and o.customer_id is null) then null else o.payment_terms end,
    price_list_id=o.price_list_id,delivery_address=o.delivery_address,salesperson=o.salesperson,
    notes=nullif(btrim(coalesce(p_notes,'')),''),total=gross,subtotal=net_total,tax_total=gross-net_total,discount_total=discount_total_value,updated_at=clock_timestamp()
  where id=saved_id;
  delete from public.document_lines where document_id=saved_id;
 end if;
 insert into public.document_lines(document_id,origin_line_id,line_order,item_id,sku_snapshot,description,unit,quantity,unit_price,
    discount_pct,tax_pct,pricing_mode,suggested_unit_price,base_cost_snapshot,base_cost_snapshot_known,list_flete_pct_snapshot,list_utilidad_pct_snapshot,
    list_impuesto_pct_snapshot,manual_margin_pct,price_overridden_by,price_overridden_at,line_total,created_by)
 select saved_id,s.id,s.line_order,s.item_id,s.sku_snapshot,s.description,s.unit,x.quantity,s.unit_price,
    s.discount_pct,s.tax_pct,s.pricing_mode,s.suggested_unit_price,s.base_cost_snapshot,s.base_cost_snapshot_known,s.list_flete_pct_snapshot,s.list_utilidad_pct_snapshot,
    s.list_impuesto_pct_snapshot,s.manual_margin_pct,s.price_overridden_by,s.price_overridden_at,x.amount,auth.uid()
 from public._remito_return_calculate(o.id,saved_id,p_quantities) x join public.document_lines s on s.id=x.source_line_id
 order by s.line_order,s.id;
 insert into public.document_events(document_id,event_type,payload,created_by)
 values(saved_id,case when d.id is null then 'CREATED' else 'UPDATED' end,jsonb_build_object('source','remito_return_atomic','origin_document_id',o.id),auth.uid());
 if p_issue then perform public.issue_document(saved_id); end if;
 select jsonb_build_object('documentId',id,'status',status,'total',total) into op from public.documents where id=saved_id;
 insert into public.remito_workflow_requests values(p_company_id,auth.uid(),p_request_id,'RETURN_DRAFT',payload,op,now());
 return op;
end $$;

create or replace function public._dashboard_analysis_lines(p_company_id uuid,p_from date,p_to date,p_item_id uuid default null)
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
    case when (dl.base_cost_snapshot>0 and dl.base_cost_snapshot<'Infinity'::numeric) or (dl.base_cost_snapshot_known is true and dl.base_cost_snapshot=0) then dl.quantity*dl.base_cost_snapshot else null end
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

notify pgrst,'reload schema';
commit;
