-- Commercial identity for new internal material lines. No historical rewrite.
begin;
create function public._clean_item_commercial_part(p_value text)
returns text language sql immutable parallel safe set search_path=pg_catalog,public as $$
 select case when lower(v) in ('','nan','null','undefined') then null else v end
 from (select btrim(regexp_replace(replace(coalesce(p_value,''),chr(160),' '),'[[:space:]]+',' ','g')) v) q
$$;
revoke all on function public._clean_item_commercial_part(text) from public,anon,authenticated;

-- Match buildItemDisplayName(): clean exact duplicate brand/model/details, canonical
-- arrays (including []) replace legacy attributes, only commercial values participate.
-- Preserve the old formatter for callers that used the four-argument signature.
create function public._item_commercial_description(p_name text,p_brand text,p_model text,p_attributes text,p_characteristics jsonb)
returns text language plpgsql immutable set search_path=pg_catalog,public as $$
declare
 v_name text:=public._clean_item_commercial_part(p_name);
 v_canonical boolean:=coalesce(jsonb_typeof(p_characteristics)='array',false);
 v_parts text[]:='{}'; v_seen text[]:='{}'; v_detail text; v_part text; v_value text; c jsonb;
begin
 if v_name is not null then v_seen:=array_append(v_seen,lower(v_name));end if;
 foreach v_detail in array array[p_brand,p_model] loop
  v_part:=public._clean_item_commercial_part(v_detail);
  if v_part is not null and not lower(v_part)=any(v_seen) then
   v_parts:=array_append(v_parts,v_part);v_seen:=array_append(v_seen,lower(v_part));
  end if;
 end loop;
 if v_canonical then
  for c in select value from jsonb_array_elements(p_characteristics)
   where value->'commercial'='true'::jsonb
   order by (value->>'order')::integer,value->>'key'
  loop
   v_value:=concat_ws(' ',
    nullif(regexp_replace(replace(c->>'value',chr(160),' '),'^[[:space:]]+|[[:space:]]+$','','g'),''),
    nullif(regexp_replace(replace(c->>'unit',chr(160),' '),'^[[:space:]]+|[[:space:]]+$','','g'),''));
   -- Skip only the exact complete-token value already in the canonical name.
   if v_value='' or strpos(' '||lower(coalesce(v_name,''))||' ',' '||lower(v_value)||' ')>0 then continue;end if;
   v_part:=public._clean_item_commercial_part(btrim(c->>'label')||': '||v_value);
   if v_part is not null and not lower(v_part)=any(v_seen) then
    v_parts:=array_append(v_parts,v_part);v_seen:=array_append(v_seen,lower(v_part));
   end if;
  end loop;
 else
  foreach v_detail in array string_to_array(coalesce(p_attributes,''),'|') loop
   v_part:=public._clean_item_commercial_part(v_detail);
   if v_part is not null and not lower(v_part)=any(v_seen) then
    v_parts:=array_append(v_parts,v_part);v_seen:=array_append(v_seen,lower(v_part));
   end if;
  end loop;
 end if;
 if cardinality(v_parts)=0 then return coalesce(v_name,'Item sin nombre');end if;
 return coalesce(v_name,'Item sin nombre')||case when v_canonical then ' · '||array_to_string(v_parts,' · ') else ' - '||array_to_string(v_parts,' | ') end;
end $$;
revoke all on function public._item_commercial_description(text,text,text,text,jsonb) from public,anon,authenticated;

-- Additive picker RPC: identical permission/stock calculation; v2 contains only the
-- supplied canonical fields, never a guessed commercial snapshot.
create function public.search_internal_material_items_v2(p_company_id uuid,p_query text,p_limit integer default 20)
returns table(id uuid,name text,sku text,unit text,brand text,model text,attributes text,stock numeric,characteristics_v2 jsonb)
language sql stable security invoker set search_path=pg_catalog,public as $$
 select i.id,i.name,i.sku,i.unit,i.brand,i.model,i.attributes,
 coalesce((select sum(public.stock_quantity_delta(m.type::text,m.quantity)) from public.stock_movements m where m.company_id=p_company_id and m.item_id=i.id),0),
 i.characteristics_v2
 from public.search_items_v2(p_company_id,p_query,greatest(1,least(coalesce(p_limit,20),50))) i
 where public.is_company_member(auth.uid(),p_company_id) and public.has_company_permission(auth.uid(),p_company_id,'stock.view')
$$;
revoke all on function public.search_internal_material_items_v2(uuid,text,integer) from public,anon;
grant execute on function public.search_internal_material_items_v2(uuid,text,integer) to authenticated;


create or replace function public.save_work_material_lines(p_document_id uuid,p_lines jsonb)
returns void language plpgsql security definer set search_path=public as $$
declare w public.work_material_withdrawals%rowtype; d public.documents%rowtype; j public.service_jobs%rowtype;
  row_data record; item public.items%rowtype; v_order integer:=0;
  v_previous jsonb; v_identity jsonb;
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
  -- Editing quantities must not silently regenerate the commercial identity of a
  -- previously saved draft line. Reject ambiguous historical duplicate descriptions.
  if exists(select 1
    from public.document_lines l join jsonb_to_recordset(p_lines) x(item_id uuid) on x.item_id=l.item_id
    where l.document_id=d.id
    group by l.item_id having count(distinct (l.sku_snapshot,l.description,l.unit))>1)
  then raise exception 'El borrador tiene varias identidades para el mismo material. Revisalo antes de editar.';end if;
  select coalesce(jsonb_object_agg(l.item_id::text,jsonb_build_object('sku',l.sku_snapshot,'description',l.description,'unit',l.unit)),'{}'::jsonb)
    into v_previous from public.document_lines l where l.document_id=d.id and l.item_id is not null;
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
    v_identity:=v_previous->(item.id::text);
    insert into public.document_lines(document_id,item_id,sku_snapshot,description,unit,quantity,line_order,unit_price,line_total,
      tax_pct,discount_pct,pricing_mode,suggested_unit_price,created_by)
      values(d.id,item.id,
      case when v_identity is not null then v_identity->>'sku' else item.sku end,
      case when v_identity is not null then v_identity->>'description' else public._item_commercial_description(item.name,item.brand,item.model,item.attributes,item.characteristics_v2) end,
      case when v_identity is not null then v_identity->>'unit' else item.unit end,
      row_data.quantity,v_order,0,0,0,0,'MANUAL_PRICE',0,auth.uid());
  end loop;
end $$;

notify pgrst,'reload schema';
commit;
