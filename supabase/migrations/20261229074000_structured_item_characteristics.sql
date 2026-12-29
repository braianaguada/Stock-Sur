-- Canonical characteristics are opt-in. NULL = legacy; [] = reviewed empty.
-- Never rewrite descriptions, supplier data, units, SKU, cost, stock or document snapshots.
begin;
alter table public.items add column characteristics_v2 jsonb;
alter table public.items add column legacy_name_before_normalization text;

create function public.valid_item_characteristics_v2(p_rows jsonb)
returns boolean language plpgsql immutable set search_path=pg_catalog,public as $$
declare e jsonb; k text; seen text[]:='{}'; n numeric;
begin
 if p_rows is null then return true; end if;
 if jsonb_typeof(p_rows)<>'array' then return false;end if;
 if jsonb_array_length(p_rows)>32 then return false;end if;
 for e in select value from jsonb_array_elements(p_rows) loop
  if jsonb_typeof(e)<>'object' then return false; end if;
  if not (e ?& array['key','label','value','unit','commercial','order'])
    or exists(select 1 from jsonb_object_keys(e) x where x not in ('key','label','value','unit','commercial','order'))
    or jsonb_typeof(e->'key')<>'string' or jsonb_typeof(e->'label')<>'string' or jsonb_typeof(e->'value')<>'string'
    or jsonb_typeof(e->'unit') not in ('string','null') or jsonb_typeof(e->'commercial')<>'boolean'
    or jsonb_typeof(e->'order')<>'number' then return false; end if;
  k:=e->>'key'; n:=(e->>'order')::numeric;
  if k !~ '^[a-z][a-z0-9_]{0,47}$' or k=any(seen)
    or length(e->>'label') not between 1 and 80 or btrim(e->>'label')=''
    or length(e->>'value') not between 1 and 180 or btrim(e->>'value')=''
    or (e->>'unit' is not null and (length(e->>'unit') not between 1 and 32 or btrim(e->>'unit')=''))
    or n<0 or n>999 or trunc(n)<>n then return false; end if;
  seen:=array_append(seen,k);
 end loop;
 return true;
exception when invalid_text_representation or numeric_value_out_of_range then return false;
end $$;
revoke all on function public.valid_item_characteristics_v2(jsonb) from public,anon;
grant execute on function public.valid_item_characteristics_v2(jsonb) to authenticated;
alter table public.items add constraint items_characteristics_v2_valid check(public.valid_item_characteristics_v2(characteristics_v2));

-- Only commercial characteristics are included in shared search and formatted documents.
create function public.item_characteristics_search_text(p_rows jsonb)
returns text language sql immutable parallel safe set search_path=pg_catalog,public as $$
 select coalesce(string_agg(concat_ws(' ',e->>'label',e->>'value',e->>'unit'),' ' order by (e->>'order')::int,e->>'key'),'')
 from jsonb_array_elements(case when jsonb_typeof(p_rows)='array' then p_rows else '[]'::jsonb end) e
 where e->>'commercial'='true'
$$;
revoke all on function public.item_characteristics_search_text(jsonb) from public,anon;
grant execute on function public.item_characteristics_search_text(jsonb) to authenticated;

create table public.item_normalization_operations (
 company_id uuid not null references public.companies(id) on delete cascade,
 actor_id uuid not null references auth.users(id),
 operation_id uuid not null, request jsonb not null, result jsonb,
 created_at timestamptz not null default now(),primary key(company_id,actor_id,operation_id)
);
create table public.item_normalization_events (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null references public.companies(id) on delete cascade,
 item_id uuid not null, actor_id uuid not null references auth.users(id),
 operation_id uuid, created_at timestamptz not null default clock_timestamp(),
 before_name text not null, before_characteristics jsonb, before_legacy_name text,
 after_name text not null, after_characteristics jsonb, after_legacy_name text,
 before_updated_at timestamptz not null, after_updated_at timestamptz not null,
 reverts_event_id uuid unique references public.item_normalization_events(id)
);
create index item_normalization_events_by_company on public.item_normalization_events(company_id,created_at desc,id desc);
alter table public.item_normalization_operations enable row level security;
alter table public.item_normalization_events enable row level security;
revoke all on public.item_normalization_operations,public.item_normalization_events from public,anon,authenticated;

