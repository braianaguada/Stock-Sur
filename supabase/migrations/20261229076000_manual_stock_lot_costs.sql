-- Manual stock acquisition costs and audited current lot valuation; never recalculate sales/base costs.
begin;
create function public._validate_manual_lot_cost(p_cost numeric,p_unknown_confirmed boolean) returns void
language plpgsql immutable set search_path=pg_catalog as $$
begin
 if (p_cost is null and p_unknown_confirmed is distinct from true)
  or (p_cost is not null and (p_cost<0 or p_cost>1e15 or p_unknown_confirmed is distinct from false))
 then raise exception 'Confirmá el costo neto de la partida o que queda sin costo' using errcode='22023';end if;
end $$;
create function public._manual_lot_supplier_name(p_company_id uuid,p_supplier_id uuid) returns text
language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare v_name text;
begin
 if p_supplier_id is null then return null;end if;
 select s.name into v_name from public.suppliers s where s.id=p_supplier_id and s.company_id=p_company_id and s.is_active;
 if not found then raise exception 'Proveedor no disponible en esta empresa' using errcode='22023';end if;
 return v_name;
end $$;
revoke all on function public._validate_manual_lot_cost(numeric,boolean),public._manual_lot_supplier_name(uuid,uuid) from public,anon,authenticated;

create table public.manual_stock_entry_receipts(
 company_id uuid not null references public.companies(id), operation_id uuid primary key references public.stock_movements(id),
 actor_id uuid not null references auth.users(id), request_payload jsonb not null,
 created_at timestamptz not null default clock_timestamp()
);
alter table public.manual_stock_entry_receipts enable row level security;
revoke all on public.manual_stock_entry_receipts from public,anon,authenticated;

create function public.register_item_stock_entry_atomic_v2(
 p_company_id uuid,p_item_id uuid,p_operation_id uuid,p_quantity numeric,
 p_unit_cost_ars numeric default null,p_supplier_id uuid default null,p_cost_unknown_confirmed boolean default false
) returns public.stock_movements language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_actor uuid:=auth.uid();v_row public.stock_movements%rowtype;v_receipt public.manual_stock_entry_receipts%rowtype;
 v_payload jsonb; v_supplier text;
begin
 if v_actor is null or not coalesce(public.is_company_operable(p_company_id),false)
 or not coalesce(public.is_company_member(v_actor,p_company_id),false)
 or not coalesce(public.has_company_permission(v_actor,p_company_id,'stock.edit'),false)
 or not coalesce(public.has_company_permission(v_actor,p_company_id,'stock.view'),false)
 then raise exception 'Sin permiso para registrar stock en esta empresa' using errcode='42501';end if;
 if p_operation_id is null or p_item_id is null or p_quantity is null or p_quantity<=0 or p_quantity>1e15
 then raise exception 'Cantidad u operación inválida' using errcode='22023';end if;
 perform public._validate_manual_lot_cost(p_unit_cost_ars,p_cost_unknown_confirmed);
 v_payload:=jsonb_build_object('item_id',p_item_id,'quantity',p_quantity,'unit_cost_ars',p_unit_cost_ars,'supplier_id',p_supplier_id,'unknown_confirmed',p_cost_unknown_confirmed);
 perform pg_advisory_xact_lock(hashtextextended('manual-entry:'||p_operation_id::text,0));
 select * into v_receipt from public.manual_stock_entry_receipts where operation_id=p_operation_id;
 if found then
  if v_receipt.company_id is distinct from p_company_id or v_receipt.actor_id is distinct from v_actor or v_receipt.request_payload is distinct from v_payload
  then raise exception 'La operación existente no coincide. Revisá sus movimientos.' using errcode='22023';end if;
  select * into strict v_row from public.stock_movements where id=p_operation_id and company_id=p_company_id;
  return v_row;
 end if;
 perform 1 from public.items where id=p_item_id and company_id=p_company_id and is_active for update;
 if not found then raise exception 'Producto no disponible' using errcode='22023';end if;
 v_supplier:=public._manual_lot_supplier_name(p_company_id,p_supplier_id);
 -- Existing legacy operation IDs may be recovered, but never retroactively valued.
 insert into public.stock_movements(id,company_id,item_id,type,quantity,created_by,reference,unit_cost_ars,purchase_supplier)
 values(p_operation_id,p_company_id,p_item_id,'IN',p_quantity,v_actor,'Entrada desde ficha de ítem',p_unit_cost_ars,v_supplier)
 on conflict(id) do nothing returning * into v_row;
 if not found then
  select * into v_row from public.stock_movements where id=p_operation_id and company_id=p_company_id;
  if not found or v_row.created_by is distinct from v_actor or v_row.item_id is distinct from p_item_id or v_row.type::text is distinct from 'IN'
   or v_row.quantity is distinct from p_quantity or v_row.reference is distinct from 'Entrada desde ficha de ítem'
   or v_row.unit_cost_ars is distinct from p_unit_cost_ars or v_row.purchase_supplier is distinct from v_supplier
   or p_supplier_id is not null or p_unit_cost_ars is not null
  then raise exception 'La operación existente no coincide. Revisá sus movimientos.' using errcode='22023';end if;
 end if;
 insert into public.manual_stock_entry_receipts(company_id,operation_id,actor_id,request_payload)
 values(p_company_id,p_operation_id,v_actor,v_payload);
 return v_row;
