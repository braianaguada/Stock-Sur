begin;

-- FIFO's installed migration 20261027120000 intentionally revokes client
-- inserts of stock_movements.id and document linkage. This narrow RPC keeps
-- that protection while permitting a strictly validated idempotent entry.
create function public.register_item_stock_entry_atomic(
  p_company_id uuid,
  p_item_id uuid,
  p_operation_id uuid,
  p_quantity numeric
)
returns public.stock_movements
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_row public.stock_movements%rowtype;
begin
  if v_actor is null
     or not coalesce(public.is_company_operable(p_company_id),false)
     or not coalesce(public.is_company_member(v_actor,p_company_id),false)
     or not coalesce(public.has_company_permission(v_actor,p_company_id,'stock.edit'),false)
     or not coalesce(public.has_company_permission(v_actor,p_company_id,'stock.view'),false)
  then raise exception 'Sin permiso para registrar stock en esta empresa' using errcode='42501'; end if;

  if p_operation_id is null or p_item_id is null or p_quantity is null
     or p_quantity <= 0 or p_quantity >= 'Infinity'::numeric
  then raise exception 'Cantidad u operación inválida' using errcode='22023'; end if;

  select * into v_row from public.stock_movements where id=p_operation_id and company_id=p_company_id;
  if not found then
    perform 1 from public.items where id=p_item_id and company_id=p_company_id and is_active for update;
    if not found then raise exception 'Producto no disponible' using errcode='22023'; end if;
    -- Existing sale-unit validation and FIFO triggers still run. Purchase cost
    -- is intentionally unknown: a selling base cost is not a purchase snapshot.
    insert into public.stock_movements(id,company_id,item_id,type,quantity,created_by,reference)
      values(p_operation_id,p_company_id,p_item_id,'IN',p_quantity,v_actor,'Entrada desde ficha de ítem')
      on conflict(id) do nothing;
    select * into v_row from public.stock_movements where id=p_operation_id and company_id=p_company_id;
  end if;
  if not found or v_row.created_by is distinct from v_actor or v_row.item_id is distinct from p_item_id
     or v_row.type::text is distinct from 'IN' or v_row.quantity is distinct from p_quantity
     or v_row.reference is distinct from 'Entrada desde ficha de ítem'
  then raise exception 'La operación existente no coincide. Revisá sus movimientos.' using errcode='22023'; end if;
  return v_row;
end;
$$;

revoke all on function public.register_item_stock_entry_atomic(uuid,uuid,uuid,numeric) from public,anon;
grant execute on function public.register_item_stock_entry_atomic(uuid,uuid,uuid,numeric) to authenticated;
notify pgrst, 'reload schema';
commit;
