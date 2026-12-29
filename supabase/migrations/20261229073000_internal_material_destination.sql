-- Retiro operativo: no exige trabajo formal, pero si existe conserva su vínculo.
-- Existing linked withdrawals and historical account labels are untouched.
begin;
alter table public.work_material_withdrawals alter column service_id drop not null;
alter table public.work_material_withdrawals add column destination text;
alter table public.work_material_withdrawals add column creation_payload jsonb;
alter table public.work_material_withdrawals add constraint work_material_destination_required
 check ((destination is null and service_id is not null) or
        (destination is not null and char_length(btrim(destination)) between 1 and 500));

create function public.get_internal_material_capability(p_company_id uuid)
returns jsonb language sql stable security definer set search_path=pg_catalog,public as $$
 select jsonb_build_object(
 'can_read',coalesce(public.is_company_member(auth.uid(),p_company_id) and public.has_company_permission(auth.uid(),p_company_id,'documents.view'),false),
 'can_create',coalesce(public.is_company_member(auth.uid(),p_company_id) and public.has_company_permission(auth.uid(),p_company_id,'documents.create') and public.has_company_permission(auth.uid(),p_company_id,'documents.view') and public.has_company_permission(auth.uid(),p_company_id,'stock.view'),false),
 'can_edit',coalesce(public.is_company_member(auth.uid(),p_company_id) and public.has_company_permission(auth.uid(),p_company_id,'documents.edit') and public.has_company_permission(auth.uid(),p_company_id,'documents.view') and public.has_company_permission(auth.uid(),p_company_id,'stock.view'),false),
 'can_issue',coalesce(public.is_company_member(auth.uid(),p_company_id) and public.has_company_permission(auth.uid(),p_company_id,'documents.issue') and public.has_company_permission(auth.uid(),p_company_id,'documents.view'),false),
 'can_link',coalesce(public.is_company_member(auth.uid(),p_company_id) and public.has_company_permission(auth.uid(),p_company_id,'customers.edit') and public.has_company_permission(auth.uid(),p_company_id,'customers.view'),false)
 )
$$;
revoke all on function public.get_internal_material_capability(uuid) from public,anon;
grant execute on function public.get_internal_material_capability(uuid) to authenticated;