create function public.list_item_normalization_candidates(p_company_id uuid,p_search text default '',p_page integer default 1,p_page_size integer default 30)
returns jsonb language plpgsql stable security invoker set search_path=pg_catalog,public as $$
declare result jsonb;
begin
 if auth.uid() is null or not coalesce(public.is_company_member(auth.uid(),p_company_id),false)
  or not coalesce(public.has_company_permission(auth.uid(),p_company_id,'stock.view'),false)
  or not coalesce(public.is_company_operable(p_company_id),false) then raise exception 'Sin acceso al catálogo' using errcode='42501'; end if;
 if p_page is null or p_page<1 or p_page_size is null or p_page_size not between 1 and 100 then raise exception 'Página inválida' using errcode='22023';end if;
 with matches as materialized (
  select i.id,i.sku,i.name,i.attributes,i.structured_attributes,i.category,i.characteristics_v2,i.updated_at
  from public.items i where i.company_id=p_company_id and i.is_active
   and public.catalog_search_matches(coalesce(p_search,''),concat_ws(' ',i.sku,i.name,i.attributes,i.category,i.legacy_name_before_normalization,public.item_characteristics_search_text(i.characteristics_v2)))
 ), bounds as (select count(*) total,least(p_page::bigint,greatest(1::bigint,(count(*)+p_page_size-1)/p_page_size)) page from matches),
 visible as (select * from matches order by (characteristics_v2 is null) desc,name,id limit p_page_size offset ((select page from bounds)-1)*p_page_size)
 select jsonb_build_object('rows',coalesce((select jsonb_agg(to_jsonb(v) order by (v.characteristics_v2 is null) desc,v.name,v.id) from visible v),'[]'::jsonb),'total',total,'page',page)
 into result from bounds;return result;
end $$;
revoke all on function public.list_item_normalization_candidates(uuid,text,integer,integer) from public,anon;
grant execute on function public.list_item_normalization_candidates(uuid,text,integer,integer) to authenticated;

create function public.apply_reviewed_item_normalization(p_company_id uuid,p_operation_id uuid,p_rows jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare actor uuid:=auth.uid(); e record; old_item public.items%rowtype; new_item public.items%rowtype; receipt public.item_normalization_operations%rowtype;
  inserted integer; event_id uuid; result_items jsonb:='[]'::jsonb; v_result jsonb; n integer:=0;
begin
 if actor is null or not coalesce(public.is_company_member(actor,p_company_id),false)
  or not coalesce(public.has_company_permission(actor,p_company_id,'stock.view'),false)
  or not coalesce(public.has_company_permission(actor,p_company_id,'stock.edit'),false)
  or not coalesce(public.is_company_operable(p_company_id),false) then raise exception 'Sin permiso para normalizar ítems' using errcode='42501';end if;
 if p_operation_id is null or jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'Revisión inválida' using errcode='22023';end if;
 if jsonb_array_length(p_rows) not between 1 and 100 or octet_length(p_rows::text)>1000000 then raise exception 'Seleccioná entre 1 y 100 productos' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(p_rows) r where jsonb_typeof(r)<>'object' or
  not (r ?& array['item_id','expected_updated_at','name','characteristics_v2','accepted']) or
  r->'accepted' is distinct from 'true'::jsonb or jsonb_typeof(r->'item_id')<>'string' or
  jsonb_typeof(r->'name')<>'string' or jsonb_typeof(r->'expected_updated_at')<>'string' or
  length(r->>'name') not between 1 and 300 or btrim(r->>'name')='' or
  jsonb_typeof(r->'characteristics_v2') is distinct from 'array' or not public.valid_item_characteristics_v2(r->'characteristics_v2')
  or exists(select 1 from jsonb_object_keys(r) k where k not in ('item_id','expected_updated_at','name','characteristics_v2','accepted')))
  then raise exception 'Cada producto debe estar revisado y aceptado' using errcode='22023';end if;
 if (select count(distinct r->>'item_id') from jsonb_array_elements(p_rows) r)<>jsonb_array_length(p_rows) then
  raise exception 'Productos repetidos' using errcode='22023';end if;
 insert into public.item_normalization_operations(company_id,actor_id,operation_id,request) values(p_company_id,actor,p_operation_id,p_rows)
 on conflict do nothing;
 get diagnostics inserted=row_count;
 if inserted=0 then
  select * into strict receipt from public.item_normalization_operations where company_id=p_company_id and actor_id=actor and operation_id=p_operation_id;
  if receipt.request is distinct from p_rows or receipt.result is null then raise exception 'El intento anterior no coincide' using errcode='22023';end if;
  return receipt.result;
 end if;
 -- Ordered locks keep independent batch writers consistent. Every row must still match the preview.
 for e in select (r->>'item_id')::uuid item_id,(r->>'expected_updated_at')::timestamptz expected,btrim(r->>'name') name,r->'characteristics_v2' characteristics
  from jsonb_array_elements(p_rows) r order by item_id
 loop
  select * into old_item from public.items where company_id=p_company_id and id=e.item_id and is_active for update;
  if not found then raise exception 'Producto no disponible' using errcode='P0002';end if;
  if old_item.updated_at is distinct from e.expected then raise exception 'El producto cambió desde la revisión. Volvé a consultar.' using errcode='40001';end if;
  if old_item.name=e.name and old_item.characteristics_v2 is not distinct from e.characteristics then continue; end if;
  update public.items set name=e.name,characteristics_v2=e.characteristics,
   legacy_name_before_normalization=case when old_item.name is distinct from e.name then coalesce(old_item.legacy_name_before_normalization,old_item.name) else old_item.legacy_name_before_normalization end
  where company_id=p_company_id and id=e.item_id returning * into strict new_item;
  insert into public.item_normalization_events(company_id,item_id,actor_id,operation_id,
   before_name,before_characteristics,before_legacy_name,after_name,after_characteristics,after_legacy_name,before_updated_at,after_updated_at)
  values(p_company_id,e.item_id,actor,p_operation_id,old_item.name,old_item.characteristics_v2,old_item.legacy_name_before_normalization,
   new_item.name,new_item.characteristics_v2,new_item.legacy_name_before_normalization,old_item.updated_at,new_item.updated_at) returning id into event_id;
  result_items:=result_items||jsonb_build_array(jsonb_build_object('item_id',e.item_id,'event_id',event_id,'updated_at',new_item.updated_at));n:=n+1;
 end loop;
 v_result:=jsonb_build_object('operation_id',p_operation_id,'applied',n,'items',result_items);
 update public.item_normalization_operations set result=v_result
 where company_id=p_company_id and actor_id=actor and operation_id=p_operation_id;
 return v_result;
