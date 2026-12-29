-- Smart purchases phase 2: private source evidence and explicit reviewed receipt.
begin;
create table public.purchase_intakes (
 id uuid primary key, company_id uuid not null references public.companies(id),
 supplier_id uuid not null references public.suppliers(id), purchase_order_id uuid references public.supplier_purchase_orders(id),
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 status text not null default 'DRAFT' check(status in ('DRAFT','RECEIVED','CANCELLED')), revision integer not null default 0,
 file_name text not null, file_mime text not null check(file_mime in ('application/pdf','image/jpeg','image/png','image/webp')),
 file_size integer not null check(file_size between 1 and 20971520),
 file_sha256 text not null check(file_sha256 ~ '^[0-9a-f]{64}$'), source_path text not null unique, file_confirmed boolean not null default false,
 document_type text default 'REMITO' check(document_type in ('REMITO','FACTURA','OTRO')), document_number text, document_date date,
 document_key text, extracted_text text check(length(extracted_text)<=200000), extraction_complete boolean not null default false,
 reviewed_lines jsonb not null default '[]'::jsonb check(jsonb_typeof(reviewed_lines)='array'),
 receipt_id uuid references public.purchase_order_receipts(id), received_at timestamptz,
 unique(company_id,file_sha256), check((status='RECEIVED' and receipt_id is not null and document_key is not null and received_at is not null) or (status<>'RECEIVED' and receipt_id is null))
);
create unique index purchase_intake_document_key on public.purchase_intakes(company_id,supplier_id,document_type,document_key) where status='RECEIVED';
create index purchase_intake_order_idx on public.purchase_intakes(company_id,purchase_order_id,created_at desc);
create index purchase_intake_supplier_idx on public.purchase_intakes(company_id,supplier_id,created_at desc);
alter table public.purchase_intakes enable row level security;
revoke all on public.purchase_intakes from public,anon,authenticated;

-- Private bucket; do not take over an existing public or differently configured bucket.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('purchase-evidence','purchase-evidence',false,20971520,array['application/pdf','image/jpeg','image/png','image/webp'])
 on conflict(id) do nothing;
do $$begin
 if not exists(select 1 from storage.buckets where id='purchase-evidence' and not public and file_size_limit=20971520
  and allowed_mime_types @> array['application/pdf','image/jpeg','image/png','image/webp']::text[]
  and allowed_mime_types <@ array['application/pdf','image/jpeg','image/png','image/webp']::text[])
 then raise exception 'El depósito de comprobantes no tiene la configuración privada esperada';end if;
end $$;

create function public._purchase_intake_access(p_company uuid,p_edit boolean)
returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select coalesce(auth.uid() is not null and public.is_company_operable(p_company)
  and public.is_company_member(auth.uid(),p_company)
  and public.has_company_permission(auth.uid(),p_company,'suppliers.view')
  and public.has_company_permission(auth.uid(),p_company,'stock.view')
  and (not p_edit or (coalesce(auth.jwt()->>'is_impersonation','false')<>'true'
    and public.has_company_permission(auth.uid(),p_company,'suppliers.edit') and public.has_company_permission(auth.uid(),p_company,'stock.edit'))),false)
$$;
revoke all on function public._purchase_intake_access(uuid,boolean) from public,anon,authenticated;

create function public.purchase_evidence_object_access(p_path text,p_write boolean)
returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select exists(select 1 from public.purchase_intakes i where i.source_path=p_path
   and public._purchase_intake_access(i.company_id,p_write)
   and (not p_write or (i.status='DRAFT' and not i.file_confirmed)))
$$;
revoke all on function public.purchase_evidence_object_access(text,boolean) from public,anon,authenticated;
grant execute on function public.purchase_evidence_object_access(text,boolean) to authenticated;
create policy purchase_evidence_read on storage.objects for select to authenticated
 using(bucket_id='purchase-evidence' and public.purchase_evidence_object_access(name,false));
create policy purchase_evidence_upload on storage.objects for insert to authenticated
 with check(bucket_id='purchase-evidence' and public.purchase_evidence_object_access(name,true));
-- No update, delete, or public URL policy for source evidence.

