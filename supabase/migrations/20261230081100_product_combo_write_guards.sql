-- Combos are operational catalog templates; document editors may read active
-- templates but only stock editors can change their composition.
drop policy if exists "product_combos_select_company_member" on public.product_combos;
drop policy if exists "product_combos_insert_company_member" on public.product_combos;
drop policy if exists "product_combos_update_company_member" on public.product_combos;
drop policy if exists "product_combos_delete_company_member" on public.product_combos;
drop policy if exists "product_combo_lines_select_company_member" on public.product_combo_lines;
drop policy if exists "product_combo_lines_insert_company_member" on public.product_combo_lines;
drop policy if exists "product_combo_lines_update_company_member" on public.product_combo_lines;
drop policy if exists "product_combo_lines_delete_company_member" on public.product_combo_lines;

create policy "product_combos_select_authorized"
on public.product_combos for select to authenticated
using (
  public.has_company_permission(auth.uid(), company_id, 'stock.view')
  or (is_active and (
    public.has_company_permission(auth.uid(), company_id, 'documents.view')
    or public.has_company_permission(auth.uid(), company_id, 'documents.create')
    or public.has_company_permission(auth.uid(), company_id, 'documents.edit')
  ))
);

-- Parent SELECT policy determines the visible company/active status.
create policy "product_combo_lines_select_authorized"
on public.product_combo_lines for select to authenticated
using (exists (select 1 from public.product_combos c where c.id = combo_id));

-- All changes must pass the RPC guards. Do not expose unversioned
-- header/line writes (or the historical unsafe replace-all RPC).
revoke insert, update, delete on public.product_combos, public.product_combo_lines from public, anon, authenticated;
revoke execute on function public.upsert_product_combo_with_lines(uuid, uuid, text, text, boolean, jsonb) from public, anon, authenticated;