end $$;
revoke all on function public.register_item_stock_entry_atomic_v2(uuid,uuid,uuid,numeric,numeric,uuid,boolean) from public,anon,authenticated;
grant execute on function public.register_item_stock_entry_atomic_v2(uuid,uuid,uuid,numeric,numeric,uuid,boolean) to authenticated;

create table public.manual_stock_lot_cost_events(
 id uuid primary key,company_id uuid not null references public.companies(id),lot_id uuid not null references public.stock_cost_lots(id),
 actor_id uuid not null references auth.users(id),revision integer not null check(revision>0),
 previous_revision_id uuid references public.manual_stock_lot_cost_events(id),previous_unit_cost numeric,
 unit_cost_ars numeric not null check(unit_cost_ars>=0 and unit_cost_ars<=1e15),
 cost_source text not null check(cost_source in ('DOCUMENTED','ESTIMATED')),
 reason text not null check(length(reason) between 1 and 500),reference text not null check(length(reference) between 1 and 500),
 balance_at_confirmation numeric not null check(balance_at_confirmation>0),
 created_at timestamptz not null default clock_timestamp(),unique(lot_id,revision)
);
alter table public.manual_stock_lot_cost_events enable row level security;
revoke all on public.manual_stock_lot_cost_events from public,anon,authenticated;
create function public._reject_manual_lot_cost_event_changes() returns trigger language plpgsql set search_path=pg_catalog as $$
begin raise exception 'La revisión de costo es histórica; registrá una nueva revisión';end $$;
revoke all on function public._reject_manual_lot_cost_event_changes() from public,anon,authenticated;
create trigger manual_stock_lot_cost_events_immutable before update or delete on public.manual_stock_lot_cost_events for each row execute function public._reject_manual_lot_cost_event_changes();

create function public._current_manual_lot_costs(p_company_id uuid) returns setof public.manual_stock_lot_cost_events
language sql stable security definer set search_path=pg_catalog,public as $$
 select distinct on (e.lot_id) e.* from public.manual_stock_lot_cost_events e where e.company_id=p_company_id order by e.lot_id,e.revision desc
$$;
revoke all on function public._current_manual_lot_costs(uuid) from public,anon,authenticated;

create function public._manual_lot_correction_block(p_company_id uuid,p_lot_id uuid,p_movement_id uuid,p_kind text,p_balance numeric)
returns text language sql stable security definer set search_path=pg_catalog,public as $$
 select case
 when exists(select 1 from public.purchase_cost_lot_bindings b where b.company_id=p_company_id and b.lot_id=p_lot_id)
   or exists(select 1 from public.purchase_order_receipt_lines r where r.company_id=p_company_id and r.movement_id=p_movement_id)
 then 'Compra vinculada: revisá el costo desde la recepción o factura'
 when p_kind not in ('OPENING','UNVALUED','PURCHASE') or p_balance<=0 then 'No hay saldo positivo corregible'
 when exists(select 1 from public.stock_movements x where x.company_id=p_company_id and x.id=p_movement_id and
   (x.cost_document_id is not null or x.purchase_return_line_id is not null or x.type::text not in ('IN','ADJUSTMENT')))
 then 'Origen no manual: revisá el movimiento'
 else null end
$$;
revoke all on function public._manual_lot_correction_block(uuid,uuid,uuid,text,numeric) from public,anon,authenticated;

