-- Smart purchases phase 3: documents and actual landed cost, without any stock mutation.
begin;
create table public.purchase_cost_evidence (
 id uuid primary key, company_id uuid not null references public.companies(id),
 supplier_id uuid not null references public.suppliers(id), created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(), source_path text not null unique,
 file_name text not null, file_mime text not null check(file_mime in ('application/pdf','image/jpeg','image/png','image/webp')),
 file_size integer not null check(file_size between 1 and 20971520),
 file_sha256 text not null check(file_sha256 ~ '^[0-9a-f]{64}$'), file_confirmed boolean not null default false,
 unique(company_id,file_sha256)
);
alter table public.purchase_cost_evidence enable row level security;
revoke all on public.purchase_cost_evidence from public,anon,authenticated;
create function public.purchase_cost_evidence_access(p_path text,p_write boolean) returns boolean
language sql stable security definer set search_path=pg_catalog,public as $$
 select exists(select 1 from public.purchase_cost_evidence e where e.source_path=p_path
 and public._purchase_intake_access(e.company_id,p_write) and (not p_write or not e.file_confirmed))
$$;
revoke all on function public.purchase_cost_evidence_access(text,boolean) from public,anon,authenticated;
grant execute on function public.purchase_cost_evidence_access(text,boolean) to authenticated;
create policy purchase_cost_evidence_read on storage.objects for select to authenticated
 using(bucket_id='purchase-evidence' and public.purchase_cost_evidence_access(name,false));
create policy purchase_cost_evidence_upload on storage.objects for insert to authenticated
 with check(bucket_id='purchase-evidence' and public.purchase_cost_evidence_access(name,true));

create function public.create_purchase_cost_evidence(p_company_id uuid,p_id uuid,p_supplier_id uuid,p_name text,p_mime text,p_size integer,p_sha text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare e public.purchase_cost_evidence; i public.purchase_intakes; v_path text;
begin
 if not public._purchase_intake_access(p_company_id,true) then raise exception 'Sin permiso' using errcode='42501';end if;
 if p_id is null or p_name is null or length(p_name) not between 1 and 250 or p_mime is null or p_mime not in ('application/pdf','image/jpeg','image/png','image/webp')
 or p_size is null or p_size not between 1 and 20971520 or p_sha is null or p_sha !~ '^[0-9a-f]{64}$' then raise exception 'Archivo inválido';end if;
 if not exists(select 1 from public.suppliers where company_id=p_company_id and id=p_supplier_id and is_active) then raise exception 'Proveedor no disponible';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_company_id::text||':'||p_sha,0));
 select * into i from public.purchase_intakes where company_id=p_company_id and file_sha256=p_sha;
 if found then
  if i.supplier_id<>p_supplier_id or i.status<>'RECEIVED' or i.document_type<>'FACTURA' then raise exception 'El original ya pertenece a otro comprobante; revisá la recepción';end if;
  return jsonb_build_object('receipt_intake_id',i.id,'evidence',null,'replayed',true);
 end if;
 select * into e from public.purchase_cost_evidence where company_id=p_company_id and file_sha256=p_sha;
 if found then
  if e.supplier_id<>p_supplier_id then raise exception 'El original corresponde a otro proveedor';end if;
  return jsonb_build_object('receipt_intake_id',null,'evidence',to_jsonb(e),'replayed',true);
 end if;
 v_path:=p_company_id::text||'/costs/'||p_id::text||'/'||p_sha||case p_mime when 'application/pdf' then '.pdf' when 'image/png' then '.png' when 'image/webp' then '.webp' else '.jpg' end;
 insert into public.purchase_cost_evidence(id,company_id,supplier_id,created_by,source_path,file_name,file_mime,file_size,file_sha256)
 values(p_id,p_company_id,p_supplier_id,auth.uid(),v_path,p_name,p_mime,p_size,p_sha) returning * into e;
 return jsonb_build_object('receipt_intake_id',null,'evidence',to_jsonb(e),'replayed',false);