create or replace function public.upsert_product_combo_with_lines_v2(
  p_company_id uuid,
  p_combo_id uuid,
  p_name text,
  p_description text,
  p_is_active boolean,
  p_lines jsonb,
  p_expected_updated_at timestamptz,
  p_expected_line_ids uuid[]
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_combo public.product_combos%rowtype;
  v_combo_id uuid;
  v_line jsonb;
  v_item_id uuid;
  v_quantity numeric;
  v_notes text;
  v_seen_items uuid[] := '{}'::uuid[];
  v_actual_line_ids uuid[];
  v_index integer := 0;
begin
  if v_actor is null
     or not coalesce(public.has_company_permission(v_actor,p_company_id,'stock.view'),false)
     or not coalesce(public.has_company_permission(v_actor,p_company_id,'stock.edit'),false) then
    raise exception 'No tenés permiso para guardar combos en esta empresa' using errcode='42501';
  end if;
  if p_name is null or btrim(p_name) = '' then raise exception 'El combo necesita un nombre'; end if;
  if p_is_active is null then raise exception 'El combo necesita un estado'; end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then raise exception 'Las líneas deben ser una lista'; end if;
  if jsonb_array_length(p_lines) = 0 then raise exception 'El combo necesita al menos un producto'; end if;

  if p_combo_id is null then
    if p_expected_updated_at is not null or coalesce(cardinality(p_expected_line_ids),0) <> 0 then
      raise exception 'No se puede crear un combo con una versión existente';
    end if;
    insert into public.product_combos(company_id,name,description,is_active,created_by)
      values(p_company_id,btrim(p_name),nullif(btrim(p_description),''),p_is_active,v_actor)
      returning id into v_combo_id;
  else
    -- Serialize saves and status actions for this combo.
    select * into v_combo from public.product_combos where id=p_combo_id and company_id=p_company_id for update;
    if not found then raise exception 'El combo no existe o no pertenece a la empresa' using errcode='42501'; end if;
    select coalesce(array_agg(id order by id),'{}'::uuid[]) into v_actual_line_ids
      from public.product_combo_lines where combo_id=p_combo_id;
    if p_expected_updated_at is null or p_expected_updated_at is distinct from v_combo.updated_at
       or p_expected_line_ids is null
       or v_actual_line_ids is distinct from array(select unnest(p_expected_line_ids) order by 1) then
      raise exception 'El combo cambió o sus productos no se cargaron completos. Volvé a cargarlo antes de guardar.' using errcode='40001';
    end if;
    v_combo_id := v_combo.id;
    update public.product_combos set name=btrim(p_name),description=nullif(btrim(p_description),''),
      is_active=p_is_active,updated_at=greatest(clock_timestamp(),v_combo.updated_at + interval '1 microsecond')
      where id=v_combo_id;
  end if;

  -- Retain line IDs and notes for existing products; delete only products
  -- explicitly removed from the version-checked editor snapshot.
  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_index := v_index+1;
    v_item_id := nullif(btrim(v_line->>'item_id'),'')::uuid;
    v_quantity := nullif(btrim(v_line->>'quantity'),'')::numeric;
    v_notes := nullif(btrim(v_line->>'notes'),'');
    if v_item_id is null then raise exception 'Cada línea necesita un producto válido'; end if;
    if v_quantity is null or v_quantity <= 0 or v_quantity::text in ('NaN','Infinity','-Infinity') then
      raise exception 'La cantidad de cada línea debe ser finita y mayor a cero';
    end if;
    if v_item_id=any(v_seen_items) then raise exception 'No se puede repetir el mismo producto dentro del combo'; end if;
    if not exists(select 1 from public.items i where i.id=v_item_id and i.company_id=p_company_id) then
      raise exception 'No se puede usar un producto inexistente o de otra empresa' using errcode='42501';
    end if;
    -- Existing inactive items are historical components; retain them until
    -- deliberately replaced or removed; do not introduce inactive items.
    if not exists(select 1 from public.items i where i.id=v_item_id and i.company_id=p_company_id and i.is_active)
       and not exists(select 1 from public.product_combo_lines l where l.combo_id=v_combo_id and l.item_id=v_item_id) then
      raise exception 'No se puede agregar un producto inactivo';
    end if;
    insert into public.product_combo_lines(combo_id,item_id,quantity,line_order,notes)
      values(v_combo_id,v_item_id,v_quantity,v_index,v_notes)
      on conflict(combo_id,item_id) do update set quantity=excluded.quantity,line_order=excluded.line_order,notes=excluded.notes;
    v_seen_items := array_append(v_seen_items,v_item_id);
  end loop;
  delete from public.product_combo_lines where combo_id=v_combo_id and not(item_id=any(v_seen_items));
  return v_combo_id;
end;
$$;

revoke all on function public.upsert_product_combo_with_lines_v2(uuid,uuid,text,text,boolean,jsonb,timestamptz,uuid[]) from public, anon;
grant execute on function public.upsert_product_combo_with_lines_v2(uuid,uuid,text,text,boolean,jsonb,timestamptz,uuid[]) to authenticated;

create or replace function public.set_product_combo_active_v2(
  p_company_id uuid, p_combo_id uuid, p_is_active boolean, p_expected_updated_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_combo public.product_combos%rowtype;
begin
  if v_actor is null
     or not coalesce(public.has_company_permission(v_actor,p_company_id,'stock.view'),false)
     or not coalesce(public.has_company_permission(v_actor,p_company_id,'stock.edit'),false) then
    raise exception 'No tenés permiso para cambiar el estado de combos' using errcode='42501';
  end if;
  select * into v_combo from public.product_combos where id=p_combo_id and company_id=p_company_id for update;
  if not found then raise exception 'El combo no existe o no pertenece a la empresa' using errcode='42501'; end if;
  if p_is_active is null or p_expected_updated_at is null or p_expected_updated_at is distinct from v_combo.updated_at then
    raise exception 'El combo cambió. Volvé a cargarlo antes de cambiar el estado.' using errcode='40001';
  end if;
  if v_combo.is_active is distinct from p_is_active then
    update public.product_combos set is_active=p_is_active,
      updated_at=greatest(clock_timestamp(),v_combo.updated_at + interval '1 microsecond') where id=v_combo.id;
  end if;
  return v_combo.id;
end;
$$;

revoke all on function public.set_product_combo_active_v2(uuid,uuid,boolean,timestamptz) from public, anon;
grant execute on function public.set_product_combo_active_v2(uuid,uuid,boolean,timestamptz) to authenticated;


-- One PostgreSQL statement provides a consistent version of all headers
-- and lines, outside PostgREST row response limits. Document selection can
-- never silently expand only the first page of a combo.
create or replace function public.get_product_combo_catalog_v2(
  p_company_id uuid, p_include_inactive boolean
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_result jsonb;
begin
  if v_actor is null or not (
    coalesce(public.has_company_permission(v_actor,p_company_id,'stock.view'),false)
    or (p_include_inactive is false and (
      coalesce(public.has_company_permission(v_actor,p_company_id,'documents.view'),false)
      or coalesce(public.has_company_permission(v_actor,p_company_id,'documents.create'),false)
      or coalesce(public.has_company_permission(v_actor,p_company_id,'documents.edit'),false)
    ))
  ) then
    raise exception 'No tenés permiso para consultar combos' using errcode='42501';
  end if;
  with headers as materialized (
    select id, company_id, name, description, is_active, created_at, updated_at, created_by
    from public.product_combos
    where company_id=p_company_id and (p_include_inactive is true or is_active)
  ), lines as materialized (
    select l.id,l.combo_id,l.item_id,l.quantity,l.line_order,l.notes,l.created_at
    from public.product_combo_lines l join headers h on h.id=l.combo_id
  )
  select jsonb_build_object(
    'combos',coalesce((select jsonb_agg(to_jsonb(h) order by h.is_active desc,h.name,h.id) from headers h),'[]'::jsonb),
    'lines',coalesce((select jsonb_agg(to_jsonb(l) order by l.combo_id,l.line_order,l.id) from lines l),'[]'::jsonb),
    'comboCount',(select count(*) from headers),
    'lineCount',(select count(*) from lines)
  ) into v_result;
  return v_result;
end;
$$;

revoke all on function public.get_product_combo_catalog_v2(uuid,boolean) from public, anon;
grant execute on function public.get_product_combo_catalog_v2(uuid,boolean) to authenticated;