end $$;
revoke all on function public.apply_reviewed_item_normalization(uuid,uuid,jsonb) from public,anon;
grant execute on function public.apply_reviewed_item_normalization(uuid,uuid,jsonb) to authenticated;

create function public.list_item_normalization_events(p_company_id uuid,p_page integer default 1,p_page_size integer default 30)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare result jsonb;
begin
 if auth.uid() is null or not coalesce(public.is_company_member(auth.uid(),p_company_id),false)
  or not coalesce(public.has_company_permission(auth.uid(),p_company_id,'stock.view'),false)
  or not coalesce(public.has_company_permission(auth.uid(),p_company_id,'stock.edit'),false)
  or not coalesce(public.is_company_operable(p_company_id),false) then raise exception 'Sin permiso para consultar normalizaciones' using errcode='42501';end if;
 if p_page is null or p_page<1 or p_page_size is null or p_page_size not between 1 and 100 then raise exception 'Página inválida' using errcode='22023';end if;
 with matches as materialized (
  select e.id,e.item_id,e.created_at,e.before_name,e.after_name,e.before_characteristics,e.after_characteristics,e.after_updated_at,
   e.reverts_event_id,exists(select 1 from public.item_normalization_events r where r.company_id=e.company_id and r.reverts_event_id=e.id) as reverted
  from public.item_normalization_events e where e.company_id=p_company_id
 ), bounds as (select count(*) total,least(p_page::bigint,greatest(1::bigint,(count(*)+p_page_size-1)/p_page_size)) page from matches),
 visible as (select * from matches order by created_at desc,id desc limit p_page_size offset ((select page from bounds)-1)*p_page_size)
 select jsonb_build_object('rows',coalesce((select jsonb_agg(to_jsonb(v) order by created_at desc,id desc) from visible v),'[]'::jsonb),'total',total,'page',page)
 into result from bounds;return result;
end $$;
revoke all on function public.list_item_normalization_events(uuid,integer,integer) from public,anon;
grant execute on function public.list_item_normalization_events(uuid,integer,integer) to authenticated;

create function public.revert_item_normalization(p_company_id uuid,p_event_id uuid,p_expected_updated_at timestamptz)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare actor uuid:=auth.uid(); e public.item_normalization_events%rowtype; current_item public.items%rowtype; restored public.items%rowtype; rev_id uuid;
begin
 if actor is null or not coalesce(public.is_company_member(actor,p_company_id),false)
  or not coalesce(public.has_company_permission(actor,p_company_id,'stock.view'),false)
  or not coalesce(public.has_company_permission(actor,p_company_id,'stock.edit'),false)
  or not coalesce(public.is_company_operable(p_company_id),false) then raise exception 'Sin permiso para revertir normalizaciones' using errcode='42501';end if;
 select * into e from public.item_normalization_events where company_id=p_company_id and id=p_event_id and reverts_event_id is null for update;
 if not found then raise exception 'Normalización no disponible' using errcode='P0002';end if;
 if exists(select 1 from public.item_normalization_events r where r.company_id=p_company_id and r.reverts_event_id=e.id) then raise exception 'La normalización ya fue revertida' using errcode='22023';end if;
 select * into current_item from public.items where company_id=p_company_id and id=e.item_id and is_active for update;
 if not found or p_expected_updated_at is distinct from e.after_updated_at or current_item.updated_at is distinct from e.after_updated_at
  or current_item.name is distinct from e.after_name or current_item.characteristics_v2 is distinct from e.after_characteristics
 then raise exception 'El producto tuvo cambios posteriores. No se sobrescribieron.' using errcode='40001';end if;
 update public.items set name=e.before_name,characteristics_v2=e.before_characteristics,legacy_name_before_normalization=e.before_legacy_name
 where company_id=p_company_id and id=e.item_id returning * into strict restored;
 insert into public.item_normalization_events(company_id,item_id,actor_id,
  before_name,before_characteristics,before_legacy_name,after_name,after_characteristics,after_legacy_name,before_updated_at,after_updated_at,reverts_event_id)
 values(p_company_id,e.item_id,actor,current_item.name,current_item.characteristics_v2,current_item.legacy_name_before_normalization,
  restored.name,restored.characteristics_v2,restored.legacy_name_before_normalization,current_item.updated_at,restored.updated_at,e.id) returning id into rev_id;
 return jsonb_build_object('item_id',e.item_id,'event_id',rev_id,'updated_at',restored.updated_at,'reverted_event_id',e.id);
