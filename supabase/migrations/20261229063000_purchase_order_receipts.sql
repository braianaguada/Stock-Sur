begin;
-- Keep the original commercial order status and PDF snapshots untouched.
alter table public.supplier_purchase_orders
  add column receipt_status text not null default 'NONE' check (receipt_status in ('NONE','PARTIAL','COMPLETE','CLOSED')),
  add column receipt_closed_at timestamptz,
  add column receipt_closed_by uuid references auth.users(id),
  add column receipt_close_reason text,
  add constraint purchase_receipt_close_valid check (
    (receipt_status = 'CLOSED' and receipt_closed_at is not null and receipt_closed_by is not null and receipt_close_reason is not null)
    or (receipt_status <> 'CLOSED' and receipt_closed_at is null and receipt_closed_by is null and receipt_close_reason is null)
  );
alter table public.supplier_purchase_order_lines
  add column received_quantity integer not null default 0 check (received_quantity >= 0 and received_quantity <= quantity),
  add constraint purchase_order_line_identity unique(company_id,purchase_order_id,id);

create table public.purchase_order_receipts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  purchase_order_id uuid not null,
  request_id uuid not null,
  request_payload jsonb not null,
  reference text,
  received_by uuid not null references auth.users(id),
  received_at timestamptz not null default clock_timestamp(),
  unique(company_id,request_id),
  unique(company_id,purchase_order_id,id),
  foreign key(company_id,purchase_order_id) references public.supplier_purchase_orders(company_id,id)
);
create table public.purchase_order_receipt_lines (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  purchase_order_id uuid not null,
  receipt_id uuid not null,
  order_line_id uuid not null,
  item_id uuid not null references public.items(id),
  item_sku_snapshot text not null,
  item_name_snapshot text not null,
  stock_unit_snapshot text not null,
  quantity integer not null check(quantity>0),
  conversion_factor numeric not null check(conversion_factor>0 and conversion_factor<'Infinity'::numeric),
  stock_quantity numeric not null check(stock_quantity>0 and stock_quantity<'Infinity'::numeric),
  currency text not null check(currency in ('ARS','USD')),
  net_cost_per_order_unit numeric not null check(net_cost_per_order_unit>=0 and net_cost_per_order_unit<'Infinity'::numeric),
  exchange_rate numeric not null check(exchange_rate>0 and exchange_rate<'Infinity'::numeric),
  unit_cost_ars numeric not null check(unit_cost_ars>=0 and unit_cost_ars<'Infinity'::numeric),
  movement_id uuid not null unique references public.stock_movements(id),
  foreign key(company_id,purchase_order_id,receipt_id) references public.purchase_order_receipts(company_id,purchase_order_id,id),
  foreign key(company_id,purchase_order_id,order_line_id) references public.supplier_purchase_order_lines(company_id,purchase_order_id,id),
  unique(receipt_id,order_line_id)
);
create index purchase_receipts_order_idx on public.purchase_order_receipts(company_id,purchase_order_id,received_at);
create index purchase_receipt_lines_order_idx on public.purchase_order_receipt_lines(company_id,purchase_order_id,order_line_id);
alter table public.purchase_order_receipts enable row level security;
alter table public.purchase_order_receipt_lines enable row level security;
create policy purchase_receipts_read on public.purchase_order_receipts for select to authenticated using(
  public.is_company_operable(company_id) and public.is_company_member(auth.uid(),company_id)
  and public.has_company_permission(auth.uid(),company_id,'suppliers.view')
);
create policy purchase_receipt_lines_read on public.purchase_order_receipt_lines for select to authenticated using(
  public.is_company_operable(company_id) and public.is_company_member(auth.uid(),company_id)
  and public.has_company_permission(auth.uid(),company_id,'suppliers.view')
);
revoke all on public.purchase_order_receipts,public.purchase_order_receipt_lines from public,anon,authenticated;
grant select on public.purchase_order_receipts,public.purchase_order_receipt_lines to authenticated;

-- Reject the legacy cancellation RPC on an order with any physical receipts.
-- All RPCs lock this same order row, so a concurrent send/cancel/receipt cannot race.
create function public.guard_purchase_order_receipt_status() returns trigger
language plpgsql set search_path=public,pg_temp as $$
begin
  if new.status='CANCELLED' and old.receipt_status<>'NONE' then
    raise exception 'La orden tiene recepciones; cerrá únicamente el saldo pendiente';
  end if;
  return new;
end $$;
revoke all on function public.guard_purchase_order_receipt_status() from public,anon,authenticated;
create trigger guard_purchase_order_receipt_status before update of status on public.supplier_purchase_orders
for each row execute function public.guard_purchase_order_receipt_status();