create function public.create_purchase_intake(p_company_id uuid,p_intake_id uuid,p_supplier_id uuid,p_order_id uuid,
 p_file_name text,p_mime text,p_size integer,p_sha256 text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare r public.purchase_intakes; v_path text;
begin
 if not public._purchase_intake_access(p_company_id,true) then raise exception 'Sin permiso para cargar compras' using errcode='42501';end if;
 if p_intake_id is null or p_file_name is null or length(p_file_name) not between 1 and 250 or p_mime is null or p_mime not in ('application/pdf','image/jpeg','image/png','image/webp')
 or p_size is null or p_size not between 1 and 20971520 or p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$'
 then raise exception 'Archivo inválido (PDF, JPG, PNG o WEBP de hasta 20 MB)' using errcode='22023';end if;
 if not exists(select 1 from public.suppliers where id=p_supplier_id and company_id=p_company_id and is_active) then raise exception 'Proveedor no disponible' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_company_id::text||':'||p_sha256,0));
 select * into r from public.purchase_intakes where company_id=p_company_id and file_sha256=p_sha256;
 if found then return jsonb_build_object('intake',to_jsonb(r),'replayed',true,'same_context',r.supplier_id=p_supplier_id and r.purchase_order_id is not distinct from p_order_id);end if;
 if p_order_id is not null and not exists(select 1 from public.supplier_purchase_orders where id=p_order_id and company_id=p_company_id and supplier_id=p_supplier_id and status='SENT' and receipt_status in ('NONE','PARTIAL')) then
  raise exception 'La orden no admite una recepción de ese proveedor' using errcode='22023';end if;
 v_path:=p_company_id::text||'/'||p_intake_id::text||'/'||p_sha256||case p_mime when 'application/pdf' then '.pdf' when 'image/png' then '.png' when 'image/webp' then '.webp' else '.jpg' end;
 insert into public.purchase_intakes(id,company_id,supplier_id,purchase_order_id,created_by,file_name,file_mime,file_size,file_sha256,source_path)
 values(p_intake_id,p_company_id,p_supplier_id,p_order_id,auth.uid(),p_file_name,p_mime,p_size,p_sha256,v_path) returning * into r;
 return jsonb_build_object('intake',to_jsonb(r),'replayed',false,'same_context',true);
end $$;

create function public.confirm_purchase_evidence(p_company_id uuid,p_intake_id uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,storage as $$
declare r public.purchase_intakes; actual_size text;
begin
 if not public._purchase_intake_access(p_company_id,true) then raise exception 'Sin permiso' using errcode='42501';end if;
 select * into r from public.purchase_intakes where id=p_intake_id and company_id=p_company_id for update;
 if not found then raise exception 'Comprobante no disponible' using errcode='42501';end if;
 if r.file_confirmed then return to_jsonb(r);end if;
 if r.status<>'DRAFT' then raise exception 'Comprobante no editable';end if;
 select metadata->>'size' into actual_size from storage.objects where bucket_id='purchase-evidence' and name=r.source_path;
 if not found or actual_size is null or actual_size !~ '^\d+$' or actual_size::numeric<>r.file_size then raise exception 'No se verificó el archivo original';end if;
 update public.purchase_intakes set file_confirmed=true,updated_at=now() where id=r.id returning * into r;
 return to_jsonb(r);
end $$;

create function public.list_purchase_intakes(p_company_id uuid,p_order_id uuid default null,p_supplier_id uuid default null,p_page integer default 1,p_page_size integer default 20)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare result jsonb;
begin
 if not public._purchase_intake_access(p_company_id,false) then raise exception 'Sin permiso' using errcode='42501';end if;
 if p_page<1 or p_page_size not between 1 and 100 then raise exception 'Paginación inválida';end if;
 with filtered as (select id,supplier_id,purchase_order_id,status,revision,file_name,file_mime,file_size,file_confirmed,document_type,document_number,document_date,receipt_id,created_at,updated_at,received_at
   from public.purchase_intakes where company_id=p_company_id and purchase_order_id is not distinct from p_order_id and (p_supplier_id is null or supplier_id=p_supplier_id)),
 page as (select * from filtered order by created_at desc,id desc limit p_page_size offset (p_page-1)::bigint*p_page_size)
 select jsonb_build_object('rows',coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc,id desc) from page),'[]'),'total',(select count(*) from filtered)) into result;
 return result;