end $$;
revoke all on function public.revert_item_normalization(uuid,uuid,timestamptz) from public,anon;
grant execute on function public.revert_item_normalization(uuid,uuid,timestamptz) to authenticated;


-- Extend existing RPCs without touching the stable signatures or pricing calculations.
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
    insert into public.stock_movements(company_id,item_id,type,quantity,created_by,reference)
    values(p_company_id,v_id,'IN',p_initial_stock,v_actor,'Stock inicial desde alta integral');
  end if;
  return v_item;
end;
$$;

create or replace function public.list_items_page(
  p_company_id uuid, p_search text default '', p_status text default 'active',
  p_category text default 'all', p_supplier text default 'all', p_stock text default 'all',
  p_sort text default 'name', p_direction text default 'asc',
  p_page integer default 1, p_page_size integer default 10
)
returns jsonb language plpgsql stable security invoker set search_path = public, pg_temp
as $$
declare v_result jsonb;
begin
  if auth.uid() is null or not public.is_company_member(auth.uid(), p_company_id)
    or not exists(select 1 from public.companies where id = p_company_id and status = 'ACTIVE') then
    raise exception 'Sin acceso al catálogo de esta empresa' using errcode = '42501';
  end if;
  if p_page is null or p_page < 1 or p_page_size is null or p_page_size not between 1 and 200
    or p_status not in ('active','inactive','all') or p_stock not in ('all','in_stock','no_stock')
    or p_sort not in ('sku','name','supplier','brand','model','attributes','category','is_active','created_at','stock')
    or p_direction not in ('asc','desc') then
    raise exception 'Página o filtros de ítems inválidos' using errcode = '22023';
  end if;
  with stock as materialized (
    select sm.item_id, sum(public.stock_quantity_delta(sm.type::text, sm.quantity)) as stock
    from public.stock_movements sm where sm.company_id = p_company_id group by sm.item_id
  ), catalog as materialized (
    select i.id,i.sku,i.name,i.supplier,i.brand,i.model,i.attributes,i.unit,i.category,
      i.demand_profile,i.demand_monthly_estimate,i.is_active,i.created_at,i.updated_at,i.characteristics_v2,i.legacy_name_before_normalization,coalesce(s.stock,0) as stock
    from public.items i left join stock s on s.item_id = i.id where i.company_id = p_company_id
  ), filtered as materialized (
    select c.* from catalog c
    where (p_status = 'all' or c.is_active = (p_status = 'active'))
      and (p_category = 'all' or c.category = p_category)
      and (p_supplier = 'all' or c.supplier = p_supplier)
      and (p_stock = 'all' or (p_stock = 'in_stock' and c.stock > 0) or (p_stock = 'no_stock' and c.stock <= 0))
      and public.catalog_search_matches(p_search, concat_ws(' ',c.sku,c.name,c.supplier,
        c.brand,c.model,c.attributes,c.category,c.unit,c.legacy_name_before_normalization,public.item_characteristics_search_text(c.characteristics_v2),
        (select string_agg(a.alias,' ') from public.item_aliases a
          where a.company_id = p_company_id and a.item_id = c.id)))
  ), paging as (
    select count(*) as total, least(p_page::bigint,greatest(1::bigint,(count(*) + p_page_size - 1)/p_page_size)) as page
    from filtered
  ), visible as materialized (
    select f.* from filtered f
    order by
      case when p_sort = 'stock' and p_direction = 'asc' then stock end asc nulls last,
      case when p_sort = 'stock' and p_direction = 'desc' then stock end desc nulls last,
      case when p_direction = 'asc' and p_sort <> 'stock' then
        case p_sort when 'is_active' then is_active::text when 'created_at' then created_at::text
        else public.normalize_document_search(to_jsonb(f)->>p_sort) end end asc nulls last,
      case when p_direction = 'desc' and p_sort <> 'stock' then
        case p_sort when 'is_active' then is_active::text when 'created_at' then created_at::text
        else public.normalize_document_search(to_jsonb(f)->>p_sort) end end desc nulls last,
      name,id
    limit p_page_size offset ((select page from paging)-1)*p_page_size
  ), page_rows as (
    select v.*, row_number() over () as page_position from visible v
  )
  select jsonb_build_object('total',p.total,'page',p.page,
    'items',coalesce((select jsonb_agg((to_jsonb(v) - 'page_position' - 'legacy_name_before_normalization') || jsonb_build_object(
      'supplier_id',details.supplier_id,'description',details.description,'technical_notes',details.technical_notes,
      'structured_attributes',details.structured_attributes,'weight',details.weight,'weight_unit',details.weight_unit,
      'length',details.length,'width',details.width,'height',details.height,'dimension_unit',details.dimension_unit,
      'base_cost',pb.base_cost,'main_price_original',price.calculated_price,'main_price_list_name',price.name,
      'main_price_override',price.final_price_override,'main_price_manual_enabled',price.manual_price_enabled,
      'main_price_freight_pct',price.flete_pct,'main_price_tax_pct',price.impuesto_pct,
      'main_price_pending',price.needs_recalculation) order by v.page_position)
      from page_rows v join public.items details on details.company_id=p_company_id and details.id=v.id left join public.item_pricing_base pb on pb.company_id = p_company_id and pb.item_id = v.id
      left join lateral (
        select pi.calculated_price,pi.final_price_override,pi.manual_price_enabled,pi.needs_recalculation,pl.name,pl.flete_pct,pl.impuesto_pct
        from public.price_list_items pi
        join public.price_lists pl on pl.id = pi.price_list_id and pl.company_id = p_company_id
        where pi.company_id = p_company_id and pi.item_id = v.id and pi.is_active
        order by (lower(btrim(pl.name)) = 'consumidor final') desc, (pl.status = 'UPDATED') desc,pl.name,pl.id limit 1
      ) price on true),'[]'::jsonb),
    'stats',(select jsonb_build_object('total',count(*),'active',count(*) filter(where is_active),
      'inStock',count(*) filter(where is_active and stock > 0),'noStock',count(*) filter(where is_active and stock <= 0)) from catalog),
    'categories',coalesce((select jsonb_agg(category order by category) from
      (select distinct category from catalog where category is not null) c),'[]'::jsonb),
    'suppliers',coalesce((select jsonb_agg(supplier order by supplier) from
      (select distinct supplier from catalog where supplier is not null) s),'[]'::jsonb))
  into v_result from paging p;
  return v_result;