create function public.get_internal_material_context(p_company_id uuid,p_document_id uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare d public.documents; w public.work_material_withdrawals; s public.service_job_services; j public.service_jobs; v_origin uuid;
begin
 if not (public.get_internal_material_capability(p_company_id)->>'can_read')::boolean then raise exception 'Sin permiso' using errcode='42501'; end if;
 select * into d from public.documents where company_id=p_company_id and id=p_document_id;
 if not found then raise exception 'Documento no disponible'; end if;
 v_origin:=case when d.doc_type='REMITO_DEVOLUCION' then d.origin_document_id else d.id end;
 select * into w from public.work_material_withdrawals where company_id=p_company_id and document_id=v_origin;
 if not found then return null; end if;
 if public.has_company_permission(auth.uid(),p_company_id,'customers.view') then
  select * into s from public.service_job_services where id=w.service_id and company_id=p_company_id;
  select * into j from public.service_jobs where id=s.job_id and company_id=p_company_id;
 end if;
 return jsonb_build_object('destination',w.destination,'service_id',s.id,'service_title',s.title,'job_id',j.id,'job_title',j.title,
 'linked',w.service_id is not null,'technician_id',w.technician_id,'origin_document_id',w.document_id,'historical',w.destination is null);
end $$;
revoke all on function public.get_internal_material_context(uuid,uuid) from public,anon;
grant execute on function public.get_internal_material_context(uuid,uuid) to authenticated;

create function public.search_internal_material_services(p_company_id uuid,p_technician_id uuid,p_search text default '',p_limit integer default 50)
returns table(id uuid,title text,job_id uuid,job_title text)
language sql stable security definer set search_path=pg_catalog,public as $$
 select s.id,s.title,j.id,j.title from public.service_job_services s join public.service_jobs j on j.id=s.job_id and j.company_id=s.company_id
 join public.service_job_service_technicians a on a.service_id=s.id and a.company_id=s.company_id
 where (public.get_internal_material_capability(p_company_id)->>'can_link')::boolean
 and s.company_id=p_company_id and a.technician_id=p_technician_id and j.status not in ('DONE','CANCELLED') and j.archived_at is null
 and s.status not in ('DONE','CANCELLED')
 and (nullif(btrim(p_search),'') is null or lower(concat_ws(' ',s.title,j.title)) like '%'||lower(left(btrim(p_search),100))||'%')
 order by j.title,s.title,s.id limit greatest(1,least(coalesce(p_limit,50),100))
$$;
revoke all on function public.search_internal_material_services(uuid,uuid,text,integer) from public,anon;
grant execute on function public.search_internal_material_services(uuid,uuid,text,integer) to authenticated;

create function public.search_internal_material_items(p_company_id uuid,p_query text,p_limit integer default 20)
returns table(id uuid,name text,sku text,unit text,brand text,model text,attributes text,stock numeric)
language sql stable security invoker set search_path=pg_catalog,public as $$
 select i.id,i.name,i.sku,i.unit,i.brand,i.model,i.attributes,
 coalesce((select sum(public.stock_quantity_delta(m.type::text,m.quantity)) from public.stock_movements m where m.company_id=p_company_id and m.item_id=i.id),0)
 from public.search_items(p_company_id,p_query,greatest(1,least(coalesce(p_limit,20),50))) i
 where public.is_company_member(auth.uid(),p_company_id) and public.has_company_permission(auth.uid(),p_company_id,'stock.view')
$$;
revoke all on function public.search_internal_material_items(uuid,text,integer) from public,anon;
grant execute on function public.search_internal_material_items(uuid,text,integer) to authenticated;

-- Use a UUID supplied before mutation to converge identical create retries.
-- Different payload after an ambiguous response must resume the stored draft, not create a duplicate.
create function public.create_internal_material_withdrawal(p_company_id uuid,p_request_id uuid,p_technician_id uuid,p_destination text,p_service_id uuid,p_point_of_sale integer,p_lines jsonb)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare d public.documents; w public.work_material_withdrawals; s public.service_job_services; j public.service_jobs; v_payload jsonb;
begin
 if not (public.get_internal_material_capability(p_company_id)->>'can_create')::boolean then raise exception 'No tenés permisos para crear el retiro' using errcode='42501'; end if;
 if p_request_id is null or p_destination is null or char_length(btrim(p_destination)) not between 1 and 500 or p_point_of_sale is null or p_point_of_sale not between 1 and 9999 then
  raise exception 'Confirmá servicio/destino y punto de venta';
 end if;
 if p_lines is null or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines) not between 1 and 200 then raise exception 'Indicá entre 1 y 200 materiales'; end if;
 v_payload:=jsonb_build_object('technician_id',p_technician_id,'destination',btrim(p_destination),'service_id',p_service_id,'point_of_sale',p_point_of_sale,'lines',p_lines);
 perform pg_advisory_xact_lock(hashtextextended('internal-material:'||p_request_id::text,0));
 select * into d from public.documents where id=p_request_id;
 if found then
  select * into w from public.work_material_withdrawals where document_id=d.id and company_id=p_company_id;
  if d.company_id is distinct from p_company_id or d.created_by is distinct from auth.uid() or w.creation_payload is distinct from v_payload then raise exception 'La solicitud ya existe; revisá el borrador antes de reintentar'; end if;
  return d.id;
 end if;
 if not exists(select 1 from public.technicians t where t.id=p_technician_id and t.company_id=p_company_id and t.is_active is not false) then raise exception 'Seleccioná un técnico activo'; end if;
 if p_service_id is not null then
  if not (public.get_internal_material_capability(p_company_id)->>'can_link')::boolean then raise exception 'Sin permiso para vincular el trabajo' using errcode='42501'; end if;
  select * into s from public.service_job_services where id=p_service_id and company_id=p_company_id;
  if not found or s.status in ('DONE','CANCELLED') then raise exception 'Servicio no disponible'; end if;
  select * into j from public.service_jobs where id=s.job_id and company_id=p_company_id for update;
  if not found or j.status in ('DONE','CANCELLED') or j.archived_at is not null then raise exception 'El trabajo no está abierto'; end if;
  if not exists(select 1 from public.service_job_service_technicians a where a.company_id=p_company_id and a.service_id=p_service_id and a.technician_id=p_technician_id) then raise exception 'El técnico debe estar asignado al servicio'; end if;
 end if;
 insert into public.documents(id,company_id,doc_type,status,point_of_sale,customer_kind,technician_id,internal_remito_type,subtotal,tax_total,total,created_by)
 values(p_request_id,p_company_id,'REMITO','BORRADOR',p_point_of_sale,'INTERNO',p_technician_id,'MATERIALES_TRABAJO',0,0,0,auth.uid());
 insert into public.work_material_withdrawals(document_id,company_id,service_id,technician_id,destination,creation_payload,created_by)
 values(p_request_id,p_company_id,p_service_id,p_technician_id,btrim(p_destination),v_payload,auth.uid());
 perform public.save_work_material_lines(p_request_id,p_lines);
 insert into public.document_events(document_id,event_type,payload,created_by)
 values(p_request_id,'CREATED',jsonb_build_object('source','internal_material','destination',btrim(p_destination),'service_id',p_service_id,'job_id',j.id),auth.uid());
 return p_request_id;