end $$;
create function public.get_purchase_intake(p_company_id uuid,p_intake_id uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare r public.purchase_intakes;
begin
 if not public._purchase_intake_access(p_company_id,false) then raise exception 'Sin permiso' using errcode='42501';end if;
 select * into r from public.purchase_intakes where company_id=p_company_id and id=p_intake_id;
 if not found then raise exception 'Comprobante no disponible' using errcode='42501';end if;return to_jsonb(r);
end $$;

create function public.save_purchase_intake_review(p_company_id uuid,p_intake_id uuid,p_revision integer,p_document_type text,p_document_number text,p_document_date date,p_extracted_text text,p_extraction_complete boolean,p_lines jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare r public.purchase_intakes;
begin
 if not public._purchase_intake_access(p_company_id,true) then raise exception 'Sin permiso' using errcode='42501';end if;
 if p_document_type is null or p_document_type not in ('REMITO','FACTURA','OTRO') or length(coalesce(p_document_number,''))>100
 or length(coalesce(p_extracted_text,''))>200000 or p_extraction_complete is null or jsonb_typeof(p_lines) is distinct from 'array'
 or jsonb_array_length(p_lines)>500 or octet_length(p_lines::text)>1000000 then raise exception 'Datos de revisión inválidos' using errcode='22023';end if;
 select * into r from public.purchase_intakes where id=p_intake_id and company_id=p_company_id for update;
 if not found or r.status<>'DRAFT' or r.revision<>p_revision or not r.file_confirmed then raise exception 'El comprobante cambió o falta el original; volvé a consultarlo' using errcode='40001';end if;
 update public.purchase_intakes set document_type=p_document_type,document_number=nullif(btrim(p_document_number),''),document_date=p_document_date,
  extracted_text=p_extracted_text,extraction_complete=p_extraction_complete,reviewed_lines=p_lines,revision=revision+1,updated_at=now() where id=r.id returning * into r;
 return to_jsonb(r);
end $$;

create function public.change_purchase_intake_draft_status(p_company_id uuid,p_intake_id uuid,p_revision integer,p_reopen boolean) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare r public.purchase_intakes;
begin
 if not public._purchase_intake_access(p_company_id,true) then raise exception 'Sin permiso' using errcode='42501';end if;
 select * into r from public.purchase_intakes where id=p_intake_id and company_id=p_company_id for update;
 if not found or r.revision<>p_revision or p_reopen is null or (p_reopen and r.status<>'CANCELLED') or (not p_reopen and r.status<>'DRAFT') then raise exception 'Estado o revisión inválidos' using errcode='40001';end if;
 update public.purchase_intakes set status=case when p_reopen then 'DRAFT' else 'CANCELLED' end,revision=revision+1,updated_at=now() where id=r.id returning * into r;
 return to_jsonb(r);
end $$;

-- Only reviewed receipts may represent an unknown cost; null is distinct from zero.
alter table public.purchase_order_receipts
 add column source_kind text not null default 'ORDER' check(source_kind in ('ORDER','DIRECT')),
 add column intake_id uuid unique references public.purchase_intakes(id),
 add column supplier_id uuid references public.suppliers(id),
 add column supplier_name_snapshot text,
 alter column purchase_order_id drop not null,
 add constraint purchase_receipts_company_identity unique(company_id,id),
 add constraint purchase_receipt_source_valid check(
 (source_kind='ORDER' and purchase_order_id is not null) or
 (source_kind='DIRECT' and purchase_order_id is null and intake_id is not null and supplier_id is not null and supplier_name_snapshot is not null));
alter table public.purchase_order_receipt_lines
 alter column purchase_order_id drop not null,alter column order_line_id drop not null,
 alter column net_cost_per_order_unit drop not null,alter column exchange_rate drop not null,alter column unit_cost_ars drop not null,
 alter column quantity type numeric using quantity::numeric,
 add column source_line_id uuid,add column source_page integer,add column source_description text,add column source_supplier_code text,
 add constraint purchase_receipt_line_header_fk foreign key(company_id,receipt_id) references public.purchase_order_receipts(company_id,id),
 add constraint purchase_receipt_line_source_valid check((purchase_order_id is null and order_line_id is null) or (purchase_order_id is not null and order_line_id is not null)),
 add constraint purchase_receipt_line_cost_pair check((net_cost_per_order_unit is null and unit_cost_ars is null) or (net_cost_per_order_unit is not null and unit_cost_ars is not null and exchange_rate is not null));
create unique index purchase_receipt_lines_source_id on public.purchase_order_receipt_lines(receipt_id,source_line_id) where source_line_id is not null;

create or replace function public.register_purchase_order_receipt(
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
    currency text,net_cost_per_order_unit numeric,exchange_rate numeric,unknown_confirmed boolean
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
      or (v_row.net_cost_per_order_unit is null and v_row.unknown_confirmed is distinct from true)
      or (v_row.net_cost_per_order_unit is not null and (v_row.net_cost_per_order_unit<0 or v_row.net_cost_per_order_unit>1000000000000 or v_row.exchange_rate is null))
      or (v_row.exchange_rate is not null and (v_row.exchange_rate<=0 or v_row.exchange_rate>1000000000))
      or (v_row.currency='ARS' and v_row.exchange_rate is not null and v_row.exchange_rate<>1)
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


create function public.confirm_purchase_intake(p_company_id uuid,p_intake_id uuid,p_revision integer)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,storage as $$
declare r public.purchase_intakes; v_order public.supplier_purchase_orders; v_item public.items; v_receipt public.purchase_order_receipts;
 v_row record; v_document_key text; v_rows jsonb:='[]'::jsonb; v_rate numeric; v_stock_qty numeric; v_cost numeric; v_move uuid; v_supplier_name text;
begin
 if not public._purchase_intake_access(p_company_id,true) then raise exception 'Sin permiso para confirmar compras' using errcode='42501';end if;
 select * into r from public.purchase_intakes where company_id=p_company_id and id=p_intake_id for update;
 if not found then raise exception 'Comprobante no disponible' using errcode='42501';end if;
 if r.status='RECEIVED' then return jsonb_build_object('intake',to_jsonb(r),'replayed',true);end if;
 if r.status<>'DRAFT' or r.revision<>p_revision or not r.file_confirmed or not exists(select 1 from storage.objects where bucket_id='purchase-evidence' and name=r.source_path)
 then raise exception 'El borrador cambió o no tiene un original verificado' using errcode='40001';end if;
 if jsonb_array_length(r.reviewed_lines) not between 1 and 500 then raise exception 'Revisá al menos un renglón';end if;
 v_document_key:=regexp_replace(upper(coalesce(r.document_number,'')),'[^[:alnum:]]','','g');
 if v_document_key='' then raise exception 'Confirmá número o referencia del comprobante';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_company_id::text||':'||r.supplier_id::text||':'||r.document_type||':'||v_document_key,0));
 if exists(select 1 from public.purchase_intakes where company_id=p_company_id and supplier_id=r.supplier_id and document_type=r.document_type and document_key=v_document_key and status='RECEIVED' and id<>r.id)
 then raise exception 'Este comprobante ya registró stock';end if;
 select name into v_supplier_name from public.suppliers where id=r.supplier_id and company_id=p_company_id and is_active;
 if not found then raise exception 'Proveedor no disponible';end if;
 if r.purchase_order_id is not null then
  select * into v_order from public.supplier_purchase_orders where company_id=p_company_id and id=r.purchase_order_id and supplier_id=r.supplier_id for update;
  if not found or v_order.status<>'SENT' or v_order.receipt_status not in ('NONE','PARTIAL') then raise exception 'La orden cambió o está cerrada';end if;
 end if;
 if exists(select 1 from jsonb_to_recordset(r.reviewed_lines) x(source_line_id uuid) group by source_line_id having count(*)>1 or source_line_id is null)
 then raise exception 'Renglones duplicados o sin identidad';end if;
 -- Validate each reviewed line and map existing products or create explicitly requested new ones. No guessed match.
 for v_row in select * from jsonb_to_recordset(r.reviewed_lines) x(
   source_line_id uuid,order_line_id uuid,item_id uuid,new_item jsonb,supplier_code text,description text,
   quantity numeric,conversion_factor numeric,stock_unit text,sku text,currency text,
   net_cost_per_order_unit numeric,exchange_rate numeric,source_page integer,verified boolean,save_alias boolean,unknown_confirmed boolean
 ) order by coalesce(item_id,'00000000-0000-0000-0000-000000000000'::uuid),coalesce(supplier_code,''),source_line_id loop
   if v_row.verified is distinct from true or nullif(btrim(v_row.description),'') is null or length(v_row.description)>1000
      or length(coalesce(v_row.supplier_code,''))>150 or (v_row.source_page is not null and v_row.source_page<1)
      or v_row.quantity is null or v_row.quantity<=0 or v_row.quantity>1000000000
      or v_row.conversion_factor is null or v_row.conversion_factor<=0 or v_row.conversion_factor>1000000000
      or v_row.conversion_factor<>round(v_row.conversion_factor,6) or v_row.currency not in ('ARS','USD') or v_row.currency is null
      or (v_row.net_cost_per_order_unit is null and v_row.unknown_confirmed is distinct from true)
      or (v_row.net_cost_per_order_unit is not null and (v_row.net_cost_per_order_unit<0 or v_row.net_cost_per_order_unit>1000000000000))
      or (v_row.exchange_rate is not null and (v_row.exchange_rate<=0 or v_row.exchange_rate>1000000000))
      or (v_row.currency='ARS' and v_row.exchange_rate is not null and v_row.exchange_rate<>1)
      or (v_row.currency='USD' and v_row.net_cost_per_order_unit is not null and v_row.exchange_rate is null)
   then raise exception 'Hay renglones sin revisar o con cantidad/costo/moneda inválidos' using errcode='22023';end if;
   if r.purchase_order_id is not null and (v_row.order_line_id is null or v_row.quantity<>trunc(v_row.quantity)) then raise exception 'Confirmá los renglones y cantidades de la orden';end if;
   if r.purchase_order_id is null and v_row.order_line_id is not null then raise exception 'La compra directa no puede usar renglones de otra orden';end if;
   if nullif(btrim(v_row.supplier_code),'') is not null then
     perform pg_advisory_xact_lock(hashtextextended(p_company_id::text||':'||r.supplier_id::text||':'||lower(btrim(v_row.supplier_code)),0));
   end if;
   if v_row.item_id is null then
     if jsonb_typeof(v_row.new_item) is distinct from 'object' or nullif(btrim(v_row.new_item->>'name'),'') is null
       or v_row.new_item->>'unit' is null then raise exception 'Vinculá el producto o aprobá explícitamente el alta';end if;
     if nullif(btrim(v_row.supplier_code),'') is not null and exists(select 1 from public.item_aliases al where al.company_id=p_company_id and al.supplier_id=r.supplier_id and al.is_supplier_code and lower(btrim(al.alias))=lower(btrim(v_row.supplier_code))) then
       raise exception 'El código de proveedor ya está vinculado. Revisá el producto existente antes de crear otro.';end if;
     v_item:=public.create_item_complete(p_company_id,v_row.source_line_id,
      jsonb_build_object('name',btrim(v_row.new_item->>'name'),'unit',v_row.new_item->>'unit','sku',coalesce(v_row.new_item->>'sku',''),
        'category',v_row.new_item->>'category','brand',v_row.new_item->>'brand','supplier',v_supplier_name,'supplier_id',r.supplier_id),
      null,0,'[]'::jsonb,'{}'::jsonb);
   else
     if v_row.new_item is not null and v_row.new_item<>'null'::jsonb then raise exception 'Elegí un producto existente o uno nuevo, no ambos';end if;
     select * into v_item from public.items where company_id=p_company_id and id=v_row.item_id and is_active;
     if not found or v_item.sku is distinct from v_row.sku or v_item.unit is distinct from v_row.stock_unit then raise exception 'Verificá SKU y unidad vigente';end if;
   end if;
   if nullif(btrim(v_row.supplier_code),'') is not null and (v_row.item_id is null or coalesce(v_row.save_alias,false)) then
     if exists(select 1 from public.item_aliases al where al.company_id=p_company_id and al.supplier_id=r.supplier_id and al.is_supplier_code
       and lower(btrim(al.alias))=lower(btrim(v_row.supplier_code)) and al.item_id<>v_item.id) then raise exception 'Código de proveedor ambiguo; resolver vínculo';end if;
     if not exists(select 1 from public.item_aliases al where al.company_id=p_company_id and al.supplier_id=r.supplier_id and al.is_supplier_code
       and lower(btrim(al.alias))=lower(btrim(v_row.supplier_code)) and al.item_id=v_item.id) then
       insert into public.item_aliases(company_id,item_id,alias,is_supplier_code,supplier_id,created_by)
        values(p_company_id,v_item.id,lower(btrim(v_row.supplier_code)),true,r.supplier_id,auth.uid());
     end if;
   end if;
   v_stock_qty:=v_row.quantity*v_row.conversion_factor;
   if v_stock_qty<>round(v_stock_qty,3) or (public.normalize_sale_unit(v_item.unit)='un' and v_stock_qty<>trunc(v_stock_qty)) then raise exception 'Cantidad de stock incompatible con unidad';end if;
   v_rate:=case when v_row.currency='ARS' then 1 else v_row.exchange_rate end;
   v_rows:=v_rows||jsonb_build_array(jsonb_build_object('source_line_id',v_row.source_line_id,'order_line_id',v_row.order_line_id,'item_id',v_item.id,
      'sku',v_item.sku,'name',v_item.name,'stock_unit',v_item.unit,'quantity',v_row.quantity,'conversion_factor',v_row.conversion_factor,
      'currency',v_row.currency,'net_cost_per_order_unit',v_row.net_cost_per_order_unit,'exchange_rate',v_rate,'unknown_confirmed',v_row.unknown_confirmed,'source_page',v_row.source_page,'description',v_row.description,'supplier_code',v_row.supplier_code));
 end loop;
 if r.purchase_order_id is not null then
   v_receipt:=public.register_purchase_order_receipt(p_company_id,r.purchase_order_id,r.id,r.document_type||' '||btrim(r.document_number),v_rows);
   update public.purchase_order_receipts set intake_id=r.id,supplier_id=r.supplier_id,supplier_name_snapshot=v_supplier_name where id=v_receipt.id;
   update public.purchase_order_receipt_lines rl set source_line_id=x.source_line_id,source_page=x.source_page,source_description=x.description,source_supplier_code=x.supplier_code
   from jsonb_to_recordset(v_rows) x(order_line_id uuid,source_line_id uuid,source_page integer,description text,supplier_code text)
   where rl.company_id=p_company_id and rl.receipt_id=v_receipt.id and rl.order_line_id=x.order_line_id;
 else
   perform 1 from public.items i where i.company_id=p_company_id and i.id in(select x.item_id from jsonb_to_recordset(v_rows)x(item_id uuid)) order by i.id for update;
   insert into public.purchase_order_receipts(company_id,purchase_order_id,request_id,request_payload,reference,received_by,source_kind,intake_id,supplier_id,supplier_name_snapshot)
   values(p_company_id,null,r.id,jsonb_build_object('intake_id',r.id,'lines',v_rows),r.document_type||' '||btrim(r.document_number),auth.uid(),'DIRECT',r.id,r.supplier_id,v_supplier_name) returning * into v_receipt;
   for v_row in select * from jsonb_to_recordset(v_rows)x(source_line_id uuid,item_id uuid,sku text,name text,stock_unit text,quantity numeric,conversion_factor numeric,currency text,
     net_cost_per_order_unit numeric,exchange_rate numeric,source_page integer,description text,supplier_code text) order by item_id,source_line_id loop
     v_stock_qty:=v_row.quantity*v_row.conversion_factor;v_cost:=v_row.net_cost_per_order_unit*v_row.exchange_rate/v_row.conversion_factor;
     insert into public.stock_movements(company_id,item_id,type,quantity,unit_cost_ars,purchase_supplier,reference,notes,created_by)
     values(p_company_id,v_row.item_id,'IN',v_stock_qty,v_cost,v_supplier_name,'Compra directa · '||r.document_type||' '||btrim(r.document_number),v_row.description,auth.uid()) returning id into v_move;
     insert into public.purchase_order_receipt_lines(company_id,purchase_order_id,receipt_id,order_line_id,item_id,item_sku_snapshot,item_name_snapshot,stock_unit_snapshot,
       quantity,conversion_factor,stock_quantity,currency,net_cost_per_order_unit,exchange_rate,unit_cost_ars,movement_id,source_line_id,source_page,source_description,source_supplier_code)
     values(p_company_id,null,v_receipt.id,null,v_row.item_id,v_row.sku,v_row.name,v_row.stock_unit,v_row.quantity,v_row.conversion_factor,v_stock_qty,v_row.currency,
       v_row.net_cost_per_order_unit,v_row.exchange_rate,v_cost,v_move,v_row.source_line_id,v_row.source_page,v_row.description,v_row.supplier_code);
   end loop;
 end if;
 update public.purchase_intakes set status='RECEIVED',document_key=v_document_key,receipt_id=v_receipt.id,received_at=clock_timestamp(),revision=revision+1,updated_at=now()
 where id=r.id returning * into r;
 return jsonb_build_object('intake',to_jsonb(r),'replayed',false);
end $$;

-- Source links also include verified direct purchases; not a synthetic order number.
create or replace function public.list_item_purchase_lot_sources(p_company_id uuid,p_item_id uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
begin
 if auth.uid() is null or not coalesce(public.is_company_operable(p_company_id),false)
  or not coalesce(public.is_company_member(auth.uid(),p_company_id),false)
  or not coalesce(public.has_company_permission(auth.uid(),p_company_id,'stock.view'),false)
  or not coalesce(public.has_company_permission(auth.uid(),p_company_id,'suppliers.view'),false)
 then raise exception 'Sin permiso para consultar compras' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('lot_id',l.id,'order_id',o.id,'order_number',o.order_number,
  'receipt_id',r.id,'intake_id',r.intake_id,'reference',r.reference,'supplier',coalesce(r.supplier_name_snapshot,o.supplier_name_snapshot,l.supplier),'currency',rl.currency,
  'net_cost_per_order_unit',rl.net_cost_per_order_unit,'exchange_rate',rl.exchange_rate,'conversion_factor',rl.conversion_factor)
  order by l.acquired_at,l.id)
 from public.stock_cost_lots l
 join public.purchase_order_receipt_lines rl on rl.movement_id=l.movement_id and rl.company_id=l.company_id and rl.item_id=l.item_id
 join public.purchase_order_receipts r on r.id=rl.receipt_id and r.company_id=l.company_id
 left join public.supplier_purchase_orders o on o.id=r.purchase_order_id and o.company_id=l.company_id
 where l.company_id=p_company_id and l.item_id=p_item_id),'[]'::jsonb);