end;
$$;

create or replace function public.search_items(
  p_company_id uuid,
  p_query text,
  p_limit integer default 20
)
returns table (
  id uuid,
  name text,
  sku text,
  unit text,
  supplier text,
  brand text,
  model text,
  attributes text,
  category text
)
language sql
stable
security invoker
set search_path = public
as $$
  with query_data as (
    select
      public.normalize_item_search_text(p_query) as phrase,
      regexp_split_to_array(public.normalize_item_search_text(p_query), '\s+') as tokens
  )
  select
    i.id,
    i.name,
    i.sku,
    i.unit,
    i.supplier,
    i.brand,
    i.model,
    i.attributes,
    i.category
  from public.items i
  cross join query_data q
  where i.company_id = p_company_id
    and i.is_active = true
    and q.phrase <> ''
    and not exists (
      select 1
      from unnest(q.tokens) token
      where token <> ''
        and (i.search_text || ' ' || public.normalize_item_search_text(coalesce(i.legacy_name_before_normalization,'') || ' ' || public.item_characteristics_search_text(i.characteristics_v2))) not like '%' || token || '%'
        and not exists (
          select 1
          from public.item_aliases ia
          where ia.company_id = i.company_id
            and ia.item_id = i.id
            and ia.search_text like '%' || token || '%'
        )
    )
  order by
    case
      when public.normalize_item_search_text(i.sku) = q.phrase then 0
      when public.normalize_item_search_text(i.name) = q.phrase then 1
      when public.normalize_item_search_text(i.sku) like q.phrase || '%' then 2
      when public.normalize_item_search_text(i.name) like q.phrase || '%' then 3
      when (i.search_text || ' ' || public.normalize_item_search_text(coalesce(i.legacy_name_before_normalization,'') || ' ' || public.item_characteristics_search_text(i.characteristics_v2))) like '%' || q.phrase || '%' then 4
      else 5
    end,
    i.name
  limit greatest(1, least(coalesce(p_limit, 20), 100));