end $$;
revoke all on function public.create_internal_material_withdrawal(uuid,uuid,uuid,text,uuid,integer,jsonb) from public,anon;
grant execute on function public.create_internal_material_withdrawal(uuid,uuid,uuid,text,uuid,integer,jsonb) to authenticated;

create function public.update_internal_material_withdrawal(p_company_id uuid,p_document_id uuid,p_destination text,p_lines jsonb)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare d public.documents; w public.work_material_withdrawals;
begin
 if not (public.get_internal_material_capability(p_company_id)->>'can_edit')::boolean then raise exception 'Sin permiso para editar el retiro' using errcode='42501'; end if;
 select * into d from public.documents where id=p_document_id and company_id=p_company_id for update;
 if not found or d.status<>'BORRADOR' or d.internal_remito_type::text is distinct from 'MATERIALES_TRABAJO' then raise exception 'El retiro ya no es un borrador editable'; end if;
 select * into w from public.work_material_withdrawals where document_id=d.id and company_id=p_company_id;
 if not found then raise exception 'Retiro no disponible'; end if;
 if p_destination is null or char_length(btrim(p_destination)) not between 1 and 500 then raise exception 'Confirmá servicio/destino'; end if;
 if not exists(select 1 from public.technicians t where t.id=w.technician_id and t.company_id=p_company_id and t.is_active is not false) then raise exception 'El técnico ya no está activo'; end if;
 perform public.save_work_material_lines(d.id,p_lines);
 update public.work_material_withdrawals set destination=btrim(p_destination) where document_id=d.id;
 insert into public.document_events(document_id,event_type,payload,created_by) values(d.id,'UPDATED',jsonb_build_object('source','internal_material','destination',btrim(p_destination)),auth.uid());
 return d.id;
end $$;
revoke all on function public.update_internal_material_withdrawal(uuid,uuid,text,jsonb) from public,anon;
grant execute on function public.update_internal_material_withdrawal(uuid,uuid,text,jsonb) to authenticated;