create function public.correct_stock_lot_unit_cost(
 p_company_id uuid,p_lot_id uuid,p_unit_cost_ars numeric,p_reason text,p_reference text,p_cost_source text,
 p_expected_revision_id uuid,p_operation_id uuid,p_expected_remaining_quantity numeric
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_actor uuid:=auth.uid(); l public.stock_cost_lots%rowtype; prev public.manual_stock_lot_cost_events%rowtype;
 e public.manual_stock_lot_cost_events%rowtype; v_balance numeric; v_block text;
begin
 if v_actor is null or not coalesce(public.is_company_operable(p_company_id),false)
 or not coalesce(public.is_company_member(v_actor,p_company_id),false)
 or not coalesce(public.has_company_permission(v_actor,p_company_id,'stock.edit'),false)
 or not coalesce(public.has_company_permission(v_actor,p_company_id,'stock.view'),false)
 then raise exception 'Sin permiso para corregir costo de stock' using errcode='42501';end if;
 if p_operation_id is null or p_lot_id is null or p_expected_remaining_quantity is null or p_expected_remaining_quantity<=0 or p_expected_remaining_quantity>1e15 or p_unit_cost_ars is null or p_unit_cost_ars<0 or p_unit_cost_ars>1e15
 or p_reason is null or length(btrim(p_reason)) not between 1 and 500 or p_reference is null or length(btrim(p_reference)) not between 1 and 500
 or p_cost_source is null or p_cost_source not in ('DOCUMENTED','ESTIMATED')
 then raise exception 'Costo, motivo, referencia y origen son obligatorios' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('manual-lot-cost:'||p_operation_id::text,0));
 select * into e from public.manual_stock_lot_cost_events where id=p_operation_id;
 if found then
  if e.company_id is distinct from p_company_id or e.actor_id is distinct from v_actor or e.lot_id is distinct from p_lot_id
   or e.unit_cost_ars is distinct from p_unit_cost_ars or e.reason is distinct from btrim(p_reason) or e.reference is distinct from btrim(p_reference)
   or e.cost_source is distinct from p_cost_source or e.previous_revision_id is distinct from p_expected_revision_id or e.balance_at_confirmation is distinct from p_expected_remaining_quantity
  then raise exception 'La revisión existente contiene otros datos' using errcode='22023';end if;
  return to_jsonb(e)||jsonb_build_object('replayed',true);
 end if;
 select * into l from public.stock_cost_lots where id=p_lot_id and company_id=p_company_id;
 if not found then raise exception 'Partida no disponible' using errcode='42501';end if;
 -- Same per-item lock as FIFO. Read balance and version only after locking.
 perform 1 from public.items where id=l.item_id and company_id=p_company_id for update;
 if not found then raise exception 'Producto no disponible' using errcode='42501';end if;
 select coalesce(sum(quantity),0) into v_balance from public.stock_cost_allocations where company_id=p_company_id and item_id=l.item_id and lot_id=l.id;
 if v_balance is distinct from p_expected_remaining_quantity then raise exception 'El saldo de la partida cambió; volvé a consultar' using errcode='40001';end if;
 v_block:=public._manual_lot_correction_block(p_company_id,l.id,l.movement_id,l.kind,v_balance);
 if v_block is not null then raise exception '%',v_block using errcode='22023';end if;
 select * into prev from public._current_manual_lot_costs(p_company_id) where lot_id=l.id;
 if prev.id is distinct from p_expected_revision_id then raise exception 'El costo cambió; volvé a consultar la partida' using errcode='40001';end if;
 insert into public.manual_stock_lot_cost_events(id,company_id,lot_id,actor_id,revision,previous_revision_id,previous_unit_cost,unit_cost_ars,cost_source,reason,reference,balance_at_confirmation)
 values(p_operation_id,p_company_id,l.id,v_actor,coalesce(prev.revision,0)+1,prev.id,coalesce(prev.unit_cost_ars,l.unit_cost_ars),p_unit_cost_ars,p_cost_source,btrim(p_reason),btrim(p_reference),v_balance)
 returning * into e;
 return to_jsonb(e)||jsonb_build_object('replayed',false);
end $$;
revoke all on function public.correct_stock_lot_unit_cost(uuid,uuid,numeric,text,text,text,uuid,uuid,numeric) from public,anon,authenticated;
grant execute on function public.correct_stock_lot_unit_cost(uuid,uuid,numeric,text,text,text,uuid,uuid,numeric) to authenticated;

