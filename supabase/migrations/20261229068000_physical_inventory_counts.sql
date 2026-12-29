-- Inventory counts are documents of observation until explicit application.
-- Release only AFTER the FIFO/immutable trigger AND the #492 issuer wrapper:
-- that wrapper locks item rows before checking commercial stock availability.
begin;
do $$
begin
  if to_regprocedure('public._issue_document_fifo_legacy(uuid)') is null
     or not exists (select 1 from pg_trigger where tgrelid='public.stock_movements'::regclass
                     and tgname='stock_purchase_lots' and tgenabled in ('O','A'))
     or not exists (select 1 from pg_trigger where tgrelid='public.stock_movements'::regclass
                     and tgname='stock_movements_immutable' and tgenabled in ('O','A'))
  then raise exception 'Instalar/verificar primero las migraciones FIFO y de emisión de remitos segura'; end if;
end $$;

create table public.physical_inventory_counts (
  id uuid primary key,
  company_id uuid not null references public.companies(id),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  blind boolean not null,
  status text not null default 'DRAFT' check (status in ('DRAFT','APPLIED','CANCELLED')),
  revision integer not null default 0 check (revision >= 0),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  closed_by uuid references auth.users(id),
  closed_at timestamptz,
  reason text,
  unique(company_id,id),
  check ((status='DRAFT' and closed_by is null and closed_at is null and reason is null)
      or (status<>'DRAFT' and closed_by is not null and closed_at is not null and char_length(btrim(reason)) between 1 and 500))
);
create index physical_inventory_company_page_idx on public.physical_inventory_counts(company_id,created_at desc,id desc);

create table public.physical_inventory_lines (
  company_id uuid not null,
  count_id uuid not null,
  item_id uuid not null references public.items(id),
  item_name text not null,
  item_sku text not null,
  unit text not null,
  baseline_quantity numeric not null check (abs(baseline_quantity) < 'Infinity'::numeric),
  baseline_movement_count bigint not null check (baseline_movement_count>=0),
  counted_quantity numeric check (counted_quantity>=0 and counted_quantity<'Infinity'::numeric),
  counted_by uuid references auth.users(id),
  counted_at timestamptz,
  baseline_at timestamptz not null default clock_timestamp(),
  movement_id uuid unique references public.stock_movements(id),
  primary key(count_id,item_id),
  foreign key(company_id,count_id) references public.physical_inventory_counts(company_id,id),
  check ((counted_quantity is null and counted_by is null and counted_at is null)
      or (counted_quantity is not null and counted_by is not null and counted_at is not null))
);
alter table public.physical_inventory_counts enable row level security;
alter table public.physical_inventory_lines enable row level security;
-- No direct access: each read/write uses a fully checked company-scoped RPC.
revoke all on public.physical_inventory_counts,public.physical_inventory_lines from public,anon,authenticated;

create function public._physical_inventory_access(p_company_id uuid,p_edit boolean)
returns void language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  if auth.uid() is null or not coalesce(public.is_company_operable(p_company_id),false)
     or not coalesce(public.is_company_member(auth.uid(),p_company_id),false)
     or not coalesce(public.has_company_permission(auth.uid(),p_company_id,'stock.view'),false)
     or (p_edit and not coalesce(public.has_company_permission(auth.uid(),p_company_id,'stock.edit'),false))
  then raise exception 'Sin permiso para operar inventario físico en esta empresa' using errcode='42501'; end if;
  -- A repeatable-read snapshot could predate an item lock even without a row
  -- update (movement transactions lock items, not necessarily mutate them).
  -- PostgREST uses READ COMMITTED; other isolation levels fail closed.
  if p_edit and current_setting('transaction_isolation') <> 'read committed'
  then raise exception 'El conteo requiere una transacción READ COMMITTED' using errcode='25001'; end if;
end $$;

-- Immutable ledger count detects compensating movements even when net quantity is unchanged.
create function public._physical_inventory_snapshot(p_company_id uuid,p_item_id uuid)
returns table(quantity numeric,movement_count bigint) language sql stable security definer set search_path=public,pg_temp as $$
  select coalesce(sum(public.stock_quantity_delta(m.type::text,m.quantity)),0),count(*)
  from public.stock_movements m where m.company_id=p_company_id and m.item_id=p_item_id