-- Read a draft or idempotency result without exposing unrelated documents.
create function public.get_internal_material_draft(p_company_id uuid,p_document_id uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare d public.documents; w public.work_material_withdrawals; c jsonb;
begin
 if not (public.get_internal_material_capability(p_company_id)->>'can_read')::boolean then raise exception 'Sin permiso' using errcode='42501'; end if;
 select * into d from public.documents where id=p_document_id and company_id=p_company_id;
 if not found then return null; end if;
 select * into w from public.work_material_withdrawals where document_id=d.id and company_id=p_company_id;
 if not found then raise exception 'Retiro no disponible'; end if;
 c:=public.get_internal_material_context(p_company_id,d.id);
 return jsonb_build_object('document_id',d.id,'status',d.status,'point_of_sale',d.point_of_sale,'context',c,'lines',
 coalesce((select jsonb_agg(jsonb_build_object('item_id',l.item_id,'description',l.description,'sku',l.sku_snapshot,'unit',l.unit,'quantity',l.quantity,
 'stock',case when public.has_company_permission(auth.uid(),p_company_id,'stock.view') then coalesce((select sum(public.stock_quantity_delta(m.type::text,m.quantity)) from public.stock_movements m where m.company_id=p_company_id and m.item_id=l.item_id),0) end,
 'active',exists(select 1 from public.items i where i.company_id=p_company_id and i.id=l.item_id and i.is_active and public.normalize_sale_unit(i.unit)=public.normalize_sale_unit(l.unit))) order by l.line_order)
 from public.document_lines l where l.document_id=d.id),'[]'::jsonb));
end $$;
revoke all on function public.get_internal_material_draft(uuid,uuid) from public,anon;
grant execute on function public.get_internal_material_draft(uuid,uuid) to authenticated;


-- Omit exact duplicated identity parts from new stock-only material snapshots.
create function public._internal_material_description(p_name text,p_brand text,p_model text,p_attributes text)
returns text language sql immutable set search_path=pg_catalog,public as $$
 select btrim(coalesce(nullif(p_name,''),'Material'))||coalesce(' - '||(
  select string_agg(v, ' | ' order by pos) from (
   select distinct on(lower(btrim(value))) btrim(value) v,pos
   from unnest(array[p_brand,p_model]||string_to_array(coalesce(p_attributes,''),'|')) with ordinality a(value,pos)
   where nullif(btrim(value),'') is not null and lower(btrim(value))<>lower(btrim(coalesce(p_name,'')))
   order by lower(btrim(value)),pos
  ) details),'')
$$;
revoke all on function public._internal_material_description(text,text,text,text) from public,anon,authenticated;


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

create or replace function public.save_work_material_lines(p_document_id uuid,p_lines jsonb)
returns void language plpgsql security definer set search_path=public as $$
declare w public.work_material_withdrawals%rowtype; d public.documents%rowtype; j public.service_jobs%rowtype;
  row_data record; item public.items%rowtype; v_order integer:=0;
begin
  select * into d from public.documents where id=p_document_id for update;
  select * into w from public.work_material_withdrawals where document_id=p_document_id;
  if not found or auth.uid() is null or not public.is_company_member(auth.uid(),w.company_id)
    or (w.service_id is not null and not coalesce(public.has_company_permission(auth.uid(),w.company_id,'customers.edit'),false))
    or not coalesce(public.has_company_permission(auth.uid(),w.company_id,'stock.view'),false)
    or not (public.has_company_permission(auth.uid(),w.company_id,'documents.edit')
          or (d.created_by=auth.uid() and public.has_company_permission(auth.uid(),w.company_id,'documents.create'))) then
    raise exception 'No tenés permisos para editar el retiro';
  end if;
  select sj.* into j from public.service_jobs sj join public.service_job_services s on s.job_id=sj.id
    where s.id=w.service_id and sj.company_id=w.company_id for update of sj;
  if d.status<>'BORRADOR' or (w.service_id is not null and (j.id is null or j.status in ('DONE','CANCELLED') or j.archived_at is not null)) then
    raise exception 'El borrador ya no se puede editar';
  end if;
  if p_lines is null or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)<1 or jsonb_array_length(p_lines)>200 then
    raise exception 'Indicá entre 1 y 200 materiales';
  end if;
  if (select count(distinct x.item_id) from jsonb_to_recordset(p_lines) x(item_id uuid,quantity numeric))<>jsonb_array_length(p_lines) then
    raise exception 'No se puede repetir un ítem';
  end if;
  if exists(select 1 from public.document_lines l join jsonb_to_recordset(p_lines) x(item_id uuid) on x.item_id=l.item_id join public.items i on i.id=l.item_id and i.company_id=w.company_id where l.document_id=d.id and public.normalize_sale_unit(l.unit) is distinct from public.normalize_sale_unit(i.unit)) then
    raise exception 'Cambió la unidad de un material. No se puede reutilizar el borrador con una unidad distinta.';
  end if;
  delete from public.document_lines where document_id=d.id;
  for row_data in select * from jsonb_to_recordset(p_lines) x(item_id uuid,quantity numeric,unit text) loop
    select * into item from public.items where id=row_data.item_id and company_id=w.company_id and is_active;
    if not found or row_data.quantity is null or row_data.quantity <= 0 or row_data.quantity::text in ('NaN','Infinity','-Infinity') then
      raise exception 'Material o cantidad inválida';
    end if;
    if row_data.quantity<>round(row_data.quantity,3) or row_data.quantity>1000000000
       or (public.normalize_sale_unit(item.unit)='un' and row_data.quantity<>trunc(row_data.quantity))
       or (row_data.unit is not null and public.normalize_sale_unit(item.unit) is distinct from public.normalize_sale_unit(row_data.unit)) then raise exception 'Cantidad o unidad inválida'; end if;
    v_order:=v_order+1;
    insert into public.document_lines(document_id,item_id,sku_snapshot,description,unit,quantity,line_order,unit_price,line_total,
      tax_pct,discount_pct,pricing_mode,suggested_unit_price,created_by)
      values(d.id,item.id,item.sku,public._internal_material_description(item.name,item.brand,item.model,item.attributes),item.unit,row_data.quantity,v_order,0,0,0,0,'MANUAL_PRICE',0,auth.uid());
  end loop;