end $$;
create function public.confirm_purchase_cost_evidence(p_company_id uuid,p_id uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public,storage as $$
declare e public.purchase_cost_evidence; v_size text;
begin
 if not public._purchase_intake_access(p_company_id,true) then raise exception 'Sin permiso' using errcode='42501';end if;
 select * into e from public.purchase_cost_evidence where company_id=p_company_id and id=p_id for update;
 if not found then raise exception 'Original no disponible';end if;
 if e.file_confirmed then return to_jsonb(e);end if;
 select metadata->>'size' into v_size from storage.objects where bucket_id='purchase-evidence' and name=e.source_path;
 if not found or v_size is null or v_size !~ '^\d+$' or v_size::numeric<>e.file_size then raise exception 'No se verificó el archivo original';end if;
 update public.purchase_cost_evidence set file_confirmed=true where id=e.id returning * into e;
 return to_jsonb(e);
end $$;
create function public.guard_purchase_cost_file_duplicate() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if exists(select 1 from public.purchase_cost_evidence where company_id=new.company_id and file_sha256=new.file_sha256) then raise exception 'El archivo ya se reservó para confirmar costos, no para ingresar stock';end if;
 return new;
end $$;
revoke all on function public.guard_purchase_cost_file_duplicate() from public,anon,authenticated;
create trigger guard_purchase_cost_file_duplicate before insert on public.purchase_intakes for each row execute function public.guard_purchase_cost_file_duplicate();

create table public.purchase_cost_invoices (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
 supplier_id uuid not null references public.suppliers(id), invoice_key text not null, invoice_number text not null,
 receipt_intake_id uuid unique references public.purchase_intakes(id), cost_evidence_id uuid unique references public.purchase_cost_evidence(id),
 current_revision integer not null default 0, created_at timestamptz not null default now(),
 unique(company_id,supplier_id,invoice_key), check(num_nonnulls(receipt_intake_id,cost_evidence_id)=1)
);
create table public.purchase_cost_events (
 id uuid primary key, company_id uuid not null references public.companies(id), invoice_id uuid not null references public.purchase_cost_invoices(id),
 revision integer not null, issue_date date not null, currency text not null check(currency in ('ARS','USD')),
 exchange_rate numeric not null check(exchange_rate>0 and exchange_rate<'Infinity'::numeric),
 source_net numeric not null, source_vat numeric not null, source_supplier_charges numeric not null,
 net_ars numeric not null, vat_ars numeric not null, supplier_charges_ars numeric not null, outside_charges_ars numeric not null,
 expenses jsonb not null, correction_reason text, request_payload jsonb not null,
 created_at timestamptz not null default clock_timestamp(), created_by uuid not null references auth.users(id),
 unique(company_id,id),unique(invoice_id,revision)
);
create table public.purchase_cost_lot_bindings (
 lot_id uuid primary key references public.stock_cost_lots(id), invoice_id uuid not null references public.purchase_cost_invoices(id),
 receipt_line_id uuid not null unique references public.purchase_order_receipt_lines(id), company_id uuid not null references public.companies(id)
);
create table public.purchase_cost_external_refs (
 company_id uuid not null references public.companies(id), expense_key text not null,
 invoice_id uuid not null references public.purchase_cost_invoices(id), primary key(company_id,expense_key)
);
alter table public.purchase_cost_external_refs enable row level security;
revoke all on public.purchase_cost_external_refs from public,anon,authenticated;

create table public.purchase_cost_event_lines (
 event_id uuid not null references public.purchase_cost_events(id), lot_id uuid not null references public.purchase_cost_lot_bindings(lot_id),
 company_id uuid not null references public.companies(id), receipt_line_id uuid not null references public.purchase_order_receipt_lines(id),
 net_ars numeric not null, supplier_charges_ars numeric not null, outside_charges_ars numeric not null,
 received_qty numeric not null, balance_at_confirmation numeric not null, previous_unit_cost numeric,
 net_unit_cost numeric not null, landed_unit_cost numeric not null,
 primary key(event_id,lot_id)
);
create index purchase_cost_event_lines_lot_idx on public.purchase_cost_event_lines(lot_id,event_id);
alter table public.purchase_cost_invoices enable row level security;
alter table public.purchase_cost_events enable row level security;
alter table public.purchase_cost_lot_bindings enable row level security;
alter table public.purchase_cost_event_lines enable row level security;
revoke all on public.purchase_cost_invoices,public.purchase_cost_events,public.purchase_cost_lot_bindings,public.purchase_cost_event_lines from public,anon,authenticated;

-- Physical receipt and financial reconciliation share normalized invoice identity.
create function public.guard_posted_purchase_invoice_receipt() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if new.status='RECEIVED' and old.status<>'RECEIVED' and new.document_type='FACTURA' then
  if exists(select 1 from public.purchase_cost_invoices where company_id=new.company_id and supplier_id=new.supplier_id and invoice_key=new.document_key) then
   raise exception 'La factura ya está vinculada a costos de una recepción; no se debe ingresar stock otra vez';
  end if;
 end if;return new;
end $$;
revoke all on function public.guard_posted_purchase_invoice_receipt() from public,anon,authenticated;
create trigger guard_posted_purchase_invoice_receipt before update of status on public.purchase_intakes
 for each row execute function public.guard_posted_purchase_invoice_receipt();

create function public._current_purchase_cost_lots(p_company_id uuid)
returns table(lot_id uuid,event_id uuid,net_unit_cost numeric,landed_unit_cost numeric,revision integer)
language sql stable security definer set search_path=pg_catalog,public as $$
 select b.lot_id,e.id,l.net_unit_cost,l.landed_unit_cost,e.revision
 from public.purchase_cost_lot_bindings b join public.purchase_cost_invoices i on i.id=b.invoice_id and i.company_id=b.company_id
 join public.purchase_cost_events e on e.invoice_id=i.id and e.revision=i.current_revision and e.company_id=i.company_id
 join public.purchase_cost_event_lines l on l.event_id=e.id and l.lot_id=b.lot_id and l.company_id=b.company_id
 where b.company_id=p_company_id
$$;
revoke all on function public._current_purchase_cost_lots(uuid) from public,anon,authenticated;

create function public.post_purchase_cost_invoice(
 p_company_id uuid,p_supplier_id uuid,p_request_id uuid,p_receipt_intake_id uuid,p_cost_evidence_id uuid,
 p_number text,p_issue_date date,p_currency text,p_rate numeric,p_net numeric,p_vat numeric,p_supplier_charges numeric,
 p_expenses jsonb,p_lines jsonb,p_expected_revision integer default 0,p_correction_reason text default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,storage as $$
declare inv public.purchase_cost_invoices; e public.purchase_cost_events; row_data record; r record;
 v_key text; v_payload jsonb; v_net numeric; v_vat numeric; v_charges numeric; v_external numeric;
 v_balance numeric; v_prev numeric; v_revision integer; v_count integer;
begin
 if not public._purchase_intake_access(p_company_id,true) then raise exception 'Sin permiso de compras' using errcode='42501';end if;
 if p_request_id is null or p_number is null or length(p_number) not between 1 and 100 or p_issue_date is null or p_currency not in ('ARS','USD') or p_currency is null
  or p_rate is null or p_rate<=0 or p_rate>1e9 or (p_currency='ARS' and p_rate<>1) or p_expected_revision is null or p_expected_revision<0
  or num_nonnulls(p_receipt_intake_id,p_cost_evidence_id)<>1 or p_net is null or p_vat is null or p_supplier_charges is null
  or least(p_net,p_vat,p_supplier_charges)<0 or greatest(p_net,p_vat,p_supplier_charges)>1e12
  or p_net<>round(p_net,2) or p_vat<>round(p_vat,2) or p_supplier_charges<>round(p_supplier_charges,2)
  or jsonb_typeof(p_lines) is distinct from 'array' or jsonb_typeof(p_expenses) is distinct from 'array'
  or jsonb_array_length(p_lines) not between 1 and 500 or jsonb_array_length(p_expenses)>100 then raise exception 'Datos de factura o imputación inválidos';end if;
 v_key:=regexp_replace(upper(p_number),'[^[:alnum:]]','','g');if v_key='' then raise exception 'Número de factura obligatorio';end if;
 v_net:=round(p_net*p_rate,2);v_vat:=round(p_vat*p_rate,2);v_charges:=round(p_supplier_charges*p_rate,2);
 if exists(select 1 from jsonb_to_recordset(p_expenses) x(reference text,payee text,category text,amount_ars numeric,tax_ars numeric)
  where nullif(btrim(x.reference),'') is null or nullif(btrim(x.payee),'') is null or nullif(btrim(x.category),'') is null
    or length(x.reference)>150 or length(x.payee)>150 or length(x.category)>100 or x.amount_ars is null or x.amount_ars<0 or x.amount_ars>1e15 or round(x.amount_ars,2)<>x.amount_ars or coalesce(x.tax_ars,0)<0 or coalesce(x.tax_ars,0)>1e15 or round(coalesce(x.tax_ars,0),2)<>coalesce(x.tax_ars,0))
 then raise exception 'Cada gasto necesita importe, referencia y destinatario';end if;
 if exists(select 1 from jsonb_to_recordset(p_expenses) x(reference text,payee text) group by lower(btrim(x.reference)),lower(btrim(x.payee)) having count(*)>1) then raise exception 'Gasto repetido';end if;
 select coalesce(sum(amount_ars),0) into v_external from jsonb_to_recordset(p_expenses) x(amount_ars numeric);
 if exists(select 1 from jsonb_to_recordset(p_lines) x(receipt_line_id uuid,net_ars numeric,supplier_charges_ars numeric,outside_charges_ars numeric)
  where x.receipt_line_id is null or x.net_ars is null or x.supplier_charges_ars is null or x.outside_charges_ars is null
  or least(x.net_ars,x.supplier_charges_ars,x.outside_charges_ars)<0 or greatest(x.net_ars,x.supplier_charges_ars,x.outside_charges_ars)>1e15
  or x.net_ars<>round(x.net_ars,2) or x.supplier_charges_ars<>round(x.supplier_charges_ars,2) or x.outside_charges_ars<>round(x.outside_charges_ars,2))
 then raise exception 'Costos por renglón inválidos';end if;
 if exists(select 1 from jsonb_to_recordset(p_lines) x(receipt_line_id uuid) group by receipt_line_id having count(*)>1) then raise exception 'Renglón repetido';end if;
 if exists(select 1 from (select sum(net_ars) n,sum(supplier_charges_ars) g,sum(outside_charges_ars) x from jsonb_to_recordset(p_lines) x(net_ars numeric,supplier_charges_ars numeric,outside_charges_ars numeric)) t where t.n<>v_net or t.g<>v_charges or t.x<>v_external) then raise exception 'La imputación no coincide con los importes documentados';end if;
 v_payload:=jsonb_build_object('supplier',p_supplier_id,'receipt',p_receipt_intake_id,'evidence',p_cost_evidence_id,'number',v_key,'date',p_issue_date,'currency',p_currency,'rate',p_rate,'net',p_net,'vat',p_vat,'supplierCharges',p_supplier_charges,'expenses',p_expenses,'lines',p_lines,'revision',p_expected_revision,'reason',p_correction_reason);
 perform pg_advisory_xact_lock(hashtextextended(p_company_id::text||':'||p_supplier_id::text||':FACTURA:'||v_key,0));
 select * into e from public.purchase_cost_events where company_id=p_company_id and id=p_request_id;
 if found then
  if e.request_payload is distinct from v_payload then raise exception 'La confirmación ya existe con datos distintos';end if;
  return jsonb_build_object('invoice_id',e.invoice_id,'event_id',e.id,'revision',e.revision,'replayed',true);
 end if;
 if not exists(select 1 from public.suppliers where company_id=p_company_id and id=p_supplier_id and is_active) then raise exception 'Proveedor no disponible';end if;
 if p_receipt_intake_id is not null then
   if not exists(select 1 from public.purchase_intakes i join storage.objects s on s.bucket_id='purchase-evidence' and s.name=i.source_path
    where i.id=p_receipt_intake_id and i.company_id=p_company_id and i.supplier_id=p_supplier_id and i.status='RECEIVED' and i.document_type='FACTURA' and i.document_key=v_key and i.file_confirmed)

   then raise exception 'La factura original no corresponde a la recepción verificada';end if;
 else
   if not exists(select 1 from public.purchase_cost_evidence x join storage.objects s on s.bucket_id='purchase-evidence' and s.name=x.source_path
    where x.id=p_cost_evidence_id and x.company_id=p_company_id and x.supplier_id=p_supplier_id and x.file_confirmed)
   then raise exception 'Falta el original verificado de la factura';end if;
   if exists(select 1 from public.purchase_intakes i where i.company_id=p_company_id and i.supplier_id=p_supplier_id and i.status='RECEIVED' and i.document_type='FACTURA' and i.document_key=v_key)
   then raise exception 'La factura ya se usó para recibir; vinculá el original existente';end if;
 end if;
 select * into inv from public.purchase_cost_invoices where company_id=p_company_id and supplier_id=p_supplier_id and invoice_key=v_key for update;
 if found then
  if inv.current_revision<>p_expected_revision or p_expected_revision=0 or nullif(btrim(p_correction_reason),'') is null or length(p_correction_reason)>500
   or inv.receipt_intake_id is distinct from p_receipt_intake_id or inv.cost_evidence_id is distinct from p_cost_evidence_id
  then raise exception 'Factura ya confirmada o revisión desactualizada';end if;
  if (select count(*) from public.purchase_cost_lot_bindings where invoice_id=inv.id)<>jsonb_array_length(p_lines)
    or exists(select 1 from jsonb_to_recordset(p_lines) x(receipt_line_id uuid) where not exists(select 1 from public.purchase_cost_lot_bindings b where b.invoice_id=inv.id and b.receipt_line_id=x.receipt_line_id))
  then raise exception 'La corrección debe conservar los mismos renglones';end if;
 else
  if p_expected_revision<>0 then raise exception 'Factura no disponible';end if;
  insert into public.purchase_cost_invoices(company_id,supplier_id,invoice_key,invoice_number,receipt_intake_id,cost_evidence_id)
  values(p_company_id,p_supplier_id,v_key,btrim(p_number),p_receipt_intake_id,p_cost_evidence_id) returning * into inv;
 end if;
 for row_data in select lower(btrim(payee))||':'||lower(btrim(reference)) expense_key from jsonb_to_recordset(p_expenses) x(payee text,reference text) order by 1 loop
  insert into public.purchase_cost_external_refs(company_id,expense_key,invoice_id) values(p_company_id,row_data.expense_key,inv.id) on conflict do nothing;
  if not exists(select 1 from public.purchase_cost_external_refs where company_id=p_company_id and expense_key=row_data.expense_key and invoice_id=inv.id)
  then raise exception 'Gasto ya utilizado en otra factura; conciliá la distribución antes de imputarlo nuevamente';end if;
 end loop;

 v_revision:=inv.current_revision+1;
 -- Lock the item rows in deterministic order (shared with FIFO movement serialization).
 perform i.id from public.items i where i.company_id=p_company_id and i.id in (
  select pl.item_id from public.purchase_order_receipt_lines pl join jsonb_to_recordset(p_lines) x(receipt_line_id uuid) on x.receipt_line_id=pl.id
  where pl.company_id=p_company_id
 ) order by i.id for update;
 insert into public.purchase_cost_events(id,company_id,invoice_id,revision,issue_date,currency,exchange_rate,source_net,source_vat,source_supplier_charges,
  net_ars,vat_ars,supplier_charges_ars,outside_charges_ars,expenses,correction_reason,request_payload,created_by)
 values(p_request_id,p_company_id,inv.id,v_revision,p_issue_date,p_currency,p_rate,p_net,p_vat,p_supplier_charges,v_net,v_vat,v_charges,v_external,p_expenses,p_correction_reason,v_payload,auth.uid());
 for row_data in select * from jsonb_to_recordset(p_lines) x(receipt_line_id uuid,net_ars numeric,supplier_charges_ars numeric,outside_charges_ars numeric)
 order by x.receipt_line_id loop
   select pl.id,pl.item_id,pl.stock_quantity,l.id lot_id,l.unit_cost_ars,l.received_quantity into r
   from public.purchase_order_receipt_lines pl join public.purchase_order_receipts pr on pr.id=pl.receipt_id and pr.company_id=pl.company_id
   left join public.supplier_purchase_orders po on po.id=pr.purchase_order_id and po.company_id=pr.company_id
   join public.stock_cost_lots l on l.company_id=pl.company_id and l.item_id=pl.item_id and l.movement_id=pl.movement_id and l.kind in ('PURCHASE','UNVALUED')
   where pl.id=row_data.receipt_line_id and pl.company_id=p_company_id and coalesce(pr.supplier_id,po.supplier_id)=p_supplier_id;
   if not found or r.stock_quantity is distinct from r.received_quantity or r.received_quantity<=0 then raise exception 'Renglón sin una partida de recepción verificable';end if;
   if p_receipt_intake_id is not null and not exists(select 1 from public.purchase_intakes i join public.purchase_order_receipt_lines pl on pl.receipt_id=i.receipt_id
      where i.id=p_receipt_intake_id and pl.id=r.id) then raise exception 'Factura usada como recepción: elegí sus renglones originales';end if;
   if exists(select 1 from public.purchase_cost_lot_bindings b where b.lot_id=r.lot_id and b.invoice_id<>inv.id) then raise exception 'Partida ya conciliada con otra factura';end if;
   select coalesce(sum(a.quantity),0) into v_balance from public.stock_cost_allocations a where a.lot_id=r.lot_id and a.company_id=p_company_id;
   if v_balance<0 or v_balance>r.received_quantity then raise exception 'Partida con saldo que requiere conciliación';end if;
   select c.landed_unit_cost into v_prev from public._current_purchase_cost_lots(p_company_id) c where c.lot_id=r.lot_id;
   if not found then v_prev:=r.unit_cost_ars;end if;
   insert into public.purchase_cost_lot_bindings(lot_id,invoice_id,receipt_line_id,company_id) values(r.lot_id,inv.id,r.id,p_company_id)
   on conflict(lot_id) do nothing;
   insert into public.purchase_cost_event_lines(event_id,lot_id,company_id,receipt_line_id,net_ars,supplier_charges_ars,outside_charges_ars,received_qty,balance_at_confirmation,previous_unit_cost,net_unit_cost,landed_unit_cost)
   values(p_request_id,r.lot_id,p_company_id,r.id,row_data.net_ars,row_data.supplier_charges_ars,row_data.outside_charges_ars,r.received_quantity,v_balance,v_prev,
    row_data.net_ars/r.received_quantity,(row_data.net_ars+row_data.supplier_charges_ars+row_data.outside_charges_ars)/r.received_quantity);
 end loop;
 update public.purchase_cost_invoices set current_revision=v_revision where id=inv.id;
 return jsonb_build_object('invoice_id',inv.id,'event_id',p_request_id,'revision',v_revision,'replayed',false);
end $$;

create function public.list_purchase_cost_candidates(p_company_id uuid,p_supplier_id uuid,p_page integer default 1,p_limit integer default 50,p_invoice_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare v jsonb;
begin
 if not public._purchase_intake_access(p_company_id,false) then raise exception 'Sin permiso' using errcode='42501';end if;
 if p_page<1 or p_limit not between 1 and 100 then raise exception 'Paginación inválida';end if;
 with lines as (
 select pl.id,pl.item_id,pl.item_sku_snapshot sku,pl.item_name_snapshot name,pl.stock_unit_snapshot unit,pl.stock_quantity,
   pl.unit_cost_ars original_unit_cost,pr.received_at,pr.reference,pr.id receipt_id,pr.intake_id,
   po.order_number,l.id lot_id,coalesce((select sum(a.quantity) from public.stock_cost_allocations a where a.company_id=pl.company_id and a.lot_id=l.id),0) remaining_qty,
   b.invoice_id,i.invoice_number,i.current_revision,c.net_unit_cost,c.landed_unit_cost,c.event_id valuation_event_id,
   case when public.has_company_permission(auth.uid(),p_company_id,'price_lists.view') or public.has_company_permission(auth.uid(),p_company_id,'price_lists.edit') then (select ip.base_cost from public.item_pricing_base ip where ip.company_id=pl.company_id and ip.item_id=pl.item_id) end base_cost,
   not exists(select 1 from public.stock_cost_lots newer where newer.company_id=pl.company_id and newer.item_id=pl.item_id and newer.kind in ('PURCHASE','UNVALUED') and newer.received_quantity>0 and (newer.acquired_at,newer.id)>(l.acquired_at,l.id)) is_latest_purchase
 from public.purchase_order_receipt_lines pl join public.purchase_order_receipts pr on pr.id=pl.receipt_id and pr.company_id=pl.company_id
 left join public.supplier_purchase_orders po on po.id=pr.purchase_order_id and po.company_id=pr.company_id
 join public.stock_cost_lots l on l.company_id=pl.company_id and l.item_id=pl.item_id and l.movement_id=pl.movement_id and l.kind in ('PURCHASE','UNVALUED')
 left join public.purchase_cost_lot_bindings b on b.lot_id=l.id and b.company_id=pl.company_id
 left join public.purchase_cost_invoices i on i.id=b.invoice_id and i.company_id=b.company_id
 left join public._current_purchase_cost_lots(p_company_id) c on c.lot_id=l.id
 where pl.company_id=p_company_id and coalesce(pr.supplier_id,po.supplier_id)=p_supplier_id and (p_invoice_id is null or b.invoice_id=p_invoice_id)
 ), page as (select * from lines order by received_at desc,id desc limit p_limit offset (p_page-1)::bigint*p_limit)
 select jsonb_build_object('total',(select count(*) from lines),'rows',coalesce((select jsonb_agg(to_jsonb(page) order by received_at desc,id desc) from page),'[]'::jsonb)) into v;
 return v;
end $$;
create function public.get_purchase_cost_invoice(p_company_id uuid,p_invoice_id uuid) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare v jsonb;
begin
 if not public._purchase_intake_access(p_company_id,false) then raise exception 'Sin permiso' using errcode='42501';end if;
 select jsonb_build_object('invoice',to_jsonb(i),'source_path',coalesce(ce.source_path,pi.source_path),'events',coalesce((
  select jsonb_agg(to_jsonb(e)-'request_payload'||jsonb_build_object('lines',(select jsonb_agg(to_jsonb(l) order by l.receipt_line_id) from public.purchase_cost_event_lines l where l.event_id=e.id)) order by e.revision desc)
  from public.purchase_cost_events e where e.invoice_id=i.id and e.company_id=i.company_id),'[]'::jsonb)) into v
 from public.purchase_cost_invoices i left join public.purchase_cost_evidence ce on ce.id=i.cost_evidence_id left join public.purchase_intakes pi on pi.id=i.receipt_intake_id
 where i.id=p_invoice_id and i.company_id=p_company_id;
 if v is null then raise exception 'Factura no disponible' using errcode='42501';end if;return v;
end $$;

revoke all on function public.create_purchase_cost_evidence(uuid,uuid,uuid,text,text,integer,text),public.confirm_purchase_cost_evidence(uuid,uuid),public.post_purchase_cost_invoice(uuid,uuid,uuid,uuid,uuid,text,date,text,numeric,numeric,numeric,numeric,jsonb,jsonb,integer,text),public.list_purchase_cost_candidates(uuid,uuid,integer,integer,uuid),public.get_purchase_cost_invoice(uuid,uuid) from public,anon,authenticated;
grant execute on function public.create_purchase_cost_evidence(uuid,uuid,uuid,text,text,integer,text),public.confirm_purchase_cost_evidence(uuid,uuid),public.post_purchase_cost_invoice(uuid,uuid,uuid,uuid,uuid,text,date,text,numeric,numeric,numeric,numeric,jsonb,jsonb,integer,text),public.list_purchase_cost_candidates(uuid,uuid,integer,integer,uuid),public.get_purchase_cost_invoice(uuid,uuid) to authenticated;

-- Stock readers get effective lot value without exposing supplier invoice metadata.
create or replace function public.list_stock_cost_lots(p_company_id uuid,p_item_id uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
begin
 if auth.uid() is null or not coalesce(public.is_company_operable(p_company_id),false) or not coalesce(public.is_company_member(auth.uid(),p_company_id),false)
 or not coalesce(public.has_company_permission(auth.uid(),p_company_id,'stock.view'),false) then raise exception 'Sin permiso para consultar stock' using errcode='42501';end if;
 return (select coalesce(jsonb_agg(to_jsonb(q) order by q.acquired_at,q.id),'[]'::jsonb) from (
 select l.id,l.acquired_at,l.kind,l.supplier,coalesce(c.landed_unit_cost,l.unit_cost_ars) unit_cost_ars,l.unit_cost_ars original_unit_cost_ars,
 coalesce(c.net_unit_cost,l.unit_cost_ars) net_unit_cost_ars,c.revision valuation_revision,c.event_id valuation_event_id,
 l.received_quantity,coalesce(sum(a.quantity),0) remaining_quantity,
 coalesce(c.landed_unit_cost,l.unit_cost_ars)*coalesce(sum(a.quantity),0) remaining_value_ars
 from public.stock_cost_lots l left join public.stock_cost_allocations a on a.lot_id=l.id and a.company_id=l.company_id and a.item_id=l.item_id
 left join public._current_purchase_cost_lots(p_company_id) c on c.lot_id=l.id
 where l.company_id=p_company_id and l.item_id=p_item_id group by l.id,c.landed_unit_cost,c.net_unit_cost,c.revision,c.event_id
 ) q);
end $$;
revoke all on function public.list_stock_cost_lots(uuid,uuid) from public,anon,authenticated;
grant execute on function public.list_stock_cost_lots(uuid,uuid) to authenticated;

create function public.apply_confirmed_purchase_base_cost(p_company_id uuid,p_item_id uuid,p_event_id uuid,p_expected_cost numeric)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare newest record; old_cost numeric; result public.item_pricing_base;
begin
 if not public._purchase_intake_access(p_company_id,true) or not coalesce(public.has_company_permission(auth.uid(),p_company_id,'price_lists.edit'),false) then raise exception 'Sin permiso para cambiar costo base' using errcode='42501';end if;
 perform i.id from public.items i where i.company_id=p_company_id and i.id=p_item_id and i.is_active for update;
 if not found then raise exception 'Producto no disponible';end if;
 select l.id,c.event_id,c.net_unit_cost into newest
 from public.stock_cost_lots l left join public._current_purchase_cost_lots(p_company_id) c on c.lot_id=l.id
 where l.company_id=p_company_id and l.item_id=p_item_id and l.received_quantity>0 and l.kind in ('PURCHASE','UNVALUED')
 order by l.acquired_at desc,l.id desc limit 1;
 if not found or newest.event_id is distinct from p_event_id or newest.net_unit_cost is null then raise exception 'La factura no corresponde a la última partida; revisá las compras más recientes';end if;
 select base_cost into old_cost from public.item_pricing_base where company_id=p_company_id and item_id=p_item_id for update;
 if old_cost is distinct from p_expected_cost then raise exception 'El costo base cambió; revisá la comparación' using errcode='40001';end if;
 if not found then
   insert into public.item_pricing_base(company_id,item_id,base_cost,updated_by) values(p_company_id,p_item_id,newest.net_unit_cost,auth.uid())
    on conflict(company_id,item_id) do nothing returning * into result;
   if not found then raise exception 'El costo base cambió; volvé a consultar' using errcode='40001';end if;
 else
   result:=public.update_item_base_cost(p_company_id,p_item_id,newest.net_unit_cost);
 end if;
 return jsonb_build_object('item_id',p_item_id,'previous_cost',old_cost,'base_cost',result.base_cost,'event_id',p_event_id);
end $$;
revoke all on function public.apply_confirmed_purchase_base_cost(uuid,uuid,uuid,numeric) from public,anon,authenticated;
grant execute on function public.apply_confirmed_purchase_base_cost(uuid,uuid,uuid,numeric) to authenticated;

create or replace function public.get_stock_purchase_valuation(p_company_id uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare result jsonb;
begin
 if auth.uid() is null or not coalesce(public.is_company_operable(p_company_id),false)
  or not coalesce(public.is_company_member(auth.uid(),p_company_id),false)
  or not coalesce(public.has_company_permission(auth.uid(),p_company_id,'stock.view'),false)
 then raise exception 'Sin permiso para consultar stock' using errcode='42501';end if;
 with stock as (
  select item_id,sum(public.stock_quantity_delta(type::text,quantity)) qty
  from public.stock_movements where company_id=p_company_id group by item_id
 ), lot_balance as (
  select l.item_id,l.id,coalesce(c.landed_unit_cost,l.unit_cost_ars) unit_cost_ars,coalesce(sum(a.quantity),0) qty
  from public.stock_cost_lots l left join public.stock_cost_allocations a on a.lot_id=l.id and a.company_id=l.company_id and a.item_id=l.item_id
  left join public._current_purchase_cost_lots(p_company_id) c on c.lot_id=l.id where l.company_id=p_company_id group by l.item_id,l.id,l.unit_cost_ars,c.landed_unit_cost
 ), lots as (
  select item_id,sum(qty) qty,coalesce(sum(qty) filter(where qty>0 and unit_cost_ars is not null),0) known_qty,
   coalesce(sum(qty) filter(where qty>0 and unit_cost_ars is null),0) unknown_qty,
   coalesce(sum(qty*unit_cost_ars) filter(where qty>0 and unit_cost_ars is not null),0) known_value
  from lot_balance group by item_id
 ), data as (
  select i.id,i.unit,coalesce(s.qty,0) stock_qty,coalesce(l.qty,0) lot_qty,coalesce(l.known_qty,0) known_qty,
   coalesce(l.unknown_qty,0) unknown_qty,coalesce(l.known_value,0) known_value
  from public.items i left join stock s on s.item_id=i.id left join lots l on l.item_id=i.id
  where i.company_id=p_company_id and (coalesce(s.qty,0)<>0 or coalesce(l.qty,0)<>0 or coalesce(l.known_qty,0)>0 or coalesce(l.unknown_qty,0)>0)
 ), units as (
  select unit,sum(known_qty) known_qty,sum(unknown_qty) unknown_qty from data where stock_qty=lot_qty group by unit
 )
 select jsonb_build_object('known_value',coalesce(sum(known_value) filter(where stock_qty=lot_qty),0),
  'unreconciled_value',coalesce(sum(known_value) filter(where stock_qty<>lot_qty),0),
  'known_items',count(*) filter(where known_qty>0 and stock_qty=lot_qty),
  'unvalued_items',count(*) filter(where unknown_qty>0 and stock_qty=lot_qty),
  'unreconciled_items',count(*) filter(where stock_qty<>lot_qty),
  'negative_items',count(*) filter(where stock_qty<0),
  'positive_items',count(*) filter(where stock_qty>0),
  'by_unit',coalesce((select jsonb_agg(to_jsonb(units) order by unit) from units),'[]'::jsonb)) into result from data;
 return result;
end $$;
revoke all on function public.get_stock_purchase_valuation(uuid) from public,anon,authenticated;
grant execute on function public.get_stock_purchase_valuation(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
