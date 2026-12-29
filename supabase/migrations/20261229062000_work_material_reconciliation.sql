-- Operational associations are separate from documents.service_id (commercial).
-- Depends on the preceding return migration providing document_lines.origin_line_id.
alter type public.internal_remito_type add value if not exists 'MATERIALES_TRABAJO';

create table public.work_material_withdrawals (
  document_id uuid primary key references public.documents(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete restrict,
  service_id uuid not null references public.service_job_services(id) on delete restrict,
  technician_id uuid not null references public.technicians(id) on delete restrict,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index work_material_withdrawals_service_idx on public.work_material_withdrawals(company_id, service_id);
create table public.work_material_confirmations (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.work_material_withdrawals(document_id) on delete restrict,
  line_id uuid not null references public.document_lines(id) on delete restrict,
  consumed numeric not null check (consumed >= 0),
  reason text not null check (length(trim(reason)) > 0),
  confirmed_by uuid references auth.users(id) on delete set null,
  confirmed_at timestamptz not null default clock_timestamp()
);
create index work_material_confirmations_line_idx on public.work_material_confirmations(line_id, confirmed_at desc, id desc);
alter table public.work_material_withdrawals enable row level security;
alter table public.work_material_confirmations enable row level security;
-- Mutations are available only through narrowly scoped functions.
revoke all on public.work_material_withdrawals, public.work_material_confirmations from anon, authenticated;

create or replace function public.work_material_rows(p_company_id uuid, p_job_id uuid default null, p_after_document_id uuid default null, p_after_line_id uuid default null, p_limit integer default 500)
returns table (
  job_id uuid, job_title text, service_id uuid, service_title text, document_id uuid, document_number integer, point_of_sale integer,
  document_status text, technician_id uuid, line_id uuid, item_id uuid, description text, unit text, draft_quantity numeric,
  delivered numeric, returned numeric, consumed numeric, pending numeric, unit_cost numeric
)
language sql stable security definer set search_path = public as $$
  select s.job_id, j.title, w.service_id, s.title, d.id, d.document_number::integer, d.point_of_sale::integer, d.status::text,
         w.technician_id, l.id, l.item_id, l.description, l.unit, l.quantity,
         case when d.status::text = 'EMITIDO' then coalesce(l.quantity,0) else 0 end,
         coalesce(r.qty,0), coalesce(c.consumed,0),
         case when d.status::text = 'EMITIDO'
           then coalesce(l.quantity,0) - coalesce(r.qty,0) - coalesce(c.consumed,0) else 0 end,
         case when public.has_company_permission(auth.uid(), w.company_id, 'stock.view') and cost.qty=l.quantity and cost.all_known and cost.min_cost=cost.max_cost then cost.min_cost end
  from public.work_material_withdrawals w
  join public.service_job_services s on s.id=w.service_id and s.company_id=w.company_id
  join public.service_jobs j on j.id=s.job_id and j.company_id=w.company_id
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
    select sum(abs(a.quantity)) qty, bool_and(lot.unit_cost_ars is not null) all_known,
           min(lot.unit_cost_ars) min_cost, max(lot.unit_cost_ars) max_cost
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
revoke all on function public.work_material_rows(uuid,uuid,uuid,uuid,integer) from public, anon;
grant execute on function public.work_material_rows(uuid,uuid,uuid,uuid,integer) to authenticated;

-- Draft line replacement is atomic, has no commercial pricing, and is never an issue.
create or replace function public.save_work_material_lines(p_document_id uuid,p_lines jsonb)
returns void language plpgsql security definer set search_path=public as $$
declare w public.work_material_withdrawals%rowtype; d public.documents%rowtype; j public.service_jobs%rowtype;
  row_data record; item public.items%rowtype; v_order integer:=0;
begin
  select * into d from public.documents where id=p_document_id for update;
  select * into w from public.work_material_withdrawals where document_id=p_document_id;
  if not found or auth.uid() is null or not public.is_company_member(auth.uid(),w.company_id)
    or not coalesce(public.has_company_permission(auth.uid(),w.company_id,'customers.edit'),false)
    or not coalesce(public.has_company_permission(auth.uid(),w.company_id,'stock.view'),false)
    or not (public.has_company_permission(auth.uid(),w.company_id,'documents.edit')
          or (d.created_by=auth.uid() and public.has_company_permission(auth.uid(),w.company_id,'documents.create'))) then
    raise exception 'No tenés permisos para editar el retiro';
  end if;
  select sj.* into j from public.service_jobs sj join public.service_job_services s on s.job_id=sj.id
    where s.id=w.service_id and sj.company_id=w.company_id for update of sj;
  if d.status<>'BORRADOR' or j.status in ('DONE','CANCELLED') or j.archived_at is not null then
    raise exception 'El borrador ya no se puede editar';
  end if;
  if p_lines is null or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)<1 or jsonb_array_length(p_lines)>200 then
    raise exception 'Indicá entre 1 y 200 materiales';
  end if;
  if (select count(distinct x.item_id) from jsonb_to_recordset(p_lines) x(item_id uuid,quantity numeric))<>jsonb_array_length(p_lines) then
    raise exception 'No se puede repetir un ítem';
  end if;
  delete from public.document_lines where document_id=d.id;
  for row_data in select * from jsonb_to_recordset(p_lines) x(item_id uuid,quantity numeric) loop
    select * into item from public.items where id=row_data.item_id and company_id=w.company_id and is_active;
    if not found or row_data.quantity is null or row_data.quantity <= 0 or row_data.quantity::text in ('NaN','Infinity','-Infinity') then
      raise exception 'Material o cantidad inválida';
    end if;
    v_order:=v_order+1;
    insert into public.document_lines(document_id,item_id,sku_snapshot,description,unit,quantity,line_order,unit_price,line_total,
      tax_pct,discount_pct,pricing_mode,suggested_unit_price,created_by)
      values(d.id,item.id,item.sku,item.name,item.unit,row_data.quantity,v_order,0,0,0,0,'MANUAL_PRICE',0,auth.uid());
  end loop;
end $$;
revoke all on function public.save_work_material_lines(uuid,jsonb) from public,anon;
grant execute on function public.save_work_material_lines(uuid,jsonb) to authenticated;

create or replace function public.create_work_material_withdrawal(p_service_id uuid, p_technician_id uuid, p_point_of_sale integer,p_lines jsonb)
returns uuid language plpgsql security definer set search_path=public as $$
declare j public.service_jobs%rowtype; s public.service_job_services%rowtype; v_id uuid;
begin
  select * into s from public.service_job_services where id=p_service_id;
  if not found then raise exception 'Servicio no disponible'; end if;
  select * into j from public.service_jobs where id=s.job_id and company_id=s.company_id for update;
  if not found or auth.uid() is null or not public.is_company_member(auth.uid(),j.company_id)
     or not coalesce(public.has_company_permission(auth.uid(),j.company_id,'customers.edit'),false)
     or not coalesce(public.has_company_permission(auth.uid(),j.company_id,'documents.create'),false) then
    raise exception 'No tenés permisos para crear el retiro';
  end if;
  if j.status in ('DONE','CANCELLED') or j.archived_at is not null then
    raise exception 'El trabajo no está abierto';
  end if;
  if not exists(select 1 from public.service_job_service_technicians a join public.technicians t
      on t.id=a.technician_id and t.company_id=a.company_id
      where a.service_id=s.id and a.company_id=j.company_id and a.technician_id=p_technician_id
        and t.is_active is not false) then raise exception 'El técnico debe estar activo y asignado'; end if;
  insert into public.documents(company_id, doc_type,status,point_of_sale,customer_kind,technician_id,internal_remito_type,subtotal,tax_total,total,created_by)
    values(j.company_id,'REMITO','BORRADOR',greatest(coalesce(p_point_of_sale,1),1),'INTERNO',p_technician_id,'MATERIALES_TRABAJO',0,0,0,auth.uid())
    returning id into v_id;
  insert into public.work_material_withdrawals(document_id,company_id,service_id,technician_id,created_by)
    values(v_id,j.company_id,s.id,p_technician_id,auth.uid());
  perform public.save_work_material_lines(v_id,p_lines);
  insert into public.document_events(document_id,event_type,payload,created_by)
    values(v_id,'CREATED',jsonb_build_object('source','work_materials','service_id',s.id,'job_id',j.id),auth.uid());
  return v_id;
end $$;
revoke all on function public.create_work_material_withdrawal(uuid,uuid,integer,jsonb) from public,anon;
grant execute on function public.create_work_material_withdrawal(uuid,uuid,integer,jsonb) to authenticated;

create or replace function public.confirm_work_material(p_line_id uuid,p_consumed numeric,p_reason text)
returns void language plpgsql security definer set search_path=public as $$
declare w public.work_material_withdrawals%rowtype; j public.service_jobs%rowtype; d public.documents%rowtype;
  qty numeric; returned_qty numeric; v_doc_id uuid;
begin
  select l.document_id into v_doc_id from public.document_lines l where l.id=p_line_id;
  if not found then raise exception 'Línea no disponible'; end if;
  select * into d from public.documents where id=v_doc_id for update;
  select quantity into qty from public.document_lines where id=p_line_id and document_id=v_doc_id;
  if not found then raise exception 'Línea no disponible'; end if;
  select * into w from public.work_material_withdrawals where document_id=d.id;
  if not found or auth.uid() is null or not public.is_company_member(auth.uid(),w.company_id)
    or not coalesce(public.has_company_permission(auth.uid(),w.company_id,'customers.edit'),false)
    or not coalesce(public.has_company_permission(auth.uid(),w.company_id,'documents.view'),false)
    or not coalesce(public.has_company_permission(auth.uid(),w.company_id,'stock.view'),false) then
    raise exception 'No tenés permisos para verificar materiales';
  end if;
  select sj.* into j from public.service_jobs sj join public.service_job_services s on s.job_id=sj.id
    where s.id=w.service_id and sj.company_id=w.company_id for update of sj;
  if j.status in ('DONE','CANCELLED') or j.archived_at is not null or d.status <> 'EMITIDO' then
    raise exception 'El retiro no está emitido o el trabajo está cerrado';
  end if;
  select coalesce(sum(rl.quantity),0) into returned_qty from public.document_lines rl join public.documents rd on rd.id=rl.document_id
    where rd.origin_document_id=d.id and rd.company_id=w.company_id and rd.doc_type='REMITO_DEVOLUCION'
      and rd.status='EMITIDO' and rl.origin_line_id=p_line_id;
  if p_consumed is null or p_consumed < 0 or p_consumed > qty-returned_qty or p_reason is null or trim(p_reason)='' then
    raise exception 'Indicá cantidad efectivamente consumida (sin superar el saldo) y evidencia';
  end if;
  insert into public.work_material_confirmations(document_id,line_id,consumed,reason,confirmed_by)
    values(d.id,p_line_id,p_consumed,trim(p_reason),auth.uid());
end $$;
revoke all on function public.confirm_work_material(uuid,numeric,text) from public,anon;
grant execute on function public.confirm_work_material(uuid,numeric,text) to authenticated;

-- The same document lock taken by the return RPC serializes confirmation vs return.
create or replace function public.guard_work_material_document()
returns trigger language plpgsql security definer set search_path=public as $$
declare w public.work_material_withdrawals%rowtype; j public.service_jobs%rowtype; v_origin uuid;
begin
  v_origin := case when old.doc_type='REMITO_DEVOLUCION' then old.origin_document_id when new.doc_type='REMITO_DEVOLUCION' then new.origin_document_id else new.id end;
  select * into w from public.work_material_withdrawals where document_id=v_origin;
  if not found then
    if new.doc_type='REMITO' and new.internal_remito_type::text='MATERIALES_TRABAJO' and new.status='EMITIDO' then
      raise exception 'El retiro de materiales requiere un trabajo asociado';
    end if;
    return new;
  end if;
  if w.document_id=new.id and (new.doc_type<>'REMITO' or new.customer_kind<>'INTERNO' or new.internal_remito_type::text is distinct from 'MATERIALES_TRABAJO'
      or new.technician_id is distinct from w.technician_id or new.company_id<>w.company_id or new.service_id is not null or new.customer_id is not null or new.total<>0 or new.subtotal<>0 or new.tax_total<>0 or new.price_list_id is not null) then
    raise exception 'No se puede cambiar el destinatario del retiro de trabajo';
  end if;
  if old.doc_type='REMITO_DEVOLUCION' and (new.origin_document_id is distinct from old.origin_document_id or new.technician_id is distinct from w.technician_id or new.company_id<>w.company_id) then
    raise exception 'No se puede cambiar el origen de una devolución de trabajo';
  end if;
  if new.status is not distinct from old.status then return new; end if;
  select sj.* into j from public.service_jobs sj join public.service_job_services s on s.job_id=sj.id
    where s.id=w.service_id and sj.company_id=w.company_id for update of sj;
  if j.status in ('DONE','CANCELLED') or j.archived_at is not null then
    raise exception 'Reabrí el trabajo antes de modificar sus movimientos';
  end if;
  if new.doc_type='REMITO' and new.status='EMITIDO' and exists(select 1 from public.document_lines l where l.document_id=new.id and (l.unit_price<>0 or l.line_total<>0 or l.tax_pct<>0)) then raise exception 'Un retiro operativo no tiene precios comerciales'; end if;
  if new.doc_type='REMITO_DEVOLUCION' and new.status='EMITIDO' then
    if exists (
      select 1 from public.document_lines rl
      left join public.document_lines ol on ol.id=rl.origin_line_id and ol.document_id=v_origin
      where rl.document_id=new.id and ol.id is null
    ) then raise exception 'La devolución requiere la línea original del retiro'; end if;
    if exists (
      select 1 from public.document_lines ol
      left join lateral (select consumed from public.work_material_confirmations where line_id=ol.id order by confirmed_at desc,id desc limit 1) c on true
      where ol.document_id=v_origin and coalesce(c.consumed,0)+coalesce((
        select sum(rl.quantity) from public.document_lines rl join public.documents rd on rd.id=rl.document_id
        where rl.origin_line_id=ol.id and rd.origin_document_id=v_origin and rd.company_id=w.company_id
        and (rd.id=new.id or rd.status='EMITIDO')
      ),0)>ol.quantity
    ) then raise exception 'La devolución supera el saldo no consumido'; end if;
  end if;
  if new.doc_type='REMITO' and new.status='ANULADO' and exists (
    select 1 from public.document_lines ol join lateral
    (select consumed from public.work_material_confirmations where line_id=ol.id order by confirmed_at desc,id desc limit 1) c on true
    where ol.document_id=v_origin and c.consumed>0
  ) then raise exception 'Corregí el consumo confirmado antes de anular'; end if;
  return new;
end $$;
revoke all on function public.guard_work_material_document() from public,anon,authenticated;
create trigger work_material_document_guard before update on public.documents for each row execute function public.guard_work_material_document();

-- Existing editing UI still writes job status; enforce close at the database boundary.
create or replace function public.guard_work_material_close()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if (new.status in ('DONE','CANCELLED') or new.archived_at is not null)
      and (new.status is distinct from old.status or new.archived_at is distinct from old.archived_at) then
    if new.status in ('DONE','CANCELLED') and exists(select 1 from public.service_job_services s where s.job_id=new.id and s.status not in ('DONE','CANCELLED'))
      then raise exception 'Hay servicios pendientes de finalizar'; end if;
    if exists(select 1 from public.work_material_withdrawals w join public.service_job_services s on s.id=w.service_id
                join public.documents d on d.id=w.document_id where s.job_id=new.id and d.status='BORRADOR')
      then raise exception 'Hay retiros en borrador pendientes'; end if;
    if exists(
      select 1 from public.work_material_withdrawals w join public.service_job_services s on s.id=w.service_id
      join public.documents d on d.id=w.document_id join public.document_lines ol on ol.document_id=d.id
      left join lateral (select consumed from public.work_material_confirmations where line_id=ol.id order by confirmed_at desc,id desc limit 1) c on true
      left join lateral (select sum(rl.quantity) qty from public.document_lines rl join public.documents rd on rd.id=rl.document_id
         where rl.origin_line_id=ol.id and rd.origin_document_id=d.id and rd.status='EMITIDO' and rd.company_id=w.company_id) r on true
      where s.job_id=new.id and d.status='EMITIDO' and ol.quantity <> coalesce(c.consumed,0)+coalesce(r.qty,0)
    ) then raise exception 'Hay materiales pendientes de verificar'; end if;
  end if;
  if new.status in ('DONE','CANCELLED') and old.status not in ('DONE','CANCELLED') then new.closed_at:=now();
  elsif new.status not in ('DONE','CANCELLED') and old.status in ('DONE','CANCELLED') then new.closed_at:=null; end if;
  return new;
end $$;
revoke all on function public.guard_work_material_close() from public,anon,authenticated;
create trigger work_material_close_guard before update on public.service_jobs for each row execute function public.guard_work_material_close();

-- Atomic service and technicians replacement. Existing permissions and tenant triggers
-- remain authoritative; no material document or stock mutation.
create or replace function public.save_work_service(p_company_id uuid,p_job_id uuid,p_service_id uuid,p_form jsonb,p_technicians uuid[])
returns uuid language plpgsql security definer set search_path=public as $$
declare j public.service_jobs%rowtype; v_id uuid;
begin
  select * into j from public.service_jobs where id=p_job_id and company_id=p_company_id for update;
  if not found or auth.uid() is null or not public.is_company_member(auth.uid(),p_company_id)
    or not coalesce(public.has_company_permission(auth.uid(),p_company_id,case when p_service_id is null then 'customers.create' else 'customers.edit' end),false) then
    raise exception 'No tenés permisos para guardar el servicio';
  end if;
  if j.status in ('DONE','CANCELLED') or j.archived_at is not null then raise exception 'El trabajo no está abierto'; end if;
  if exists (select 1 from unnest(coalesce(p_technicians,array[]::uuid[])) t(id)
    left join public.technicians tech on tech.id=t.id and tech.company_id=p_company_id
    where tech.id is null or tech.is_active is false) then raise exception 'Técnico inválido o inactivo'; end if;
  if p_service_id is null then
    insert into public.service_job_services(company_id,job_id,title,description,scheduled_at,status,tasks_performed,notes,created_by)
      values(p_company_id,p_job_id,p_form->>'title',p_form->>'description',(p_form->>'scheduled_at')::timestamptz,
             p_form->>'status',p_form->>'tasks_performed',p_form->>'notes',auth.uid()) returning id into v_id;
  else
    update public.service_job_services set title=p_form->>'title',description=p_form->>'description',scheduled_at=(p_form->>'scheduled_at')::timestamptz,
      status=p_form->>'status',tasks_performed=p_form->>'tasks_performed',notes=p_form->>'notes' where id=p_service_id and company_id=p_company_id and job_id=p_job_id
      returning id into v_id;
    if not found then raise exception 'Servicio no disponible'; end if;
  end if;
  delete from public.service_job_service_technicians where service_id=v_id and company_id=p_company_id and not (technician_id=any(coalesce(p_technicians,array[]::uuid[])));
  insert into public.service_job_service_technicians(company_id,service_id,technician_id,created_by)
    select distinct p_company_id,v_id,id,auth.uid() from unnest(coalesce(p_technicians,array[]::uuid[])) t(id)
    on conflict (service_id,technician_id) do nothing;
  return v_id;
end $$;
revoke all on function public.save_work_service(uuid,uuid,uuid,jsonb,uuid[]) from public,anon;
grant execute on function public.save_work_service(uuid,uuid,uuid,jsonb,uuid[]) to authenticated;

create table public.work_job_status_events (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  job_id uuid not null references public.service_jobs(id) on delete cascade,
  previous_status text not null,
  next_status text not null,
  actor_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default clock_timestamp()
);
alter table public.work_job_status_events enable row level security;
revoke all on public.work_job_status_events from anon,authenticated;
grant select on public.work_job_status_events to authenticated;
create policy work_job_status_events_read on public.work_job_status_events for select to authenticated using (
  public.is_company_member(auth.uid(),company_id) and public.has_company_permission(auth.uid(),company_id,'customers.view')
);
create or replace function public.audit_work_job_status()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.status is distinct from old.status then
    insert into public.work_job_status_events(company_id,job_id,previous_status,next_status,actor_id)
      values(new.company_id,new.id,old.status,new.status,auth.uid());
  end if;
  return new;
end $$;
revoke all on function public.audit_work_job_status() from public,anon,authenticated;
create trigger audit_work_job_status after update on public.service_jobs for each row execute function public.audit_work_job_status();