end $$;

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
  if (w.service_id is not null and (j.id is null or j.status in ('DONE','CANCELLED') or j.archived_at is not null)) or d.status <> 'EMITIDO' then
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

create or replace function public.guard_work_material_document()
returns trigger language plpgsql security definer set search_path=public as $$
declare w public.work_material_withdrawals%rowtype; j public.service_jobs%rowtype; v_origin uuid;
begin
  v_origin := case when old.doc_type='REMITO_DEVOLUCION' then old.origin_document_id when new.doc_type='REMITO_DEVOLUCION' then new.origin_document_id else new.id end;
  select * into w from public.work_material_withdrawals where document_id=v_origin;
  if not found then
    if new.doc_type='REMITO' and new.internal_remito_type::text='MATERIALES_TRABAJO' and new.status='EMITIDO' then
      raise exception 'El retiro de materiales requiere un destino registrado';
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
  if w.service_id is not null and (j.id is null or j.status in ('DONE','CANCELLED') or j.archived_at is not null) then
    raise exception 'Reabrí el trabajo antes de modificar sus movimientos';
  end if;
  if new.doc_type='REMITO' and new.status='EMITIDO' and not exists(select 1 from public.technicians t where t.id=w.technician_id and t.company_id=w.company_id and t.is_active is not false) then raise exception 'El técnico ya no está activo'; end if;
  if new.doc_type='REMITO' and new.status='EMITIDO' and w.service_id is not null and not exists(select 1 from public.service_job_service_technicians a where a.company_id=w.company_id and a.service_id=w.service_id and a.technician_id=w.technician_id) then raise exception 'El técnico ya no está asignado al servicio'; end if;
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

create or replace function public.create_document_share_link(
  p_document_id uuid,
  p_expires_at timestamptz default null
)
returns public.document_share_links
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_doc public.documents%rowtype;
  v_link public.document_share_links%rowtype;
begin
  if v_actor is null then raise exception 'Debes iniciar sesion para compartir documentos'; end if;

  select * into v_doc from public.documents where id = p_document_id;
  if not found or v_doc.doc_type::text not in ('PRESUPUESTO', 'REMITO') then
    raise exception 'Documento no encontrado o no compartible';
  end if;
  if v_doc.customer_kind::text='INTERNO' or exists(select 1 from public.work_material_withdrawals w where w.document_id=v_doc.id) then
    raise exception 'Los retiros internos no tienen enlaces públicos';
  end if;
  if not public.is_company_member(v_actor, v_doc.company_id)
     or not public.has_company_permission(v_actor, v_doc.company_id, 'documents.print') then
    raise exception 'No tienes permisos para compartir este documento';
  end if;

  select * into v_link
  from public.document_share_links
  where document_id = p_document_id and enabled
    and (expires_at is null or expires_at > now())
  order by created_at desc limit 1;
  if found then return v_link; end if;

  insert into public.document_share_links(company_id, document_id, token, expires_at, created_by)
  values (
    v_doc.company_id,
    v_doc.id,
    replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
    p_expires_at,
    v_actor
  )
  returning * into v_link;
  return v_link;
end;
$$;

grant execute on function public.create_document_share_link(uuid, timestamptz) to authenticated;

notify pgrst,'reload schema';
commit;