$$;

create function public.list_physical_inventory_counts(p_company_id uuid,p_page integer default 1,p_page_size integer default 20)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare v_total bigint; v_page integer; v_rows jsonb;
begin
  perform public._physical_inventory_access(p_company_id,false);
  if p_page is null or p_page<1 or p_page_size is null or p_page_size not between 1 and 50
  then raise exception 'Paginación inválida' using errcode='22023'; end if;
  select count(*) into v_total from public.physical_inventory_counts where company_id=p_company_id;
  v_page:=least(p_page,greatest(1,ceil(v_total::numeric/p_page_size)::integer));
  select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at desc,q.id desc),'[]'::jsonb) into v_rows
  from (
    select c.id,c.title,c.blind,c.status,c.revision,c.created_at,c.updated_at,c.closed_at,
     (select count(*) from public.physical_inventory_lines l where l.count_id=c.id and l.company_id=c.company_id) as total,
     (select count(*) from public.physical_inventory_lines l where l.count_id=c.id and l.company_id=c.company_id and l.counted_quantity is not null) as counted
    from public.physical_inventory_counts c where c.company_id=p_company_id
    order by c.created_at desc,c.id desc offset (v_page-1)*p_page_size limit p_page_size
  ) q;
  return jsonb_build_object('items',v_rows,'total',v_total,'page',v_page);
end $$;

create function public.get_physical_inventory_count(p_company_id uuid,p_count_id uuid)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare v_c public.physical_inventory_counts%rowtype; v_lines jsonb;
begin
  perform public._physical_inventory_access(p_company_id,false);
  select * into v_c from public.physical_inventory_counts where id=p_count_id and company_id=p_company_id;
  if not found then raise exception 'Conteo no disponible' using errcode='42501'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
       'item_id',l.item_id,'item_name',l.item_name,'item_sku',l.item_sku,'unit',l.unit,
       'baseline_quantity',l.baseline_quantity::text,'counted_quantity',l.counted_quantity::text,
       'counted_at',l.counted_at,'baseline_at',l.baseline_at,'difference',(l.counted_quantity-l.baseline_quantity)::text,
       'stale',v_c.status='DRAFT' and (i.id is null or i.is_active is not true or i.unit is distinct from l.unit or i.sku is distinct from l.item_sku or i.name is distinct from l.item_name
                       or s.quantity is distinct from l.baseline_quantity or s.movement_count is distinct from l.baseline_movement_count),
       'item_available',coalesce(i.is_active,false),'movement_id',l.movement_id)
       order by l.item_name,l.item_id),'[]'::jsonb) into v_lines
  from public.physical_inventory_lines l
  left join public.items i on i.id=l.item_id and i.company_id=l.company_id
  cross join lateral public._physical_inventory_snapshot(l.company_id,l.item_id) s
  where l.count_id=p_count_id and l.company_id=p_company_id;
  return jsonb_build_object('id',v_c.id,'title',v_c.title,'blind',v_c.blind,'status',v_c.status,'revision',v_c.revision,
    'created_at',v_c.created_at,'updated_at',v_c.updated_at,'closed_at',v_c.closed_at,'reason',v_c.reason,'lines',v_lines);
end $$;