create or replace function public.create_item_complete(
  p_company_id uuid,
  p_operation_id uuid,
  p_item jsonb,
  p_cost numeric default null,
  p_initial_stock numeric default 0,
  p_aliases jsonb default '[]'::jsonb,
  p_prices jsonb default '{}'::jsonb
)
returns public.items
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_item public.items%rowtype;
  v_form public.items%rowtype;
  v_receipt public.item_creation_receipts%rowtype;
  v_request jsonb;
  v_id uuid := gen_random_uuid();
  v_inserted integer;
  v_alias text;
  v_supplier_code text;
  v_supplier_normalized text;
  v_list_id uuid;
  v_override numeric;
  v_saved_cost numeric;
  v_entry record;
  v_lot_cost numeric;
  v_lot_supplier uuid;
  v_lot_supplier_name text;
  v_lot_explicit boolean;
begin
  if v_actor is null
     or not coalesce(public.is_company_member(v_actor,p_company_id),false)
     or not coalesce(public.has_company_permission(v_actor,p_company_id,'stock.edit'),false)
     or not coalesce(public.has_company_permission(v_actor,p_company_id,'stock.view'),false)
     or not exists(select 1 from public.companies where id=p_company_id and status='ACTIVE')
  then raise exception 'Sin permiso para crear ítems en esta empresa' using errcode='42501'; end if;

  if p_operation_id is null or jsonb_typeof(p_item) is distinct from 'object'
     or jsonb_typeof(p_aliases) is distinct from 'array'
     or jsonb_typeof(p_prices) is distinct from 'object'
     or p_initial_stock is null or p_initial_stock < 0 or p_initial_stock >= 'Infinity'::numeric
     or (p_cost is not null and (p_cost < 0 or p_cost >= 'Infinity'::numeric))
  then raise exception 'Datos de alta inválidos' using errcode='22023'; end if;

  if (p_cost is not null or p_prices <> '{}'::jsonb)
    and not coalesce(public.has_company_permission(v_actor,p_company_id,'price_lists.edit'),false)
  then raise exception 'Sin permiso para editar precios en esta empresa' using errcode='42501'; end if;

  v_request := jsonb_build_object('item',p_item,'cost',p_cost,'stock',p_initial_stock,'aliases',p_aliases,'prices',p_prices);
  insert into public.item_creation_receipts(company_id,actor_id,operation_id,request,item_id)
  values(p_company_id,v_actor,p_operation_id,v_request,v_id)
  on conflict do nothing;
  get diagnostics v_inserted=row_count;
  if v_inserted=0 then
    select * into strict v_receipt from public.item_creation_receipts
    where company_id=p_company_id and actor_id=v_actor and operation_id=p_operation_id;
    if v_receipt.request is distinct from v_request then
      raise exception 'El intento anterior contiene otros datos. Verificá esa operación primero.' using errcode='22023';
    end if;
    select * into strict v_item from public.items where company_id=p_company_id and id=v_receipt.item_id;
    return v_item;
  end if;

  -- Legacy cached requests omit all new markers and stay unvalued; a
  -- new request must explicitly confirm an unknown cost. Never use p_cost.
  v_lot_explicit := p_item ?| array['initial_unit_cost_ars','initial_cost_unknown_confirmed','initial_supplier_id'];
  if v_lot_explicit then
    if p_item ? 'initial_unit_cost_ars' and jsonb_typeof(p_item->'initial_unit_cost_ars') not in ('number','null')
       or p_item ? 'initial_cost_unknown_confirmed' and jsonb_typeof(p_item->'initial_cost_unknown_confirmed') not in ('boolean','null')
       or p_item ? 'initial_supplier_id' and jsonb_typeof(p_item->'initial_supplier_id') not in ('string','null')
    then raise exception 'Datos del costo de partida inválidos' using errcode='22023';end if;
    v_lot_cost := (p_item->>'initial_unit_cost_ars')::numeric;
    v_lot_supplier := (p_item->>'initial_supplier_id')::uuid;
    if p_initial_stock>0 then
      perform public._validate_manual_lot_cost(v_lot_cost,coalesce((p_item->>'initial_cost_unknown_confirmed')::boolean,false));
      v_lot_supplier_name:=public._manual_lot_supplier_name(p_company_id,v_lot_supplier);
    elsif v_lot_cost is not null or v_lot_supplier is not null then
      raise exception 'El costo de partida requiere stock inicial' using errcode='22023';
    end if;
  end if;

  -- Map only allowed product fields. Actor, active status, company and id are
  -- derived server-side; arbitrary input keys never change those fields.
  v_form := jsonb_populate_record(null::public.items,p_item);
  if nullif(btrim(v_form.name),'') is null or v_form.unit not in ('un','kg','g','lt','ml','m','cm')
     or v_form.unit is null or (v_form.unit='un' and trunc(p_initial_stock)<>p_initial_stock)
     or (coalesce(v_form.sku,'')<>'' and v_form.sku !~ '^[0-9]+$')
     or (v_form.demand_monthly_estimate is not null and (v_form.demand_monthly_estimate<0 or v_form.demand_monthly_estimate>='Infinity'::numeric))
  then raise exception 'Nombre, código, unidad o cantidad inválidos' using errcode='22023'; end if;

  if p_item ? 'initial_supplier_code' and p_item->'initial_supplier_code' is distinct from 'null'::jsonb then
    if jsonb_typeof(p_item->'initial_supplier_code')<>'string' or length(btrim(p_item->>'initial_supplier_code')) not between 1 and 128
       or v_form.supplier_id is null or not exists(select 1 from public.suppliers s where s.company_id=p_company_id and s.id=v_form.supplier_id and s.is_active)
      then raise exception 'El código de proveedor requiere un proveedor activo de esta empresa' using errcode='22023';end if;
    v_supplier_code:=btrim(p_item->>'initial_supplier_code');
    v_supplier_normalized:=public.reviewed_import_normalize(v_supplier_code);
    if v_supplier_normalized='' then raise exception 'Código de proveedor inválido' using errcode='22023';end if;
    perform pg_advisory_xact_lock(hashtextextended(p_company_id::text||'/'||v_form.supplier_id::text||'/'||v_supplier_normalized,0));
    if exists(select 1 from public.item_aliases a where a.company_id=p_company_id and a.supplier_id=v_form.supplier_id and a.is_supplier_code
      and public.reviewed_import_normalize(a.alias)=v_supplier_normalized) then raise exception 'El código ya está vinculado a otro producto del proveedor' using errcode='23505';end if;
  end if;
  insert into public.items(id,company_id,created_by,sku,name,supplier,supplier_id,brand,model,attributes,unit,category,
    demand_profile,demand_monthly_estimate,description,technical_notes,structured_attributes,characteristics_v2,weight,weight_unit,length,width,height,dimension_unit,is_active)
  values(v_id,p_company_id,v_actor,coalesce(v_form.sku,''),btrim(v_form.name),v_form.supplier,v_form.supplier_id,
    v_form.brand,v_form.model,v_form.attributes,v_form.unit,v_form.category,coalesce(v_form.demand_profile,'LOW'),
    v_form.demand_monthly_estimate,v_form.description,v_form.technical_notes,coalesce(v_form.structured_attributes,'{}'::jsonb),v_form.characteristics_v2,
    v_form.weight,coalesce(v_form.weight_unit,'kg'),v_form.length,v_form.width,v_form.height,coalesce(v_form.dimension_unit,'cm'),true)
  returning * into v_item;

  for v_alias in select jsonb_array_elements_text(p_aliases) loop
    if nullif(btrim(v_alias),'') is null then raise exception 'Alias vacío' using errcode='22023'; end if;
    if v_supplier_code is not null and lower(btrim(v_alias))=lower(v_supplier_code) then continue;end if;
    insert into public.item_aliases(company_id,item_id,alias,is_supplier_code,created_by)
    values(p_company_id,v_id,lower(btrim(v_alias)),false,v_actor);
  end loop;

  if v_supplier_code is not null then
    insert into public.item_aliases(company_id,item_id,alias,is_supplier_code,supplier_id,created_by)
    values(p_company_id,v_id,lower(v_supplier_code),true,v_form.supplier_id,v_actor);
  end if;
  if p_cost is not null then
    select (public.update_item_base_cost(p_company_id,v_id,p_cost)).base_cost into strict v_saved_cost;
    -- Recalculate only this new product, using the canonical SQL formula.
    -- Do not mark an entire list updated or overwrite existing products.
    update public.price_list_items pli
    set base_cost=v_saved_cost, flete_pct=pl.flete_pct, utilidad_pct=pl.utilidad_pct,
        impuesto_pct=pl.impuesto_pct,
        calculated_price=public.compute_price_list_value(v_saved_cost,pl.flete_pct,pl.utilidad_pct,pl.impuesto_pct),
        needs_recalculation=false,last_calculated_at=now(),last_calculated_by=v_actor
    from public.price_lists pl
    where pl.company_id=p_company_id and pli.company_id=p_company_id and pli.item_id=v_id
      and pli.price_list_id=pl.id and pli.is_active;
  end if;

  for v_entry in select key,value from jsonb_each(p_prices) loop
    v_list_id := v_entry.key::uuid;
    if jsonb_typeof(v_entry.value) is distinct from 'number' then
      raise exception 'Precio particular inválido' using errcode='22023'; end if;
    v_override := (v_entry.value #>> '{}')::numeric;
    if v_override<0 or v_override>='Infinity'::numeric then
      raise exception 'Precio particular inválido' using errcode='22023'; end if;
    update public.price_list_items
      set final_price_override=v_override,manual_price_enabled=true,
          manual_price_updated_at=now(),manual_price_updated_by=v_actor
    where company_id=p_company_id and item_id=v_id and price_list_id=v_list_id and is_active
      and exists(select 1 from public.price_lists pl where pl.company_id=p_company_id and pl.id=v_list_id);
    if not found then raise exception 'Lista de precios no disponible en esta empresa' using errcode='22023'; end if;
  end loop;

  if p_initial_stock>0 then
    insert into public.stock_movements(company_id,item_id,type,quantity,created_by,reference,unit_cost_ars,purchase_supplier)
    values(p_company_id,v_id,'IN',p_initial_stock,v_actor,'Stock inicial desde alta integral',v_lot_cost,v_lot_supplier_name);
  end if;
  return v_item;
end;
$$;

-- Current cost uses immutable revision overlays; the original lot/movements remain unchanged.
create or replace function public.list_stock_cost_lots(p_company_id uuid,p_item_id uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare can_edit boolean;
begin
 if auth.uid() is null or not coalesce(public.is_company_operable(p_company_id),false) or not coalesce(public.is_company_member(auth.uid(),p_company_id),false)
 or not coalesce(public.has_company_permission(auth.uid(),p_company_id,'stock.view'),false) then raise exception 'Sin permiso para consultar stock' using errcode='42501';end if;
 can_edit:=coalesce(public.has_company_permission(auth.uid(),p_company_id,'stock.edit'),false);
 return (select coalesce(jsonb_agg(to_jsonb(q) order by q.acquired_at,q.id),'[]'::jsonb) from (
 select l.id,l.acquired_at,l.kind,l.supplier,coalesce(c.landed_unit_cost,m.unit_cost_ars,l.unit_cost_ars) unit_cost_ars,l.unit_cost_ars original_unit_cost_ars,
 coalesce(c.net_unit_cost,m.unit_cost_ars,l.unit_cost_ars) net_unit_cost_ars,c.revision valuation_revision,c.event_id valuation_event_id,
 l.received_quantity,b.balance remaining_quantity,
 coalesce(c.landed_unit_cost,m.unit_cost_ars,l.unit_cost_ars)*b.balance remaining_value_ars,
 m.id manual_revision_id,m.revision manual_revision,m.cost_source manual_cost_source,
 can_edit and blocker.reason is null can_correct_cost,
 case when not can_edit then 'Sin permiso para editar stock' else blocker.reason end cost_correction_block_reason,
 case when can_edit then coalesce((select jsonb_agg(to_jsonb(e)-'company_id'-'lot_id'-'actor_id' order by e.revision desc)
  from public.manual_stock_lot_cost_events e where e.company_id=p_company_id and e.lot_id=l.id),'[]'::jsonb) else '[]'::jsonb end manual_cost_history
 from public.stock_cost_lots l
 left join lateral (select coalesce(sum(a.quantity),0) balance from public.stock_cost_allocations a where a.lot_id=l.id and a.company_id=l.company_id and a.item_id=l.item_id) b on true
 left join public._current_purchase_cost_lots(p_company_id) c on c.lot_id=l.id
 left join public._current_manual_lot_costs(p_company_id) m on m.lot_id=l.id
 left join lateral (select public._manual_lot_correction_block(p_company_id,l.id,l.movement_id,l.kind,b.balance) reason) blocker on true
 where l.company_id=p_company_id and l.item_id=p_item_id
 ) q);
end $$;
revoke all on function public.list_stock_cost_lots(uuid,uuid) from public,anon,authenticated;
grant execute on function public.list_stock_cost_lots(uuid,uuid) to authenticated;
create or replace function public.get_stock_purchase_valuation(p_company_id uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare result jsonb;
begin
 if auth.uid() is null or not coalesce(public.is_company_operable(p_company_id),false)
  or not coalesce(public.is_company_member(auth.uid(),p_company_id),false)
  or not coalesce(public.has_company_permission(auth.uid(),p_company_id,'stock.view'),false)
 then raise exception 'Sin permiso para consultar stock' using errcode='42501';end if;
 with stock as (
  select item_id,sum(public.stock_quantity_delta(type::text,quantity)) qty
  from public.stock_movements where company_id=p_company_id group by item_id
 ), lot_balance as (
  select l.item_id,l.id,coalesce(c.landed_unit_cost,m.unit_cost_ars,l.unit_cost_ars) unit_cost_ars,coalesce(m.cost_source='ESTIMATED',false) estimated,coalesce(sum(a.quantity),0) qty
  from public.stock_cost_lots l left join public.stock_cost_allocations a on a.lot_id=l.id and a.company_id=l.company_id and a.item_id=l.item_id
  left join public._current_purchase_cost_lots(p_company_id) c on c.lot_id=l.id left join public._current_manual_lot_costs(p_company_id) m on m.lot_id=l.id where l.company_id=p_company_id group by l.item_id,l.id,l.unit_cost_ars,c.landed_unit_cost,m.unit_cost_ars,m.cost_source
 ), lots as (
  select item_id,sum(qty) qty,coalesce(sum(qty) filter(where qty>0 and unit_cost_ars is not null and not estimated),0) known_qty,
   coalesce(sum(qty) filter(where qty>0 and unit_cost_ars is null),0) unknown_qty,
   coalesce(sum(qty*unit_cost_ars) filter(where qty>0 and unit_cost_ars is not null and not estimated),0) known_value,
   coalesce(sum(qty) filter(where qty>0 and estimated),0) estimated_qty,
   coalesce(sum(qty*unit_cost_ars) filter(where qty>0 and estimated),0) estimated_value
  from lot_balance group by item_id
 ), data as (
  select i.id,i.unit,coalesce(s.qty,0) stock_qty,coalesce(l.qty,0) lot_qty,coalesce(l.known_qty,0) known_qty,
   coalesce(l.unknown_qty,0) unknown_qty,coalesce(l.known_value,0) known_value,coalesce(l.estimated_qty,0) estimated_qty,coalesce(l.estimated_value,0) estimated_value
  from public.items i left join stock s on s.item_id=i.id left join lots l on l.item_id=i.id
  where i.company_id=p_company_id and (coalesce(s.qty,0)<>0 or coalesce(l.qty,0)<>0 or coalesce(l.known_qty,0)>0 or coalesce(l.unknown_qty,0)>0)
 ), units as (
  select unit,sum(known_qty) known_qty,sum(unknown_qty) unknown_qty,sum(estimated_qty) estimated_qty from data where stock_qty=lot_qty group by unit
 )
 select jsonb_build_object('known_value',coalesce(sum(known_value) filter(where stock_qty=lot_qty),0),
  'unreconciled_value',coalesce(sum(known_value) filter(where stock_qty<>lot_qty),0),
  'estimated_value',coalesce(sum(estimated_value) filter(where stock_qty=lot_qty),0),
  'estimated_items',count(*) filter(where estimated_qty>0 and stock_qty=lot_qty),
  'known_items',count(*) filter(where known_qty>0 and stock_qty=lot_qty),
  'unvalued_items',count(*) filter(where unknown_qty>0 and stock_qty=lot_qty),
  'unreconciled_items',count(*) filter(where stock_qty<>lot_qty),
  'negative_items',count(*) filter(where stock_qty<0),
  'positive_items',count(*) filter(where stock_qty>0),
  'by_unit',coalesce((select jsonb_agg(to_jsonb(units) order by unit) from units),'[]'::jsonb)) into result from data;
 return result;
end $$;
revoke all on function public.get_stock_purchase_valuation(uuid) from public,anon,authenticated;
grant execute on function public.get_stock_purchase_valuation(uuid) to authenticated;

-- Capture a current manual revision at allocation time, not report-read time.
-- Preexisting allocations stay NULL and continue reading their original lot cost.
alter table public.stock_cost_allocations add column manual_cost_revision_id uuid references public.manual_stock_lot_cost_events(id),
 add column manual_unit_cost_snapshot numeric check(manual_unit_cost_snapshot is null or manual_unit_cost_snapshot>=0 and manual_unit_cost_snapshot<=1e15);
create function public._snapshot_manual_allocation_cost() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare e public.manual_stock_lot_cost_events%rowtype;
begin
 if new.source_allocation_id is not null then
  select a.manual_cost_revision_id,a.manual_unit_cost_snapshot into new.manual_cost_revision_id,new.manual_unit_cost_snapshot
  from public.stock_cost_allocations a where a.id=new.source_allocation_id and a.company_id=new.company_id and a.item_id=new.item_id and a.lot_id=new.lot_id;
 elsif new.quantity<0 then
  select * into e from public._current_manual_lot_costs(new.company_id) where lot_id=new.lot_id;
  new.manual_cost_revision_id:=e.id;
  new.manual_unit_cost_snapshot:=case when e.cost_source='DOCUMENTED' then e.unit_cost_ars end;
 end if;
 return new;
end $$;
revoke all on function public._snapshot_manual_allocation_cost() from public,anon,authenticated;
create trigger snapshot_manual_allocation_cost before insert on public.stock_cost_allocations for each row execute function public._snapshot_manual_allocation_cost();
create or replace function public.work_material_rows(p_company_id uuid, p_job_id uuid default null, p_after_document_id uuid default null, p_after_line_id uuid default null, p_limit integer default 500)
returns table (
  job_id uuid, job_title text, service_id uuid, service_title text, document_id uuid, document_number integer, point_of_sale integer,
  document_status text, technician_id uuid, line_id uuid, item_id uuid, description text, unit text, draft_quantity numeric,
  delivered numeric, returned numeric, consumed numeric, pending numeric, unit_cost numeric
)
language sql stable security definer set search_path = public as $$
  select s.job_id, coalesce(j.title,'Sin trabajo asociado'), w.service_id, coalesce(s.title,w.destination), d.id, d.document_number::integer, d.point_of_sale::integer, d.status::text,
         w.technician_id, l.id, l.item_id, l.description, l.unit, l.quantity,
         case when d.status::text = 'EMITIDO' then coalesce(l.quantity,0) else 0 end,
         coalesce(r.qty,0), coalesce(c.consumed,0),
         case when d.status::text = 'EMITIDO'
           then coalesce(l.quantity,0) - coalesce(r.qty,0) - coalesce(c.consumed,0) else 0 end,
         case when public.has_company_permission(auth.uid(), w.company_id, 'stock.view') and cost.qty=l.quantity and cost.all_known and cost.min_cost=cost.max_cost then cost.min_cost end
  from public.work_material_withdrawals w
  left join public.service_job_services s on s.id=w.service_id and s.company_id=w.company_id
  left join public.service_jobs j on j.id=s.job_id and j.company_id=w.company_id
  join public.documents d on d.id=w.document_id and d.company_id=w.company_id
  left join public.document_lines l on l.document_id=d.id
  left join lateral (
    select sum(rl.quantity) as qty
    from public.document_lines rl join public.documents rd on rd.id=rl.document_id
    where rd.origin_document_id=d.id and rd.company_id=w.company_id
      and rd.doc_type='REMITO_DEVOLUCION' and rd.status='EMITIDO'
      and rl.origin_line_id=l.id
  ) r on true
  left join lateral (
    select wc.consumed from public.work_material_confirmations wc
    where wc.line_id=l.id order by wc.confirmed_at desc, wc.id desc limit 1
  ) c on true
  left join lateral (
    select sum(abs(a.quantity)) qty, bool_and((case when a.manual_cost_revision_id is not null then a.manual_unit_cost_snapshot else lot.unit_cost_ars end) is not null) all_known,
           min((case when a.manual_cost_revision_id is not null then a.manual_unit_cost_snapshot else lot.unit_cost_ars end)) min_cost, max((case when a.manual_cost_revision_id is not null then a.manual_unit_cost_snapshot else lot.unit_cost_ars end)) max_cost
    from public.stock_movements m join public.stock_cost_allocations a on a.movement_id=m.id
    join public.stock_cost_lots lot on lot.id=a.lot_id and lot.company_id=w.company_id and lot.item_id=l.item_id
    where m.cost_document_id=d.id and m.company_id=w.company_id and m.item_id=l.item_id
      and not m.cost_is_cancellation and a.quantity<0
  ) cost on true
  where w.company_id=p_company_id and (p_job_id is null or s.job_id=p_job_id) and public.is_company_member(auth.uid(),w.company_id)
    and public.has_company_permission(auth.uid(),w.company_id,'customers.view')
    and public.has_company_permission(auth.uid(),w.company_id,'documents.view')
    and (p_after_document_id is null or
      (d.id,coalesce(l.id,'00000000-0000-0000-0000-000000000000'::uuid)) >
      (p_after_document_id,coalesce(p_after_line_id,'00000000-0000-0000-0000-000000000000'::uuid)))
  order by d.id, coalesce(l.id,'00000000-0000-0000-0000-000000000000'::uuid)
  limit greatest(1,least(coalesce(p_limit,500),500))
$$;

notify pgrst,'reload schema';
commit;