$$;

create or replace function public.search_items_v2(
  p_company_id uuid,
  p_query text,
  p_limit integer default 20
)
returns table (
  id uuid,
  name text,
  sku text,
  unit text,
  supplier text,
  brand text,
  model text,
  attributes text,
  category text,
  characteristics_v2 jsonb
)
language sql
stable
security invoker
set search_path = public
as $$
  with query_data as (
    select
      public.normalize_item_search_text(p_query) as phrase,
      regexp_split_to_array(public.normalize_item_search_text(p_query), '\s+') as tokens
  )
  select
    i.id,
    i.name,
    i.sku,
    i.unit,
    i.supplier,
    i.brand,
    i.model,
    i.attributes,
    i.category,i.characteristics_v2
  from public.items i
  cross join query_data q
  where i.company_id = p_company_id
    and i.is_active = true
    and q.phrase <> ''
    and not exists (
      select 1
      from unnest(q.tokens) token
      where token <> ''
        and (i.search_text || ' ' || public.normalize_item_search_text(coalesce(i.legacy_name_before_normalization,'') || ' ' || public.item_characteristics_search_text(i.characteristics_v2))) not like '%' || token || '%'
        and not exists (
          select 1
          from public.item_aliases ia
          where ia.company_id = i.company_id
            and ia.item_id = i.id
            and ia.search_text like '%' || token || '%'
        )
    )
  order by
    case
      when public.normalize_item_search_text(i.sku) = q.phrase then 0
      when public.normalize_item_search_text(i.name) = q.phrase then 1
      when public.normalize_item_search_text(i.sku) like q.phrase || '%' then 2
      when public.normalize_item_search_text(i.name) like q.phrase || '%' then 3
      when (i.search_text || ' ' || public.normalize_item_search_text(coalesce(i.legacy_name_before_normalization,'') || ' ' || public.item_characteristics_search_text(i.characteristics_v2))) like '%' || q.phrase || '%' then 4
      else 5
    end,
    i.name
  limit greatest(1, least(coalesce(p_limit, 20), 100));
$$;

create or replace function public.list_pricing_items_page(
 p_company_id uuid,p_list_id uuid default null,p_search text default '',p_page integer default 1,
 p_page_size integer default 10,p_stock_filter text default 'all'
) returns jsonb language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare result jsonb;
begin
 if auth.uid() is null or not public.is_company_member(auth.uid(),p_company_id)
  or not exists(select 1 from public.companies where id=p_company_id and status='ACTIVE') then
  raise exception 'Sin acceso a los precios de esta empresa' using errcode='42501';
 end if;
 if p_page is null or p_page<1 or p_page_size is null or p_page_size<1 or p_page_size>200
  or p_stock_filter is null or p_stock_filter not in ('all','in_stock','no_stock') then
  raise exception 'Paginacion o filtro invalido' using errcode='22023';
 end if;
 if p_list_id is not null and not exists(select 1 from public.price_lists where company_id=p_company_id and id=p_list_id) then
  raise exception 'La lista no pertenece a la empresa activa' using errcode='42501';
 end if;
 with matches as materialized (
  select i.id from public.items i where i.company_id=p_company_id and i.is_active
   and (btrim(coalesce(p_search,''))='' or public.catalog_search_matches(p_search,concat_ws(' ',i.id,i.sku,i.name,i.attributes,i.brand,i.model,i.category,i.unit,i.legacy_name_before_normalization,public.item_characteristics_search_text(i.characteristics_v2),
    (select string_agg(a.alias,' ') from public.item_aliases a where a.company_id=p_company_id and a.item_id=i.id))))
   and (p_stock_filter='all' or case when p_stock_filter='in_stock' then
    coalesce((select sum(public.stock_quantity_delta(s.type::text,s.quantity)) from public.stock_movements s where s.company_id=p_company_id and s.item_id=i.id),0)>0
    else coalesce((select sum(public.stock_quantity_delta(s.type::text,s.quantity)) from public.stock_movements s where s.company_id=p_company_id and s.item_id=i.id),0)<=0 end)
 ), totals as (select count(*) as total from matches), bounds as (
  select total,greatest(1,ceil(total::numeric/p_page_size)::integer) as pages from totals
 ), visible as materialized (
  select i.id,i.sku,i.name,i.attributes,i.brand,i.model,i.category,i.unit,i.characteristics_v2 from matches m join public.items i on i.id=m.id and i.company_id=p_company_id order by i.name,i.id
  limit p_page_size offset ((select least(p_page,pages) from bounds)::bigint-1)*p_page_size
 ), rows as (
  select i.id as item_id,i.sku,i.name,i.attributes,i.brand,i.model,i.category,i.unit,i.characteristics_v2,
   coalesce(b.base_cost,0) as base_cost,h.previous_base_cost,
   case when h.previous_base_cost>0 then (coalesce(b.base_cost,0)-h.previous_base_cost)/h.previous_base_cost*100 end as cost_variation_pct,
   b.updated_at,b.updated_by,coalesce(pi.calculated_price,0) as calculated_price,pi.final_price_override,
   coalesce(pi.manual_price_enabled,false) as manual_price_enabled,pi.manual_price_note,pi.manual_price_updated_at,pi.manual_price_updated_by,
   (p_list_id is not null and (coalesce(pi.needs_recalculation,true) or pi.base_cost is distinct from coalesce(b.base_cost,0) or row(pi.flete_pct,pi.utilidad_pct,pi.impuesto_pct) is distinct from row(l.flete_pct,l.utilidad_pct,l.impuesto_pct) or pi.calculated_price is distinct from public.compute_price_list_value(b.base_cost,l.flete_pct,l.utilidad_pct,l.impuesto_pct))) as needs_recalculation,pi.last_calculated_at,pi.last_calculated_by,
   coalesce(s.stock,0) as stock
  from visible i left join public.item_pricing_base b on b.company_id=p_company_id and b.item_id=i.id
  left join lateral (select previous_base_cost from public.item_pricing_base_history where company_id=p_company_id and item_id=i.id order by changed_at desc,id desc limit 1) h on true
  left join public.price_lists l on l.company_id=p_company_id and l.id=p_list_id left join public.price_list_items pi on pi.company_id=p_company_id and pi.price_list_id=p_list_id and pi.item_id=i.id and pi.is_active
  left join lateral (select sum(public.stock_quantity_delta(type::text,quantity)) as stock from public.stock_movements where company_id=p_company_id and item_id=i.id) s on true
 ) select jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(r) order by name,item_id) from rows r),'[]'::jsonb),
  'totalItems',total,'totalPages',pages,'page',least(p_page,pages)) into result from bounds;
 return result;