create function public.create_physical_inventory_count(p_company_id uuid,p_count_id uuid,p_title text,p_blind boolean,p_item_ids uuid[])
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare v_c public.physical_inventory_counts%rowtype; v_locked integer; v_ids uuid[];
begin
  perform public._physical_inventory_access(p_company_id,true);
  if p_count_id is null or p_title is null or char_length(btrim(p_title)) not between 1 and 120 or p_blind is null
     or p_item_ids is null or cardinality(p_item_ids) not between 1 and 200
  then raise exception 'Seleccioná entre 1 y 200 productos e indicá el nombre del lote' using errcode='22023'; end if;
  select array_agg(distinct x order by x) into v_ids from unnest(p_item_ids) x where x is not null;
  if cardinality(v_ids) is distinct from cardinality(p_item_ids) then raise exception 'Productos duplicados o inválidos' using errcode='22023'; end if;
  -- Serialize identical requests even if the response was lost. No partial drafts.
  perform pg_advisory_xact_lock(hashtextextended('physical-count:'||p_count_id::text,0));
  select * into v_c from public.physical_inventory_counts where id=p_count_id;
  if found then
    if v_c.company_id<>p_company_id or v_c.created_by<>auth.uid() or v_c.title<>btrim(p_title)
       or v_c.blind<>p_blind or (select array_agg(item_id order by item_id) from public.physical_inventory_lines
                               where count_id=p_count_id and company_id=p_company_id) is distinct from v_ids
    then raise exception 'Identificador de conteo no disponible' using errcode='22023'; end if;
    return v_c.id;
  end if;
  -- Same ordered item row locks as FIFO, remitos and purchase receipts.
  perform 1 from public.items where company_id=p_company_id and id=any(v_ids) and is_active is true order by id for update nowait;
  get diagnostics v_locked=row_count;
  if v_locked<>cardinality(v_ids) then raise exception 'Hay productos que no están disponibles en esta empresa' using errcode='22023'; end if;
  insert into public.physical_inventory_counts(id,company_id,title,blind,created_by)
    values(p_count_id,p_company_id,btrim(p_title),p_blind,auth.uid());
  -- Separate SQL statement after acquiring locks takes a fresh READ COMMITTED snapshot.
  insert into public.physical_inventory_lines(company_id,count_id,item_id,item_name,item_sku,unit,baseline_quantity,baseline_movement_count)
    select p_company_id,p_count_id,i.id,i.name,i.sku,i.unit,s.quantity,s.movement_count
    from public.items i cross join lateral public._physical_inventory_snapshot(p_company_id,i.id) s
    where i.company_id=p_company_id and i.id=any(v_ids);
  return p_count_id;
end $$;

create function public._lock_physical_inventory_draft(p_company_id uuid,p_count_id uuid,p_revision integer)
returns public.physical_inventory_counts language plpgsql security definer set search_path=public,pg_temp as $$
declare v_c public.physical_inventory_counts%rowtype;
begin
  perform public._physical_inventory_access(p_company_id,true);
  select * into v_c from public.physical_inventory_counts where company_id=p_company_id and id=p_count_id for update;
  if not found then raise exception 'Conteo no disponible' using errcode='42501'; end if;
  if v_c.status<>'DRAFT' or v_c.revision is distinct from p_revision
  then raise exception 'El conteo cambió. Recargá y revisá la versión guardada' using errcode='40001'; end if;
  return v_c;
end $$;

