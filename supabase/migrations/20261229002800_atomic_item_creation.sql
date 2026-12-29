begin;

-- The receipt is private to the RPC. Its primary key serializes retries of a
-- single logical attempt without accepting a client-supplied company/actor.
create table public.item_creation_receipts (
  company_id uuid not null references public.companies(id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade,
  operation_id uuid not null,
  request jsonb not null,
  item_id uuid not null,
  created_at timestamptz not null default now(),
  primary key(company_id,actor_id,operation_id)
);
alter table public.item_creation_receipts enable row level security;
revoke all on public.item_creation_receipts from public, anon, authenticated;

create function public.create_item_complete(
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
  v_list_id uuid;
  v_override numeric;
  v_saved_cost numeric;
  v_entry record;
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

  -- Map only allowed product fields. Actor, active status, company and id are
  -- derived server-side; arbitrary input keys never change those fields.
  v_form := jsonb_populate_record(null::public.items,p_item);
  if nullif(btrim(v_form.name),'') is null or v_form.unit not in ('un','kg','g','lt','ml','m','cm')
     or v_form.unit is null or (v_form.unit='un' and trunc(p_initial_stock)<>p_initial_stock)
     or (coalesce(v_form.sku,'')<>'' and v_form.sku !~ '^[0-9]+$')
     or (v_form.demand_monthly_estimate is not null and (v_form.demand_monthly_estimate<0 or v_form.demand_monthly_estimate>='Infinity'::numeric))
  then raise exception 'Nombre, código, unidad o cantidad inválidos' using errcode='22023'; end if;

  insert into public.items(id,company_id,created_by,sku,name,supplier,supplier_id,brand,model,attributes,unit,category,
    demand_profile,demand_monthly_estimate,description,technical_notes,structured_attributes,weight,weight_unit,length,width,height,dimension_unit,is_active)
  values(v_id,p_company_id,v_actor,coalesce(v_form.sku,''),btrim(v_form.name),v_form.supplier,v_form.supplier_id,
    v_form.brand,v_form.model,v_form.attributes,v_form.unit,v_form.category,coalesce(v_form.demand_profile,'LOW'),
    v_form.demand_monthly_estimate,v_form.description,v_form.technical_notes,coalesce(v_form.structured_attributes,'{}'::jsonb),
    v_form.weight,coalesce(v_form.weight_unit,'kg'),v_form.length,v_form.width,v_form.height,coalesce(v_form.dimension_unit,'cm'),true)
  returning * into v_item;

  for v_alias in select jsonb_array_elements_text(p_aliases) loop
    if nullif(btrim(v_alias),'') is null then raise exception 'Alias vacío' using errcode='22023'; end if;
    insert into public.item_aliases(company_id,item_id,alias,is_supplier_code,created_by)
    values(p_company_id,v_id,lower(btrim(v_alias)),false,v_actor);
  end loop;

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
    insert into public.stock_movements(company_id,item_id,type,quantity,created_by,reference)
    values(p_company_id,v_id,'IN',p_initial_stock,v_actor,'Stock inicial desde alta integral');
  end if;
  return v_item;
end;
$$;

revoke all on function public.create_item_complete(uuid,uuid,jsonb,numeric,numeric,jsonb,jsonb) from public, anon;
grant execute on function public.create_item_complete(uuid,uuid,jsonb,numeric,numeric,jsonb,jsonb) to authenticated;
comment on function public.create_item_complete(uuid,uuid,jsonb,numeric,numeric,jsonb,jsonb) is
  'Alta atómica e idempotente de ficha, alias, costo, precios particulares y entrada de stock; el resultado no informa costos ni precios.';
notify pgrst,'reload schema';
commit;