end $$;

create or replace function public.search_quick_prices(
  p_company_id uuid, p_price_list_id uuid, p_search text, p_page integer default 1
) returns jsonb language plpgsql stable security invoker set search_path = public, pg_temp
as $$
declare result jsonb;
begin
  if auth.uid() is null or not public.is_company_member(auth.uid(),p_company_id)
    or not exists(select 1 from public.companies where id = p_company_id and status = 'ACTIVE') then
    raise exception 'Sin acceso a los precios de esta empresa' using errcode = '42501';
  end if;
  if p_page is null or p_page < 1 then
    raise exception 'Pagina invalida' using errcode = '22023';
  end if;
  if not exists(select 1 from public.price_lists where company_id = p_company_id and id = p_price_list_id) then
    raise exception 'La lista no pertenece a la empresa activa' using errcode = '42501';
  end if;
  if btrim(coalesce(p_search,'')) = '' then
    return jsonb_build_object('items','[]'::jsonb,'hasMore',false);
  end if;
  with matches as materialized (
    select i.id as item_id,i.sku,i.name,i.attributes,i.brand,i.model,i.category,i.unit,i.characteristics_v2,
      null::numeric as previous_base_cost,pi.base_cost,null::numeric as cost_variation_pct,
      pi.calculated_price,pi.final_price_override,pi.manual_price_enabled,pi.manual_price_note,
      pi.manual_price_updated_at,pi.manual_price_updated_by,pi.needs_recalculation,
      pi.last_calculated_at,pi.last_calculated_by
    from public.price_list_items pi join public.items i on i.id = pi.item_id and i.company_id = p_company_id
    where pi.company_id = p_company_id and pi.price_list_id = p_price_list_id and pi.is_active and i.is_active
      and public.catalog_search_matches(p_search,concat_ws(' ',i.id,i.sku,i.name,i.attributes,i.brand,i.model,i.category,i.unit,i.legacy_name_before_normalization,public.item_characteristics_search_text(i.characteristics_v2),
        (select string_agg(a.alias,' ') from public.item_aliases a where a.company_id = p_company_id and a.item_id = i.id)))
    order by i.name,i.id limit 31 offset (p_page::bigint-1)*30
  ), visible as materialized (select * from matches order by name,item_id limit 30)
  select jsonb_build_object('hasMore',(select count(*) > 30 from matches),
    'items',coalesce((select jsonb_agg(to_jsonb(v) || jsonb_build_object('stock',coalesce(s.stock,0)) order by v.name,v.item_id)
      from visible v left join lateral (
        select sum(public.stock_quantity_delta(sm.type::text,sm.quantity)) as stock from public.stock_movements sm
        where sm.company_id = p_company_id and sm.item_id = v.item_id
      ) s on true),'[]'::jsonb)) into result;
  return result;