create function public.save_physical_inventory_count(p_company_id uuid,p_count_id uuid,p_revision integer,p_quantities jsonb)
returns integer language plpgsql security definer set search_path=public,pg_temp as $$
declare v_c public.physical_inventory_counts%rowtype; v_line record; v_amount numeric; v_key uuid; v_unit text;
begin
  v_c:=public._lock_physical_inventory_draft(p_company_id,p_count_id,p_revision);
  if p_quantities is null or jsonb_typeof(p_quantities)<>'object'
     or (select count(*) from jsonb_object_keys(p_quantities)) not between 1 and 200
  then raise exception 'Cantidades de conteo inválidas' using errcode='22023'; end if;
  for v_line in select key,value from jsonb_each(p_quantities) order by key loop
    if v_line.key !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'Producto inválido' using errcode='22023'; end if;
    v_key:=v_line.key::uuid;
    select unit into v_unit from public.physical_inventory_lines
       where count_id=p_count_id and company_id=p_company_id and item_id=v_key;
    if not found then raise exception 'El producto no pertenece al conteo' using errcode='22023'; end if;
    if v_line.value='null'::jsonb then v_amount:=null;
    else
      if jsonb_typeof(v_line.value)<>'string' or (v_line.value#>>'{}') !~ '^[0-9]{1,12}(\.[0-9]{1,6})?$'
      then raise exception 'Ingresá una cantidad física válida (hasta 6 decimales)' using errcode='22023'; end if;
      v_amount:=(v_line.value#>>'{}')::numeric;
      if public.normalize_sale_unit(v_unit)='un' and trunc(v_amount)<>v_amount
      then raise exception 'Los productos en unidades requieren cantidades enteras' using errcode='22023'; end if;
    end if;
    update public.physical_inventory_lines set counted_quantity=v_amount,
      counted_by=case when v_amount is null then null else auth.uid() end,
      counted_at=case when v_amount is null then null else clock_timestamp() end
    where count_id=p_count_id and company_id=p_company_id and item_id=v_key;
  end loop;
  update public.physical_inventory_counts set revision=revision+1,updated_at=clock_timestamp()
    where id=p_count_id and company_id=p_company_id returning revision into v_c.revision;
  return v_c.revision;
end $$;

create function public.refresh_physical_inventory_baselines(p_company_id uuid,p_count_id uuid,p_revision integer)
returns integer language plpgsql security definer set search_path=public,pg_temp as $$
declare v_c public.physical_inventory_counts%rowtype; v_invalid integer; v_updated integer;
begin
  v_c:=public._lock_physical_inventory_draft(p_company_id,p_count_id,p_revision);
  perform 1 from public.items i where i.company_id=p_company_id
    and i.id in(select item_id from public.physical_inventory_lines where count_id=p_count_id and company_id=p_company_id)
    order by i.id for update nowait;
  select count(*) into v_invalid from public.physical_inventory_lines l
    left join public.items i on i.id=l.item_id and i.company_id=l.company_id
    where l.count_id=p_count_id and l.company_id=p_company_id and i.is_active is distinct from true;
  if v_invalid>0 then raise exception 'Hay productos inactivos: cancelá el borrador y armá un lote válido' using errcode='22023'; end if;
  -- Only changed products lose their observed quantities; never silently reuse an old count.
  update public.physical_inventory_lines l set baseline_quantity=s.quantity,baseline_movement_count=s.movement_count,
     baseline_at=clock_timestamp(),unit=i.unit,item_name=i.name,item_sku=i.sku,
     counted_quantity=null,counted_by=null,counted_at=null
   from public.items i cross join lateral public._physical_inventory_snapshot(p_company_id,i.id) s
   where l.company_id=p_company_id and l.count_id=p_count_id and i.id=l.item_id and i.company_id=p_company_id
     and (l.baseline_quantity is distinct from s.quantity or l.baseline_movement_count is distinct from s.movement_count or l.unit is distinct from i.unit or l.item_sku is distinct from i.sku or l.item_name is distinct from i.name);
  get diagnostics v_updated=row_count;
  if v_updated=0 then return v_c.revision; end if;
  update public.physical_inventory_counts set revision=revision+1,updated_at=clock_timestamp()
    where id=p_count_id and company_id=p_company_id returning revision into v_c.revision;
  return v_c.revision;
end $$;

create function public.apply_physical_inventory_count(p_company_id uuid,p_count_id uuid,p_revision integer,p_reason text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_c public.physical_inventory_counts%rowtype; v_line record; v_bad text; v_move uuid; v_adjusted integer;
begin
  perform public._physical_inventory_access(p_company_id,true);
  select * into v_c from public.physical_inventory_counts where company_id=p_company_id and id=p_count_id for update;
  if not found then raise exception 'Conteo no disponible' using errcode='42501'; end if;
  if v_c.status='APPLIED' then
    select count(*) into v_adjusted from public.physical_inventory_lines where company_id=p_company_id and count_id=p_count_id and movement_id is not null;
    return jsonb_build_object('adjusted',v_adjusted,'already_applied',true);
  end if;
  if v_c.status<>'DRAFT' or v_c.revision is distinct from p_revision
  then raise exception 'El conteo cambió. Recargá y revisá la versión guardada' using errcode='40001'; end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 1 and 500 then raise exception 'Escribí el motivo de cierre' using errcode='22023'; end if;
  if not exists(select 1 from public.physical_inventory_lines where company_id=p_company_id and count_id=p_count_id)
     or exists(select 1 from public.physical_inventory_lines where company_id=p_company_id and count_id=p_count_id and counted_quantity is null)
  then raise exception 'Faltan cantidades físicas. Cero es distinto de sin contar' using errcode='22023'; end if;
  perform 1 from public.items i where i.company_id=p_company_id
      and i.id in(select item_id from public.physical_inventory_lines where count_id=p_count_id and company_id=p_company_id)
      order by i.id for update nowait;
  -- Every committed stock movement uses this same item lock in the FIFO AFTER INSERT
  -- trigger. The latest committed ledger is read AFTER acquiring locks. Pending
  -- movements serialize before or after this transaction, not inside its comparison.
  select l.item_sku into v_bad from public.physical_inventory_lines l
    left join public.items i on i.id=l.item_id and i.company_id=l.company_id
    cross join lateral public._physical_inventory_snapshot(l.company_id,l.item_id) s
    where l.count_id=p_count_id and l.company_id=p_company_id and
      (i.is_active is distinct from true or i.unit is distinct from l.unit or i.sku is distinct from l.item_sku or i.name is distinct from l.item_name
       or s.movement_count is distinct from l.baseline_movement_count or s.quantity is distinct from l.baseline_quantity)
    order by l.item_id limit 1;
  if found then raise exception 'Cambió el stock o el producto % durante el conteo. Actualizá su referencia y volvé a contar',v_bad using errcode='40001'; end if;
  v_adjusted:=0;
  for v_line in select * from public.physical_inventory_lines where count_id=p_count_id and company_id=p_company_id order by item_id loop
    if v_line.counted_quantity<>v_line.baseline_quantity then
      -- This preserves the existing quantity validation and FIFO accounting;
      -- positive differences have unknown purchase cost, not a fabricated price.
      insert into public.stock_movements(company_id,item_id,type,quantity,reference,notes,created_by)
        values(p_company_id,v_line.item_id,'ADJUSTMENT',v_line.counted_quantity-v_line.baseline_quantity,
               'INV:'||p_count_id::text,'Inventario físico: '||btrim(p_reason),auth.uid()) returning id into v_move;
      update public.physical_inventory_lines set movement_id=v_move
        where count_id=p_count_id and company_id=p_company_id and item_id=v_line.item_id;
      v_adjusted:=v_adjusted+1;
    end if;
  end loop;
  update public.physical_inventory_counts set status='APPLIED',revision=revision+1,updated_at=clock_timestamp(),
     closed_at=clock_timestamp(),closed_by=auth.uid(),reason=btrim(p_reason) where id=p_count_id and company_id=p_company_id;
  return jsonb_build_object('adjusted',v_adjusted,'already_applied',false);
end $$;

create function public.cancel_physical_inventory_count(p_company_id uuid,p_count_id uuid,p_revision integer,p_reason text)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare v_c public.physical_inventory_counts%rowtype;
begin
  v_c:=public._lock_physical_inventory_draft(p_company_id,p_count_id,p_revision);
  if p_reason is null or char_length(btrim(p_reason)) not between 1 and 500 then raise exception 'Escribí el motivo de cancelación' using errcode='22023'; end if;
  update public.physical_inventory_counts set status='CANCELLED',revision=revision+1,updated_at=clock_timestamp(),
     closed_at=clock_timestamp(),closed_by=auth.uid(),reason=btrim(p_reason) where id=p_count_id and company_id=p_company_id;
end $$;

revoke all on function public._physical_inventory_access(uuid,boolean),public._physical_inventory_snapshot(uuid,uuid),
 public._lock_physical_inventory_draft(uuid,uuid,integer) from public,anon,authenticated;
revoke all on function public.list_physical_inventory_counts(uuid,integer,integer),public.get_physical_inventory_count(uuid,uuid),
 public.create_physical_inventory_count(uuid,uuid,text,boolean,uuid[]),public.save_physical_inventory_count(uuid,uuid,integer,jsonb),
 public.refresh_physical_inventory_baselines(uuid,uuid,integer),public.apply_physical_inventory_count(uuid,uuid,integer,text),
 public.cancel_physical_inventory_count(uuid,uuid,integer,text) from public,anon,authenticated;
grant execute on function public.list_physical_inventory_counts(uuid,integer,integer),public.get_physical_inventory_count(uuid,uuid),
 public.create_physical_inventory_count(uuid,uuid,text,boolean,uuid[]),public.save_physical_inventory_count(uuid,uuid,integer,jsonb),
 public.refresh_physical_inventory_baselines(uuid,uuid,integer),public.apply_physical_inventory_count(uuid,uuid,integer,text),
 public.cancel_physical_inventory_count(uuid,uuid,integer,text) to authenticated;
notify pgrst,'reload schema';
commit;