end $$;

revoke all on function public.create_purchase_intake(uuid,uuid,uuid,uuid,text,text,integer,text),public.confirm_purchase_evidence(uuid,uuid),
 public.list_purchase_intakes(uuid,uuid,uuid,integer,integer),public.get_purchase_intake(uuid,uuid),
 public.save_purchase_intake_review(uuid,uuid,integer,text,text,date,text,boolean,jsonb),public.change_purchase_intake_draft_status(uuid,uuid,integer,boolean),
 public.confirm_purchase_intake(uuid,uuid,integer),public.list_item_purchase_lot_sources(uuid,uuid) from public,anon,authenticated;
grant execute on function public.create_purchase_intake(uuid,uuid,uuid,uuid,text,text,integer,text),public.confirm_purchase_evidence(uuid,uuid),
 public.list_purchase_intakes(uuid,uuid,uuid,integer,integer),public.get_purchase_intake(uuid,uuid),
 public.save_purchase_intake_review(uuid,uuid,integer,text,text,date,text,boolean,jsonb),public.change_purchase_intake_draft_status(uuid,uuid,integer,boolean),
 public.confirm_purchase_intake(uuid,uuid,integer),public.list_item_purchase_lot_sources(uuid,uuid) to authenticated;
create function public.suggest_purchase_intake_items(p_company_id uuid,p_supplier_id uuid,p_codes text[])
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
begin
 if not public._purchase_intake_access(p_company_id,false) then raise exception 'Sin permiso' using errcode='42501';end if;
 if p_codes is null or cardinality(p_codes)>500 or not exists(select 1 from public.suppliers where company_id=p_company_id and id=p_supplier_id and is_active) then
  raise exception 'Consulta inválida';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('code',q.code,'item_id',i.id,'sku',i.sku,'name',i.name,'unit',i.unit) order by q.code,i.id)
 from (select distinct lower(btrim(code)) code from unnest(p_codes) code where length(btrim(code)) between 1 and 150) q
 join public.item_aliases a on a.company_id=p_company_id and a.supplier_id=p_supplier_id and a.is_supplier_code and lower(btrim(a.alias))=q.code
 join public.items i on i.company_id=p_company_id and i.id=a.item_id and i.is_active),'[]'::jsonb);
end $$;
revoke all on function public.suggest_purchase_intake_items(uuid,uuid,text[]) from public,anon,authenticated;
grant execute on function public.suggest_purchase_intake_items(uuid,uuid,text[]) to authenticated;

notify pgrst,'reload schema';
commit;