end $$;

create or replace function public.get_stock_overview(p_company_id uuid)
returns jsonb language plpgsql stable security invoker set search_path = public, pg_temp
as $$
declare result jsonb;
begin
  if auth.uid() is null or not public.is_company_member(auth.uid(), p_company_id)
    or not exists(select 1 from public.companies where id = p_company_id and status = 'ACTIVE') then
    raise exception 'Sin acceso al stock de esta empresa' using errcode = '42501';
  end if;
  with summary as materialized (select * from public.get_stock_summary(p_company_id)),
  demand as (
    select s.*, out_30d/30 as avg_daily_out_30d, out_90d/90 as avg_daily_out_90d,
      out_365d/365 as avg_daily_out_365d,
      greatest(out_365d/365, out_30d/30*0.5 + out_90d/90*0.3 + out_365d/365*0.2) as demand_daily,
      (select min(v) from unnest(array[
        (select v from unnest(s.out_month_buckets_12m) v order by v offset 3 limit 1),
        s.out_365d/12, s.out_90d/3]) v where v > 0) as low_monthly
    from summary s
  ), coverage as (
    select d.*, total/nullif(demand_daily,0) as days_of_cover,
      total/nullif(low_monthly,0) as months_of_cover_low_rotation from demand d
  )
  select coalesce(jsonb_agg((to_jsonb(c) - 'out_30d' - 'out_90d' - 'out_365d'
    - 'out_month_buckets_12m' - 'low_monthly') || jsonb_build_object(
      'item_characteristics_v2',i.characteristics_v2,'item_legacy_name',i.legacy_name_before_normalization,
      'low_rotation',c.demand_profile = 'LOW',
      'health',case when total <= 0 then 'RED'
        when c.demand_profile = 'LOW' then case when total <= 2 then 'YELLOW' else 'GREEN' end
        when days_of_cover < case when c.demand_profile = 'HIGH' then 15 else 10 end then 'RED'
        when days_of_cover < case when c.demand_profile = 'HIGH' then 30 else 20 end then 'YELLOW'
        else 'GREEN' end) order by item_name,item_id), '[]'::jsonb)
  into result from coverage c join public.items i on i.company_id=p_company_id and i.id=c.item_id;
  return result;
end $$;

create or replace function public.list_stock_movements_page(
  p_company_id uuid, p_search text default '', p_page integer default 1, p_page_size integer default 10
)
returns jsonb language plpgsql stable security invoker set search_path = public, pg_temp
as $$
declare result jsonb;
begin
  if auth.uid() is null or not public.is_company_member(auth.uid(), p_company_id)
    or not exists(select 1 from public.companies where id = p_company_id and status = 'ACTIVE') then
    raise exception 'Sin acceso a movimientos de esta empresa' using errcode = '42501';
  end if;
  if p_page is null or p_page < 1 or p_page_size is null or p_page_size not between 1 and 200 then
    raise exception 'Pagina de movimientos invalida' using errcode = '22023';
  end if;
  with filtered as materialized (
    select m.id,m.item_id,m.type,m.quantity,m.reference,m.created_by,m.created_at,
      coalesce(nullif(p.full_name,''),left(m.created_by::text,8),'Sistema') as created_by_name,
      jsonb_build_object('name',i.name,'sku',i.sku,'unit',i.unit,
        'brand',i.brand,'model',i.model,'attributes',i.attributes,'characteristics_v2',i.characteristics_v2) as items
    from public.stock_movements m
    join public.items i on i.id = m.item_id and i.company_id = m.company_id
    left join public.profiles p on p.user_id = m.created_by
    where m.company_id = p_company_id
      and public.catalog_search_matches(p_search,concat_ws(' ',m.reference,
        coalesce(nullif(p.full_name,''),left(m.created_by::text,8),'Sistema'),
        i.name,i.sku,i.brand,i.model,i.attributes,i.legacy_name_before_normalization,public.item_characteristics_search_text(i.characteristics_v2)))
  ), paging as (
    select count(*) as total,least(p_page::bigint,greatest(1::bigint,
      (count(*)+p_page_size-1)/p_page_size)) as page from filtered
  ), visible as (
    select * from filtered order by created_at desc,id desc
    limit p_page_size offset ((select page from paging)-1)*p_page_size
  )
  select jsonb_build_object('total',p.total,'page',p.page,
    'items',coalesce((select jsonb_agg(to_jsonb(v) order by created_at desc,id desc) from visible v),'[]'::jsonb))
  into result from paging p;
  return result;
end $$;
revoke all on function public.search_items_v2(uuid,text,integer) from public,anon;
grant execute on function public.search_items_v2(uuid,text,integer) to authenticated;
notify pgrst,'reload schema';
commit;