create function public.register_purchase_order_receipt(
  p_company_id uuid,p_order_id uuid,p_request_id uuid,p_reference text,p_lines jsonb
) returns public.purchase_order_receipts
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_actor uuid := auth.uid();
  v_order public.supplier_purchase_orders%rowtype;
  v_receipt public.purchase_order_receipts%rowtype;
  v_line public.supplier_purchase_order_lines%rowtype;
  v_item public.items%rowtype;
  v_previous public.purchase_order_receipt_lines%rowtype;
  v_payload jsonb;
  v_row record;
  v_movement uuid;
  v_stock_qty numeric;
  v_cost numeric;
begin
  if v_actor is null or not coalesce(public.is_company_operable(p_company_id),false)
    or not coalesce(public.is_company_member(v_actor,p_company_id),false)
    or not coalesce(public.has_company_permission(v_actor,p_company_id,'suppliers.edit'),false)
    or not coalesce(public.has_company_permission(v_actor,p_company_id,'suppliers.view'),false)
    or not coalesce(public.has_company_permission(v_actor,p_company_id,'stock.edit'),false)
    or not coalesce(public.has_company_permission(v_actor,p_company_id,'stock.view'),false)
  then raise exception 'Sin permiso para recibir compras en esta empresa' using errcode='42501'; end if;
  if p_request_id is null or jsonb_typeof(p_lines) is distinct from 'array' or length(coalesce(p_reference,''))>250 then
    raise exception 'Recepción inválida' using errcode='22023'; end if;
  if jsonb_array_length(p_lines) not between 1 and 5000 then
    raise exception 'Seleccioná entre 1 y 5000 renglones' using errcode='22023'; end if;
  select * into v_order from public.supplier_purchase_orders
    where id=p_order_id and company_id=p_company_id for update;
  if not found then raise exception 'Orden inexistente' using errcode='22023'; end if;
  v_payload := jsonb_build_object('order_id',p_order_id,'reference',nullif(btrim(p_reference),''),'lines',p_lines);
  select * into v_receipt from public.purchase_order_receipts where company_id=p_company_id and request_id=p_request_id;
  if found then
    if v_receipt.received_by is distinct from v_actor or v_receipt.request_payload is distinct from v_payload then
      raise exception 'El identificador de recepción corresponde a otra operación' using errcode='22023';
    end if;
    return v_receipt;
  end if;
  if v_order.status<>'SENT' or v_order.receipt_status not in ('NONE','PARTIAL') then
    raise exception 'La orden no admite nuevas recepciones' using errcode='22023'; end if;
  if exists (select 1 from jsonb_to_recordset(p_lines) r(order_line_id uuid) group by r.order_line_id having count(*)>1)
  then raise exception 'Renglones duplicados' using errcode='22023'; end if;
  -- Lock every inventory item in deterministic order before any movement.
  perform 1 from public.items i where i.company_id=p_company_id
    and i.id in (select r.item_id from jsonb_to_recordset(p_lines) r(item_id uuid))
    order by i.id for update;

  insert into public.purchase_order_receipts(company_id,purchase_order_id,request_id,request_payload,reference,received_by)
    values(p_company_id,p_order_id,p_request_id,v_payload,nullif(btrim(p_reference),''),v_actor) returning * into v_receipt;

  for v_row in select * from jsonb_to_recordset(p_lines) r(
    order_line_id uuid,item_id uuid,quantity numeric,conversion_factor numeric,stock_unit text,sku text,
    currency text,net_cost_per_order_unit numeric,exchange_rate numeric
  ) order by item_id,order_line_id loop
    select * into v_line from public.supplier_purchase_order_lines
      where company_id=p_company_id and purchase_order_id=p_order_id and id=v_row.order_line_id;
    if not found then raise exception 'Renglón ajeno a la orden' using errcode='22023'; end if;
    if v_row.quantity is null or v_row.quantity<=0 or v_row.quantity>= 'Infinity'::numeric
       or trunc(v_row.quantity)<>v_row.quantity or v_row.quantity>v_line.quantity-v_line.received_quantity
    then raise exception 'La cantidad a recibir supera el saldo o no es entera' using errcode='22023'; end if;
    select * into v_item from public.items where company_id=p_company_id and id=v_row.item_id and is_active;
    if not found or v_item.sku is distinct from v_row.sku or v_item.unit is distinct from v_row.stock_unit then
      raise exception 'Verificá el SKU y la unidad vigente del ítem' using errcode='22023'; end if;
    if v_row.conversion_factor is null or v_row.conversion_factor<=0 or v_row.conversion_factor>1000000000
      or v_row.conversion_factor<>round(v_row.conversion_factor,6)
      or v_row.currency is distinct from v_line.currency
      or v_row.net_cost_per_order_unit is null or v_row.net_cost_per_order_unit<0 or v_row.net_cost_per_order_unit>1000000000000
      or v_row.exchange_rate is null or v_row.exchange_rate<=0 or v_row.exchange_rate>1000000000
      or (v_row.currency='ARS' and v_row.exchange_rate<>1)
    then raise exception 'Conversión o costo neto inválido' using errcode='22023'; end if;
    v_stock_qty := v_row.quantity*v_row.conversion_factor;
    if v_stock_qty<>round(v_stock_qty,3) or (public.normalize_sale_unit(v_item.unit)='un' and v_stock_qty<>trunc(v_stock_qty)) then
      raise exception 'La cantidad de stock debe respetar la unidad del ítem y hasta tres decimales' using errcode='22023'; end if;
    -- Do not silently change the item or conversion factor after a partial receipt.
    select * into v_previous from public.purchase_order_receipt_lines
      where company_id=p_company_id and purchase_order_id=p_order_id and order_line_id=v_line.id limit 1;
    if found and (v_previous.item_id is distinct from v_item.id or v_previous.conversion_factor is distinct from v_row.conversion_factor
      or v_previous.stock_unit_snapshot is distinct from v_item.unit) then
      raise exception 'El ítem y la conversión deben coincidir con la primera recepción' using errcode='22023'; end if;
    v_cost := v_row.net_cost_per_order_unit*v_row.exchange_rate/v_row.conversion_factor;
    insert into public.stock_movements(company_id,item_id,type,quantity,unit_cost_ars,purchase_supplier,reference,notes,created_by)
      values(p_company_id,v_item.id,'IN',v_stock_qty,v_cost,v_order.supplier_name_snapshot,
        'OC #'||v_order.order_number||' · Recepción',v_receipt.reference,v_actor)
      returning id into v_movement;
    -- The installed stock trigger creates FIFO lots and handles negative stock.
    insert into public.purchase_order_receipt_lines(company_id,purchase_order_id,receipt_id,order_line_id,item_id,item_sku_snapshot,
      item_name_snapshot,stock_unit_snapshot,quantity,conversion_factor,stock_quantity,currency,net_cost_per_order_unit,exchange_rate,unit_cost_ars,movement_id)
      values(p_company_id,p_order_id,v_receipt.id,v_line.id,v_item.id,v_item.sku,v_item.name,v_item.unit,v_row.quantity,
        v_row.conversion_factor,v_stock_qty,v_row.currency,v_row.net_cost_per_order_unit,v_row.exchange_rate,v_cost,v_movement);
    update public.supplier_purchase_order_lines set received_quantity=received_quantity+v_row.quantity::integer
      where company_id=p_company_id and purchase_order_id=p_order_id and id=v_line.id;
  end loop;
  update public.supplier_purchase_orders set receipt_status=case when exists (
    select 1 from public.supplier_purchase_order_lines where company_id=p_company_id and purchase_order_id=p_order_id and received_quantity<quantity
  ) then 'PARTIAL' else 'COMPLETE' end,updated_at=now()
  where company_id=p_company_id and id=p_order_id;
  return v_receipt;
