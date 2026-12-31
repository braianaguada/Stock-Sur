begin;

-- Keep column-level insert grants unchanged. Only manual movements may use
-- caller UUIDs; protected document/receipt/return linkage is never accepted.
create function public.register_manual_stock_movement_atomic(
  p_company_id uuid, p_item_id uuid, p_operation_id uuid,
  p_type public.movement_type, p_quantity numeric, p_reference text,
  p_unit_cost_ars numeric, p_purchase_supplier text
)
returns public.stock_movements
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_row public.stock_movements%rowtype;
  v_ingress boolean;
begin
  if v_actor is null
    or not coalesce(public.is_company_operable(p_company_id),false)
    or not coalesce(public.is_company_member(v_actor,p_company_id),false)
    or not coalesce(public.has_company_permission(v_actor,p_company_id,'stock.edit'),false)
    or not coalesce(public.has_company_permission(v_actor,p_company_id,'stock.view'),false)
  then raise exception 'Sin permiso para registrar stock en esta empresa' using errcode='42501'; end if;

  if p_operation_id is null or p_item_id is null or p_type is null or p_quantity is null
    or p_quantity = 0 or p_quantity >= 'Infinity'::numeric or p_quantity <= '-Infinity'::numeric
    or (p_type::text in ('IN','OUT') and p_quantity <= 0)
    or (p_unit_cost_ars is not null and (p_unit_cost_ars < 0 or p_unit_cost_ars >= 'Infinity'::numeric))
  then raise exception 'Cantidad, costo u operacion invalida' using errcode='22023'; end if;

  v_ingress := p_type::text='IN' or (p_type::text='ADJUSTMENT' and p_quantity>0);
  if not v_ingress and (p_unit_cost_ars is not null or p_purchase_supplier is not null)
  then raise exception 'El costo de compra solo corresponde a ingresos' using errcode='22023'; end if;

  select * into v_row from public.stock_movements where id=p_operation_id and company_id=p_company_id;
  if not found then
    perform 1 from public.items where id=p_item_id and company_id=p_company_id and is_active for update;
    if not found then raise exception 'Producto no disponible' using errcode='22023'; end if;
    insert into public.stock_movements(id,company_id,item_id,type,quantity,created_by,reference,unit_cost_ars,purchase_supplier)
      values(p_operation_id,p_company_id,p_item_id,p_type,p_quantity,v_actor,p_reference,p_unit_cost_ars,p_purchase_supplier)
      on conflict(id) do nothing;
    select * into v_row from public.stock_movements where id=p_operation_id and company_id=p_company_id;
  end if;

  if not found or v_row.created_by is distinct from v_actor or v_row.item_id is distinct from p_item_id
    or v_row.type is distinct from p_type or v_row.quantity is distinct from p_quantity
    or v_row.reference is distinct from p_reference
    or v_row.unit_cost_ars is distinct from p_unit_cost_ars
    or v_row.purchase_supplier is distinct from p_purchase_supplier
    or v_row.cost_document_id is not null or v_row.cost_is_cancellation
    or v_row.purchase_return_line_id is not null
  then raise exception 'El identificador existe con datos diferentes' using errcode='23505'; end if;
  return v_row;
end;
$$;
revoke all on function public.register_manual_stock_movement_atomic(uuid,uuid,uuid,public.movement_type,numeric,text,numeric,text) from public,anon;
grant execute on function public.register_manual_stock_movement_atomic(uuid,uuid,uuid,public.movement_type,numeric,text,numeric,text) to authenticated;
notify pgrst, 'reload schema';
commit;