end $$;

create function public.close_purchase_order_remainder(p_company_id uuid,p_order_id uuid,p_reason text)
returns public.supplier_purchase_orders
language plpgsql security definer set search_path=public,pg_temp as $$
declare v_actor uuid:=auth.uid(); v_order public.supplier_purchase_orders%rowtype;
begin
  if v_actor is null or not coalesce(public.is_company_operable(p_company_id),false)
    or not coalesce(public.is_company_member(v_actor,p_company_id),false)
    or not coalesce(public.has_company_permission(v_actor,p_company_id,'suppliers.edit'),false)
    or not coalesce(public.has_company_permission(v_actor,p_company_id,'suppliers.view'),false)
  then raise exception 'Sin permiso para cerrar el saldo de compra' using errcode='42501'; end if;
  if length(coalesce(btrim(p_reason),'')) not between 3 and 500 then raise exception 'Ingresá un motivo de cierre (3 a 500 caracteres)'; end if;
  select * into v_order from public.supplier_purchase_orders where company_id=p_company_id and id=p_order_id for update;
  if not found then raise exception 'Orden inexistente'; end if;
  if v_order.receipt_status='CLOSED' and v_order.receipt_closed_by=v_actor and v_order.receipt_close_reason=btrim(p_reason) then return v_order; end if;
  if v_order.status<>'SENT' or v_order.receipt_status<>'PARTIAL' then raise exception 'Solo se puede cerrar el saldo de una recepción parcial'; end if;
  update public.supplier_purchase_orders set receipt_status='CLOSED',receipt_closed_at=clock_timestamp(),receipt_closed_by=v_actor,
    receipt_close_reason=btrim(p_reason),updated_at=now() where company_id=p_company_id and id=p_order_id returning * into v_order;
  return v_order;
end $$;
revoke all on function public.register_purchase_order_receipt(uuid,uuid,uuid,text,jsonb),public.close_purchase_order_remainder(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.register_purchase_order_receipt(uuid,uuid,uuid,text,jsonb),public.close_purchase_order_remainder(uuid,uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;
