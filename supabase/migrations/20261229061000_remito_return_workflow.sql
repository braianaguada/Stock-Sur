begin;

-- Additive, no rewrite of existing documents, movements, credits or adjustments.
alter table public.document_lines add column origin_line_id uuid references public.document_lines(id);
create index document_lines_origin_line_idx on public.document_lines(origin_line_id) where origin_line_id is not null;
alter table public.cash_adjustments add column refund_origin_cash_sale_id uuid references public.cash_sales(id);
create index cash_adjustments_refund_origin_idx on public.cash_adjustments(refund_origin_cash_sale_id) where refund_origin_cash_sale_id is not null;

-- Server-side operation identity. A completed response survives a lost HTTP response.
create table public.remito_workflow_requests (
  company_id uuid not null references public.companies(id),
  actor_id uuid not null,
  request_id uuid not null,
  operation text not null check(operation in ('RETURN_DRAFT','REFUND')),
  payload jsonb not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key(company_id,actor_id,request_id)
);
alter table public.remito_workflow_requests enable row level security;
revoke all on public.remito_workflow_requests from public,anon,authenticated;

create function public._remito_scope(p_company uuid,p_permission text)
returns void language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  if auth.uid() is null or not coalesce(public.is_company_member(auth.uid(),p_company),false)
    or not exists(select 1 from public.companies where id=p_company and status='ACTIVE')
    or not coalesce(public.has_company_permission(auth.uid(),p_company,p_permission),false)
  then raise exception 'No tenés permiso para esta operación de remitos' using errcode='42501'; end if;
end $$;
create function public.get_remito_workflow_capability(p_company_id uuid)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
 perform public._remito_scope(p_company_id,'documents.view');
 return jsonb_build_object('version',1,
  'can_create',coalesce(public.has_company_permission(auth.uid(),p_company_id,'documents.create'),false),
  'can_edit',coalesce(public.has_company_permission(auth.uid(),p_company_id,'documents.edit'),false),
  'can_issue',coalesce(public.has_company_permission(auth.uid(),p_company_id,'documents.issue'),false),
  'can_annul',coalesce(public.has_company_permission(auth.uid(),p_company_id,'documents.cancel'),false),
  'can_refund',coalesce(public.has_company_permission(auth.uid(),p_company_id,'cash.create'),false) and coalesce(public.has_company_permission(auth.uid(),p_company_id,'cash.view'),false));
end $$;

-- Dependent document locks always acquire the original first. All item locks
-- are acquired in UUID order, before reading stock or writing a movement.
create function public._remito_lock_document(p_id uuid,p_permission text)
returns public.documents language plpgsql security definer set search_path=public,pg_temp as $$
declare initial public.documents; current_doc public.documents; original public.documents;
begin
 select * into initial from public.documents where id=p_id;
 if not found then raise exception 'Documento no disponible' using errcode='42501'; end if;
 perform public._remito_scope(initial.company_id,p_permission);
 if initial.doc_type='REMITO_DEVOLUCION' then
   select * into original from public.documents where id=initial.origin_document_id and company_id=initial.company_id for update;
   if not found or original.doc_type<>'REMITO' then raise exception 'Origen de devolución no disponible'; end if;
 end if;
 select * into current_doc from public.documents where id=p_id and company_id=initial.company_id for update;
 if not found or current_doc.origin_document_id is distinct from initial.origin_document_id or current_doc.doc_type is distinct from initial.doc_type then
   raise exception 'El documento cambió, volvé a consultarlo';
 end if;
 return current_doc;
end $$;

-- Financial evidence is always based on the original transaction, never on
-- an editable payment-terms label or a return draft's customer selection.
create function public._remito_financial(p_origin uuid,p_return uuid default null)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare o public.documents; r public.documents; sale public.cash_sales;
  sale_n integer; debit_n integer; debit_total numeric; prior_credit numeric;
  prior_refund numeric; credit_registered numeric; refund_registered numeric;
  kind text:='STOCK_ONLY'; message text; adjustment uuid; refund_closed boolean;
  cap_credit numeric:=0; cap_refund numeric:=0; sale_id uuid;
begin
 select * into o from public.documents where id=p_origin;
 if not found then raise exception 'Remito original no disponible'; end if;
 if p_return is not null then select * into r from public.documents where id=p_return and company_id=o.company_id and origin_document_id=o.id and doc_type='REMITO_DEVOLUCION'; end if;
 select count(*) into sale_n from public.cash_sales cs
 where cs.company_id=o.company_id and cs.status<>'ANULADA'
   and (cs.document_id=o.id or (cs.receipt_kind='FACTURA' and o.external_invoice_status='ACTIVE'
       and nullif(btrim(o.external_invoice_number),'') is not null and btrim(cs.receipt_reference)=btrim(o.external_invoice_number)));
 if sale_n=1 then
  select * into sale from public.cash_sales cs
  where cs.company_id=o.company_id and cs.status<>'ANULADA'
    and (cs.document_id=o.id or (cs.receipt_kind='FACTURA' and o.external_invoice_status='ACTIVE'
       and nullif(btrim(o.external_invoice_number),'') is not null and btrim(cs.receipt_reference)=btrim(o.external_invoice_number)));
  sale_id:=sale.id;
 end if;
 -- Count real, unreversed debit evidence. Multiple independent debits are
 -- ambiguous (legacy duplicate), not a larger amount available to return.
 select count(*),coalesce(sum(e.amount),0) into debit_n,debit_total
 from public.customer_account_entries e
 where e.company_id=o.company_id and e.customer_id=o.customer_id and e.entry_type='DEBIT'
 and ((e.origin_type='DOCUMENT' and e.document_id=o.id and e.origin_id=o.id)
    or (sale_n=1 and sale.payment_method='CUENTA_CORRIENTE' and e.origin_type='CASH_SALE'
      and e.cash_sale_id=sale.id and e.origin_id=sale.id))
 and not exists(select 1 from public.customer_account_entries reversal
  where reversal.company_id=e.company_id and reversal.origin_type=e.origin_type
    and reversal.origin_id=e.origin_id and reversal.entry_type='CREDIT');
 select coalesce(sum(e.amount),0) into prior_credit
 from public.customer_account_entries e join public.documents d on d.id=e.document_id
 where e.company_id=o.company_id and e.customer_id=o.customer_id
 and e.origin_type='DOCUMENT' and e.entry_type='CREDIT' and e.origin_id=d.id
 and d.company_id=o.company_id and d.origin_document_id=o.id and d.doc_type='REMITO_DEVOLUCION'
 and not exists(select 1 from public.customer_account_entries rev where rev.company_id=e.company_id and rev.origin_id=e.origin_id and rev.origin_type='DOCUMENT' and rev.entry_type='DEBIT');
 select coalesce(sum(c.amount_total),0) into prior_refund from public.cash_adjustments c
 join public.documents d on d.id=c.document_id
 where c.company_id=o.company_id and d.company_id=o.company_id and d.origin_document_id=o.id
 and d.doc_type='REMITO_DEVOLUCION' and c.cancelled_at is null;
 if o.customer_kind='INTERNO' or (o.technician_id is not null and o.customer_id is null) then
  kind:='INTERNAL'; message:=case when sale_n>0 or debit_n>0 then 'Retiro interno/técnico con registro financiero contradictorio: sólo stock; requiere conciliación separada.' else 'Retiro interno o técnico sin cliente comercial: sólo se restituye stock.' end;
 elsif (o.customer_id is not null and not exists(select 1 from public.customers c where c.id=o.customer_id and c.company_id=o.company_id)) or sale_n>1 or debit_n>1 or (debit_n>0 and sale_n=1 and sale.payment_method not in ('CUENTA_CORRIENTE','SERVICIOS_REMITO')) then
  -- Do not attribute money where the old records conflict.
  message:='El registro de cobro o débito del origen es ambiguo; requiere conciliación.';
 elsif debit_n=1 then
  kind:='ACCOUNT_CREDIT'; cap_credit:=greatest(0,least(debit_total,coalesce(o.total,0))-prior_credit);
  message:='Se acredita únicamente el débito real vinculado, hasta el saldo atribuible.';
 elsif sale_n=1 and sale.payment_method in ('EFECTIVO','EFECTIVO_REMITO','EFECTIVO_FACTURABLE','POINT','TRANSFERENCIA')
  and sale.status='COMPROBANTADA' and sale.customer_id is not distinct from o.customer_id then
  kind:='CASH_REFUND'; cap_refund:=greatest(0,least(sale.amount_total,coalesce(o.total,0))-prior_refund);
  message:='Ajuste negativo de Caja sólo tras un reintegro efectuado; no atribuye medio de pago ni modifica efectivo físico.';
 else
  message:='No hay débito o cobro verificable asociado; sólo se restituye stock.';
 end if;
 if r.id is not null then
  select coalesce(sum(e.amount),0) into credit_registered from public.customer_account_entries e
   where e.company_id=o.company_id and e.entry_type='CREDIT' and e.origin_type='DOCUMENT' and e.origin_id=r.id;
  select c.id,c.amount_total,exists(select 1 from public.cash_closures cl where cl.id=c.closure_id and cl.status='CERRADO')
   into adjustment,refund_registered,refund_closed from public.cash_adjustments c where c.company_id=o.company_id and c.document_id=r.id and c.cancelled_at is null;
  cap_credit:=least(cap_credit,coalesce(r.total,0)); cap_refund:=least(cap_refund,coalesce(r.total,0));
 end if;
 return jsonb_build_object('kind',kind,'message',message,'creditAvailable',cap_credit,'refundAvailable',cap_refund,
  'creditRegistered',coalesce(credit_registered,0),'refundRegistered',coalesce(refund_registered,0),'adjustment_id',adjustment,
  'refund_closed',coalesce(refund_closed,false),'cash_sale_id',sale_id,
  'can_refund',kind='CASH_REFUND' and r.status='EMITIDO' and adjustment is null and cap_refund>0,
  'can_cancel_refund',adjustment is not null and not coalesce(refund_closed,false),
  'blocked_reason',case when sale_n>1 or debit_n>1 or (debit_n>0 and sale_n=1 and sale.payment_method not in ('CUENTA_CORRIENTE','SERVICIOS_REMITO')) then message end);
end $$;

-- Per-source-line quantities; old unlinked returns may be attributed only if
-- there is exactly one original line for that item. Never guess allocation
-- among repeated source lines, or silently repair historical amount mismatch.
create function public._remito_return_rows(p_origin uuid,p_return uuid default null)
returns table(origin_line_id uuid,item_id uuid,sku_snapshot text,description text,unit text,
 unit_price numeric,line_total numeric,tax_pct numeric,quantity_original numeric,quantity_returned numeric,
 quantity_available numeric,selected_quantity numeric,returned_amount numeric,available_amount numeric,blocked_reason text)
language sql stable security definer set search_path=public,pg_temp as $$
 with origin as (select * from public.documents where id=p_origin),
 original as (
  select dl.*,count(*) over(partition by dl.item_id) item_count,
    i.id as local_item_id,i.unit as catalog_unit
  from public.document_lines dl join origin o on dl.document_id=o.id
  left join public.items i on i.id=dl.item_id and i.company_id=o.company_id
 ), emitted as (
  select l.* from public.document_lines l join public.documents d on d.id=l.document_id join origin o on o.id=d.origin_document_id and o.company_id=d.company_id
  where d.doc_type='REMITO_DEVOLUCION' and d.status='EMITIDO' and d.id is distinct from p_return
 ), selected as (
  select l.* from public.document_lines l join public.documents d on d.id=l.document_id join origin o on o.id=d.origin_document_id and o.company_id=d.company_id
  where d.doc_type='REMITO_DEVOLUCION' and d.id=p_return
 ), amounts as (
  select s.*,
    coalesce((select sum(e.quantity) from emitted e where e.origin_line_id=s.id or (e.origin_line_id is null and s.item_count=1 and e.item_id=s.item_id)),0) returned_qty,
    coalesce((select sum(e.line_total) from emitted e where e.origin_line_id=s.id or (e.origin_line_id is null and s.item_count=1 and e.item_id=s.item_id)),0) prior_amount,
    coalesce((select sum(e.quantity) from selected e where e.origin_line_id=s.id or (e.origin_line_id is null and s.item_count=1 and e.item_id=s.item_id)),0) draft_qty,
    exists(select 1 from emitted e where e.item_id=s.item_id and e.origin_line_id is null and s.item_count<>1) ambiguous,
    exists(select 1 from emitted e where (e.origin_line_id=s.id and e.item_id is distinct from s.item_id) or (e.item_id=s.item_id and e.origin_line_id is not null and not exists(select 1 from original src where src.id=e.origin_line_id and src.item_id=e.item_id))) wrong_link
   from original s
 ), checked as (
  select s.*,case
    when s.local_item_id is null then 'Producto histórico sin vínculo válido'
    when s.quantity<=0 or s.quantity::text in ('NaN','Infinity','-Infinity') then 'Cantidad histórica inválida'
    when nullif(public.normalize_sale_unit(s.unit),'') is null or public.normalize_sale_unit(s.unit)<>public.normalize_sale_unit(s.catalog_unit) then 'Unidad histórica distinta de la unidad actual'
    when s.ambiguous or s.wrong_link then 'Hay devoluciones anteriores sin asignación inequívoca a la línea original'
    when s.returned_qty<0 or s.returned_qty>s.quantity then 'Cantidad histórica devuelta inconsistente'
    when s.line_total<0 or s.line_total::text in ('NaN','Infinity','-Infinity') then 'Importe histórico inválido'
    when o.customer_kind<>'INTERNO' and (o.technician_id is null or o.customer_id is not null) and o.total is distinct from (select sum(src.line_total) from original src) then 'El total histórico no coincide con las líneas del remito'
    when o.customer_kind<>'INTERNO' and (o.technician_id is null or o.customer_id is not null) and (s.tax_pct is null or s.tax_pct<0 or s.tax_pct>100 or s.tax_pct::text in ('NaN','Infinity','-Infinity')) then 'IVA histórico no verificable'
    when o.customer_kind<>'INTERNO' and (o.technician_id is null or o.customer_id is not null) and s.prior_amount is distinct from round(s.line_total*s.returned_qty/nullif(s.quantity,0),2) then 'Importe de devoluciones anteriores no coincide con la línea original'
    else null end reason
  from amounts s cross join origin o
 )
 select s.id,s.item_id,s.sku_snapshot,s.description,s.unit,s.unit_price,s.line_total,s.tax_pct,s.quantity,s.returned_qty,
  case when s.reason is null then greatest(0,s.quantity-s.returned_qty) else 0 end,
  s.draft_qty,s.prior_amount,
  case when s.reason is null then greatest(0,s.line_total-s.prior_amount) else 0 end,s.reason
 from checked s order by s.line_order,s.id
$$;

create function public.get_remito_return_context(p_company_id uuid,p_origin_document_id uuid,p_return_document_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare o public.documents; r public.documents; caps jsonb; finance jsonb; payload jsonb; is_cash boolean; is_cc boolean;
begin
 perform public._remito_scope(p_company_id,'documents.view');
 select * into o from public.documents where id=p_origin_document_id and company_id=p_company_id and doc_type='REMITO';
 if not found then raise exception 'Remito original no disponible' using errcode='42501'; end if;
 if p_return_document_id is not null then
  select * into r from public.documents where id=p_return_document_id and company_id=p_company_id and origin_document_id=o.id and doc_type='REMITO_DEVOLUCION';
  if not found then raise exception 'Devolución no disponible' using errcode='42501'; end if;
 end if;
 caps:=public.get_remito_workflow_capability(p_company_id);
 is_cash:=coalesce(public.has_company_permission(auth.uid(),p_company_id,'cash.view'),false) or (caps->>'can_refund')::boolean;
 is_cc:=coalesce(public.has_company_permission(auth.uid(),p_company_id,'customers.view'),false);
 finance:=public._remito_financial(o.id,r.id);
 -- Do not disclose cash sale identifiers or ledger amounts to a document-only reader.
 finance:=finance-'cash_sale_id'-'refund_closed';
 if not is_cash then finance:=finance||jsonb_build_object('refundAvailable',null,'refundRegistered',null,'adjustment_id',null,'can_refund',false,'can_cancel_refund',false); end if;
 if not is_cc then finance:=finance||jsonb_build_object('creditAvailable',null,'creditRegistered',null); end if;
 if (finance->>'kind'='ACCOUNT_CREDIT' and not is_cc)
   or (finance->>'kind'='CASH_REFUND' and not is_cash)
   or (finance->>'kind'='STOCK_ONLY' and (not is_cash or not is_cc)) then
  finance:=finance||jsonb_build_object('kind','UNVERIFIED','message','Conciliación no visible por permisos; el servidor verifica los efectos al emitir.',
    'blocked_reason',null,'can_refund',false,'can_cancel_refund',false);
 end if;
 finance:=finance||jsonb_build_object('can_refund',coalesce((finance->>'can_refund')::boolean,false) and (caps->>'can_refund')::boolean,
  'can_cancel_refund',coalesce((finance->>'can_cancel_refund')::boolean,false) and coalesce(public.has_company_permission(auth.uid(),p_company_id,'cash.cancel'),false) and coalesce(public.has_company_permission(auth.uid(),p_company_id,'cash.view'),false));
 select jsonb_build_object(
  'origin',to_jsonb(o)||jsonb_build_object('documentNumber',o.document_number,'pointOfSale',o.point_of_sale,'issueDate',o.issue_date,
   'customerId',o.customer_id,'customerName',o.customer_name,'customerKind',o.customer_kind,'technicianId',o.technician_id,
   'technicianName',(select t.name from public.technicians t where t.id=o.technician_id and t.company_id=p_company_id)),
  'rows',coalesce((select jsonb_agg(jsonb_build_object('originLineId',l.origin_line_id,'itemId',l.item_id,'sku',l.sku_snapshot,
   'description',l.description,'unit',l.unit,'unitPrice',l.unit_price,'lineTotal',l.line_total,'taxPct',l.tax_pct,
   'originalQty',l.quantity_original,'returnedQty',l.quantity_returned,'availableQty',l.quantity_available,
   'selectedQty',l.selected_quantity,'selected_quantity',l.selected_quantity,'availableAmount',l.available_amount,
   'blockedReason',l.blocked_reason)) from public._remito_return_rows(o.id,r.id) l),'[]'::jsonb),
  'returns',coalesce((select jsonb_agg(jsonb_build_object('documentId',d.id,'id',d.id,'number',d.document_number,
    'document_number',d.document_number,'point_of_sale',d.point_of_sale,'status',d.status,'total',d.total,'issueDate',d.issue_date,
    'issue_date',d.issue_date,'created_at',d.created_at,'updated_at',d.updated_at) order by d.created_at desc,d.id)
    from public.documents d where d.company_id=p_company_id and d.origin_document_id=o.id and d.doc_type='REMITO_DEVOLUCION'),'[]'::jsonb),
  'capabilities',jsonb_build_object('create',(caps->>'can_create')::boolean and o.status='EMITIDO',
   'edit',(caps->>'can_edit')::boolean and o.status='EMITIDO',
   'issue',(caps->>'can_issue')::boolean and o.status='EMITIDO','annul',(caps->>'can_annul')::boolean,
   'cash',is_cash,'refund',(caps->>'can_refund')::boolean,'cc',is_cc),
  'financial',finance,'returnDraft',case when r.id is not null then jsonb_build_object('id',r.id,'updatedAt',r.updated_at,'status',r.status,'notes',r.notes) end,
  'return_document',case when r.id is not null then to_jsonb(r) end) into payload;
 return payload;
end $$;

-- Return amounts allocated from the exact original line total and cumulative
-- quantity (rounded cents; the final partial absorbs the rounding remainder).
create function public._remito_return_calculate(p_origin uuid,p_return uuid,p_quantities jsonb)
returns table(source_line_id uuid,quantity numeric,amount numeric,net numeric,discount_amount numeric)
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare o public.documents; req record; a record; s public.document_lines; total_qty numeric; amount_value numeric; prior_net numeric; next_net numeric; stock_only boolean;
begin
 select * into o from public.documents where id=p_origin;
 stock_only:=o.customer_kind='INTERNO' or (o.technician_id is not null and o.customer_id is null);
 if jsonb_typeof(p_quantities) is distinct from 'array' or jsonb_array_length(p_quantities)<1 or jsonb_array_length(p_quantities)>500 then
  raise exception 'Seleccioná al menos una línea de devolución'; end if;
 if exists(select 1 from jsonb_to_recordset(p_quantities) q(origin_line_id uuid,quantity numeric)
   where q.origin_line_id is null or q.quantity is null or q.quantity<=0 or q.quantity::text in ('NaN','Infinity','-Infinity')
      or q.quantity<>round(q.quantity,3) or q.quantity>=100000000000)
  or (select count(distinct q.origin_line_id) from jsonb_to_recordset(p_quantities) q(origin_line_id uuid,quantity numeric))<>jsonb_array_length(p_quantities) then
  raise exception 'Líneas de devolución repetidas o cantidades inválidas'; end if;
 for req in select * from jsonb_to_recordset(p_quantities) q(origin_line_id uuid,quantity numeric)
 loop
  select * into a from public._remito_return_rows(o.id,p_return) x where x.origin_line_id=req.origin_line_id;
  if not found then raise exception 'La línea no pertenece al remito original'; end if;
  if a.blocked_reason is not null then raise exception '%: %',a.description,a.blocked_reason; end if;
  if req.quantity>a.quantity_available or (public.normalize_sale_unit(a.unit)='un' and req.quantity<>trunc(req.quantity)) then
   raise exception 'Cantidad superior a la disponible o unidad inválida: % (máximo %)',a.description,a.quantity_available; end if;
  select * into s from public.document_lines where id=req.origin_line_id and document_id=o.id;
  total_qty:=a.quantity_returned+req.quantity;
  if not stock_only and (s.tax_pct is null or s.tax_pct<0 or s.tax_pct>100 or s.tax_pct::text in ('NaN','Infinity','-Infinity')) then
   raise exception 'IVA histórico no verificable: %',s.description; end if;
  amount_value:=case when stock_only then 0 else round(s.line_total*total_qty/s.quantity,2)-a.returned_amount end;
  prior_net:=case when stock_only then 0 else round(a.returned_amount/(1+s.tax_pct/100),2) end;
  next_net:=case when stock_only then 0 else round((a.returned_amount+amount_value)/(1+s.tax_pct/100),2) end;
  if amount_value<0 or amount_value>a.available_amount then raise exception 'Importe histórico de devolución inconsistente'; end if;
  source_line_id:=s.id; quantity:=req.quantity; amount:=amount_value; net:=next_net-prior_net;
  -- Keep the original unit price / discount snapshot; line_total is authoritative.
  discount_amount:=case when stock_only then 0 else greatest(0,round(s.unit_price*req.quantity,2)-amount_value) end;
  return next;
 end loop;
end $$;

-- Save/create from the source only. No list pricing lookup, no arbitrary
-- header, no series allocation until issuance. Atomic and retry-safe.
create function public.save_remito_return_atomic(p_company_id uuid,p_origin_document_id uuid,p_return_document_id uuid,
 p_quantities jsonb,p_notes text,p_issue boolean,p_request_id uuid,p_expected_updated_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare o public.documents; d public.documents; op jsonb; previous public.remito_workflow_requests;
 payload jsonb; gross numeric; net_total numeric; discount_total_value numeric; saved_id uuid; expected_permission text;
begin
 perform public._remito_scope(p_company_id,'documents.view');
 expected_permission:=case when p_return_document_id is null then 'documents.create' else 'documents.edit' end;
 perform public._remito_scope(p_company_id,expected_permission);
 if coalesce(p_issue,false) then perform public._remito_scope(p_company_id,'documents.issue'); end if;
 if p_request_id is null or p_issue is null or char_length(coalesce(p_notes,''))>5000 then raise exception 'Solicitud inválida'; end if;
 payload:=jsonb_build_object('origin',p_origin_document_id,'return',p_return_document_id,'quantities',p_quantities,'notes',p_notes,'issue',p_issue,'expected',p_expected_updated_at);
 perform pg_advisory_xact_lock(hashtextextended(p_company_id::text||':'||auth.uid()::text||':'||p_request_id::text,0));
 select * into previous from public.remito_workflow_requests w where w.company_id=p_company_id and w.actor_id=auth.uid() and w.request_id=p_request_id;
 if found then
  if previous.operation<>'RETURN_DRAFT' or previous.payload is distinct from payload then raise exception 'El identificador ya pertenece a otra solicitud'; end if;
  return previous.result;
 end if;
 select * into o from public.documents where id=p_origin_document_id and company_id=p_company_id and doc_type='REMITO' for update;
 if not found or o.status<>'EMITIDO' then raise exception 'Remito original ya no está emitido'; end if;
 if p_return_document_id is not null then
  select * into d from public.documents where id=p_return_document_id and company_id=p_company_id and origin_document_id=o.id and doc_type='REMITO_DEVOLUCION' for update;
  if not found or d.status<>'BORRADOR' then raise exception 'Devolución ya no es un borrador'; end if;
  if p_expected_updated_at is null or d.updated_at is distinct from p_expected_updated_at then raise exception 'El borrador cambió; volvé a consultar antes de guardar'; end if;
 end if;
 perform 1 from public.items i where i.company_id=p_company_id and i.id in(select dl.item_id from public.document_lines dl where dl.document_id=o.id) order by i.id for update;
 select coalesce(sum(x.amount),0),coalesce(sum(x.net),0),coalesce(sum(x.discount_amount),0)
 into gross,net_total,discount_total_value from public._remito_return_calculate(o.id,d.id,p_quantities) x;
 if d.id is null then
  insert into public.documents(company_id,doc_type,status,point_of_sale,issue_date,customer_id,technician_id,
    customer_name,customer_tax_id,customer_tax_condition,customer_kind,internal_remito_type,payment_terms,
    delivery_address,salesperson,price_list_id,notes,origin_document_id,source_document_id,source_document_type,source_document_number_snapshot,
    total,subtotal,tax_total,discount_total,created_by)
  values(p_company_id,'REMITO_DEVOLUCION','BORRADOR',o.point_of_sale,(now() at time zone 'America/Argentina/Buenos_Aires')::date,
    case when o.customer_kind='INTERNO' or (o.technician_id is not null and o.customer_id is null) then null else o.customer_id end,o.technician_id,
    case when o.customer_kind='INTERNO' or (o.technician_id is not null and o.customer_id is null) then null else o.customer_name end,case when o.customer_kind='INTERNO' or (o.technician_id is not null and o.customer_id is null) then null else o.customer_tax_id end,
    case when o.customer_kind='INTERNO' or (o.technician_id is not null and o.customer_id is null) then null else o.customer_tax_condition end,
    case when o.customer_kind='INTERNO' or (o.technician_id is not null and o.customer_id is null) then 'INTERNO'::public.document_customer_kind else o.customer_kind end,case when o.customer_kind='INTERNO' then o.internal_remito_type else null end,
    case when o.customer_kind='INTERNO' or (o.technician_id is not null and o.customer_id is null) then null else o.payment_terms end,o.delivery_address,o.salesperson,o.price_list_id,
    nullif(btrim(coalesce(p_notes,'')),''),o.id,o.id,o.doc_type,
    lpad(o.point_of_sale::text,4,'0')||'-'||lpad(o.document_number::text,8,'0'),
    gross,net_total,gross-net_total,discount_total_value,auth.uid()) returning id into saved_id;
 else
  saved_id:=d.id;
  update public.documents set point_of_sale=o.point_of_sale,customer_id=case when o.customer_kind='INTERNO' or (o.technician_id is not null and o.customer_id is null) then null else o.customer_id end,
    customer_name=case when o.customer_kind='INTERNO' or (o.technician_id is not null and o.customer_id is null) then null else o.customer_name end,customer_tax_id=case when o.customer_kind='INTERNO' or (o.technician_id is not null and o.customer_id is null) then null else o.customer_tax_id end,
    customer_tax_condition=case when o.customer_kind='INTERNO' or (o.technician_id is not null and o.customer_id is null) then null else o.customer_tax_condition end,
    customer_kind=case when o.customer_kind='INTERNO' or (o.technician_id is not null and o.customer_id is null) then 'INTERNO'::public.document_customer_kind else o.customer_kind end,
    technician_id=o.technician_id,internal_remito_type=case when o.customer_kind='INTERNO' then o.internal_remito_type else null end,service_id=null,payment_terms=case when o.customer_kind='INTERNO' or (o.technician_id is not null and o.customer_id is null) then null else o.payment_terms end,
    price_list_id=o.price_list_id,delivery_address=o.delivery_address,salesperson=o.salesperson,
    notes=nullif(btrim(coalesce(p_notes,'')),''),total=gross,subtotal=net_total,tax_total=gross-net_total,discount_total=discount_total_value,updated_at=clock_timestamp()
  where id=saved_id;
  delete from public.document_lines where document_id=saved_id;
 end if;
 insert into public.document_lines(document_id,origin_line_id,line_order,item_id,sku_snapshot,description,unit,quantity,unit_price,
    discount_pct,tax_pct,pricing_mode,suggested_unit_price,base_cost_snapshot,list_flete_pct_snapshot,list_utilidad_pct_snapshot,
    list_impuesto_pct_snapshot,manual_margin_pct,price_overridden_by,price_overridden_at,line_total,created_by)
 select saved_id,s.id,s.line_order,s.item_id,s.sku_snapshot,s.description,s.unit,x.quantity,s.unit_price,
    s.discount_pct,s.tax_pct,s.pricing_mode,s.suggested_unit_price,s.base_cost_snapshot,s.list_flete_pct_snapshot,s.list_utilidad_pct_snapshot,
    s.list_impuesto_pct_snapshot,s.manual_margin_pct,s.price_overridden_by,s.price_overridden_at,x.amount,auth.uid()
 from public._remito_return_calculate(o.id,saved_id,p_quantities) x join public.document_lines s on s.id=x.source_line_id
 order by s.line_order,s.id;
 insert into public.document_events(document_id,event_type,payload,created_by)
 values(saved_id,case when d.id is null then 'CREATED' else 'UPDATED' end,jsonb_build_object('source','remito_return_atomic','origin_document_id',o.id),auth.uid());
 if p_issue then perform public.issue_document(saved_id); end if;
 select jsonb_build_object('documentId',id,'status',status,'total',total) into op from public.documents where id=saved_id;
 insert into public.remito_workflow_requests values(p_company_id,auth.uid(),p_request_id,'RETURN_DRAFT',payload,op,now());
 return op;
end $$;

-- New internal / technician returns are explicitly internal, with no financial
-- customer or amount. Both existing reporting versions already exclude this
-- classification; historical cost snapshots stay intact for stock traceability.
create or replace function public.validate_document_recipient_rules()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_service_customer_id uuid;
  v_customer_is_occasional boolean;
  v_origin public.documents;
begin
  if new.doc_type='REMITO_DEVOLUCION' and new.customer_kind='INTERNO' then
    select * into v_origin from public.documents where id=new.origin_document_id and company_id=new.company_id and doc_type='REMITO';
    if not found or (v_origin.customer_kind<>'INTERNO' and (v_origin.technician_id is null or v_origin.customer_id is not null))
      or (new.status<>'ANULADO' and v_origin.status<>'EMITIDO')
      or v_origin.technician_id is distinct from new.technician_id
      or new.customer_id is not null or new.customer_name is not null or new.customer_tax_id is not null or new.customer_tax_condition is not null
      or new.payment_terms is not null or new.service_id is not null
      or new.internal_remito_type is distinct from (case when v_origin.customer_kind='INTERNO' then v_origin.internal_remito_type end)
      or new.total is distinct from 0::numeric or new.subtotal is distinct from 0::numeric or new.tax_total is distinct from 0::numeric
    then raise exception 'La devolución interna debe preservar el origen y técnico, sin importe comercial'; end if;
    return new;
  end if;
  if new.customer_kind = 'INTERNO' then
    if new.doc_type <> 'REMITO' then
      raise exception 'El destinatario interno solo aplica a remitos';
    end if;
    if new.technician_id is null then
      raise exception 'El remito interno requiere tecnico';
    end if;
    if new.internal_remito_type is null then
      raise exception 'El remito interno requiere tipo interno';
    end if;
    if new.customer_id is not null then
      raise exception 'El remito interno no puede tener cliente comercial';
    end if;
    if new.customer_name is not null or new.customer_tax_id is not null or new.customer_tax_condition is not null then
      raise exception 'El remito interno no puede tener datos comerciales o fiscales';
    end if;
    if new.payment_terms is not null then
      raise exception 'El remito interno no puede tener condicion de venta';
    end if;
    if new.service_id is not null then
      raise exception 'El remito interno no puede tener servicio asociado';
    end if;
  elsif new.customer_kind = 'EMPRESA' and new.customer_id is null then
    raise exception 'Empresa requiere un cliente registrado';
  end if;

  if new.customer_id is null then
    new.customer_tax_id := null;
    new.customer_tax_condition := null;
  end if;

  if new.service_id is not null then
    if new.doc_type <> 'REMITO' then
      raise exception 'Solo los remitos pueden asociarse a servicios';
    end if;
    if new.customer_kind = 'INTERNO' then
      raise exception 'Un remito interno no puede asociarse a servicios';
    end if;
    if new.customer_id is null then
      raise exception 'El remito asociado a un servicio requiere cliente registrado';
    end if;

    select job.customer_id
      into v_service_customer_id
    from public.service_job_services service
    join public.service_jobs job on job.id = service.job_id
    where service.id = new.service_id
      and service.company_id = new.company_id;

    if not found then
      raise exception 'Servicio no encontrado para la empresa del documento';
    end if;
    if v_service_customer_id is null then
      raise exception 'El servicio asociado no tiene cliente registrado';
    end if;
    if v_service_customer_id <> new.customer_id then
      raise exception 'El cliente del remito debe coincidir con el cliente del servicio';
    end if;

    select customer.is_occasional
      into v_customer_is_occasional
    from public.customers customer
    where customer.id = new.customer_id
      and customer.company_id = new.company_id;

    if not found then
      raise exception 'Cliente del remito no encontrado para la empresa';
    end if;
    if coalesce(v_customer_is_occasional, false) then
      raise exception 'Un remito de cliente ocasional no puede asociarse a servicios';
    end if;
  end if;

  return new;
end;
$$;

-- Existing commercial included-VAT behavior stays exactly as before; returns
-- use their original per-line tax snapshots rather than hardcoded 21%.
create or replace function public.normalize_document_included_vat()
returns trigger language plpgsql set search_path=public as $$
begin
 if new.doc_type='REMITO_DEVOLUCION' then
  if new.total is null or new.subtotal is null or new.tax_total is null
    or new.total<0 or new.subtotal<0 or new.tax_total<0 or new.total is distinct from new.subtotal+new.tax_total then
   raise exception 'El total de devolución no coincide con neto e IVA';
  end if;
  return new;
 end if;
 new.subtotal:=round(new.total/1.21,2); new.tax_total:=new.total-new.subtotal; return new;
end $$;

-- Keep the FIFO transaction and its movement/event implementation. The new
-- entry point acquires the locks and validates the grouped quantities first.
alter function public.issue_document(uuid) rename to _issue_document_fifo_legacy;
revoke all on function public._issue_document_fifo_legacy(uuid) from public,anon,authenticated;
create function public.issue_document(p_document_id uuid)
returns public.documents language plpgsql security definer set search_path=public,pg_temp as $$
declare d public.documents; o public.documents; x record; keys jsonb; calc record;
 gross numeric; net_total numeric; total_qty numeric; allow_negative boolean; shortages jsonb:='[]'::jsonb; result public.documents;
begin
 d:=public._remito_lock_document(p_document_id,'documents.issue');
 if d.doc_type not in ('REMITO','REMITO_DEVOLUCION') then raise exception 'Sólo los remitos y devoluciones se emiten'; end if;
 if d.status='EMITIDO' then return d; end if;
 if d.status<>'BORRADOR' then raise exception 'Sólo se pueden emitir borradores'; end if;
 if not exists(select 1 from public.document_lines where document_id=d.id) then raise exception 'El documento no contiene líneas'; end if;
 if exists(select 1 from public.document_lines l left join public.items i on i.id=l.item_id and i.company_id=d.company_id
   where l.document_id=d.id and (i.id is null or l.quantity<=0 or l.quantity::text in ('NaN','Infinity','-Infinity')
    or l.line_total<0 or l.line_total::text in ('NaN','Infinity','-Infinity') or l.unit_price<0 or l.unit_price::text in ('NaN','Infinity','-Infinity'))) then
   raise exception 'Hay productos, cantidades o importes inválidos';
 end if;
 perform 1 from public.items i where i.company_id=d.company_id and i.id in(select item_id from public.document_lines where document_id=d.id) order by i.id for update;
 if d.doc_type='REMITO' then
  select sum(line_total) into gross from public.document_lines where document_id=d.id;
  if gross is distinct from d.total or (d.customer_kind<>'INTERNO' and d.total<=0) then raise exception 'El total no coincide con las líneas del remito'; end if;
  select coalesce(allow_issue_remitos_without_stock,false) into allow_negative from public.company_settings where company_id=d.company_id;
  for x in select l.item_id,sum(l.quantity) qty,min(l.description) description from public.document_lines l where l.document_id=d.id group by l.item_id loop
   select coalesce(sum(public.stock_quantity_delta(m.type::text,m.quantity)),0) into total_qty from public.stock_movements m where m.company_id=d.company_id and m.item_id=x.item_id;
   if total_qty<x.qty then
    if not coalesce(allow_negative,false) then raise exception 'Stock insuficiente (disponible: %, requerido: %)',total_qty,x.qty; end if;
    shortages:=shortages||jsonb_build_array(jsonb_build_object('item_id',x.item_id,'description',x.description,'available',total_qty,'required',x.qty));
   end if;
  end loop;
 else
  select * into o from public.documents where id=d.origin_document_id and company_id=d.company_id and doc_type='REMITO';
  if not found or o.status<>'EMITIDO' or o.technician_id is distinct from d.technician_id
   or (case when o.customer_kind='INTERNO' or (o.technician_id is not null and o.customer_id is null) then null else o.customer_id end) is distinct from d.customer_id
   or (case when o.customer_kind='INTERNO' or (o.technician_id is not null and o.customer_id is null) then 'INTERNO'::public.document_customer_kind else o.customer_kind end) is distinct from d.customer_kind then
   raise exception 'El origen o destinatario de la devolución cambió'; end if;
  if exists(select 1 from public.document_lines where document_id=d.id and origin_line_id is null) then
   raise exception 'Revisá y guardá la devolución con sus líneas de origen antes de emitir';
  end if;
  select jsonb_agg(jsonb_build_object('origin_line_id',l.origin_line_id,'quantity',l.quantity) order by l.origin_line_id) into keys from public.document_lines l where l.document_id=d.id;
  select sum(c.amount),sum(c.net) into gross,net_total from public._remito_return_calculate(o.id,d.id,keys) c;
  if gross is distinct from d.total or net_total is distinct from d.subtotal or gross-net_total is distinct from d.tax_total
    or exists(select 1 from public._remito_return_calculate(o.id,d.id,keys) c
       join public.document_lines s on s.id=c.source_line_id
       join public.document_lines l on l.document_id=d.id and l.origin_line_id=s.id
       where l.line_total is distinct from c.amount or l.item_id is distinct from s.item_id or l.unit_price is distinct from s.unit_price
         or l.discount_pct is distinct from s.discount_pct or l.tax_pct is distinct from s.tax_pct
         or l.base_cost_snapshot is distinct from s.base_cost_snapshot) then
   raise exception 'La devolución cambió desde la revisión; volvé a guardarla';
  end if;
 end if;
 -- UTC draft date must not silently move to another business date. The same
 -- verified date is used by existing issue and Caja mechanisms.
 result:=public._issue_document_fifo_legacy(p_document_id);
 if d.doc_type='REMITO' then
   -- Update only the just-created emission event, within the same transaction.
   -- A grouped shortage can exist even if every individual row fitted.
   update public.document_events set payload=payload||jsonb_build_object('issued_without_stock',jsonb_array_length(shortages)>0,'stock_shortages',shortages)
   where document_id=d.id and event_type='REMITO_EMITIDO';
 end if;
 return result;
end $$;

-- Replace the old label-based helper. Debit evidence may be a document or
-- an actual registered receivable sale. Credits never exceed the attributable
-- real debit, and ambiguous/missing evidence cannot produce a credit.
create or replace function public.register_customer_account_credit_from_document(p_document_id uuid)
returns public.customer_account_entries language plpgsql security definer set search_path=public,pg_temp as $$
declare d public.documents; o public.documents; f jsonb; credit numeric; existing public.customer_account_entries;
begin
 select * into d from public.documents where id=p_document_id;
 if not found or d.doc_type<>'REMITO_DEVOLUCION' or d.status<>'EMITIDO' then return null; end if;
 select * into o from public.documents where id=d.origin_document_id and company_id=d.company_id for update;
 if not found or o.status<>'EMITIDO' or d.customer_id is distinct from o.customer_id then return null; end if;
 if o.customer_kind='INTERNO' or (o.technician_id is not null and o.customer_id is null) or o.customer_id is null then return null; end if;
 if not exists(select 1 from public.customers c where c.id=o.customer_id and c.company_id=o.company_id and not c.is_occasional) then return null; end if;
 select * into existing from public.customer_account_entries e where e.company_id=d.company_id and e.origin_type='DOCUMENT' and e.origin_id=d.id and e.entry_type='CREDIT';
 if found then return existing; end if;
 f:=public._remito_financial(o.id,d.id);
 credit:=least(d.total,coalesce((f->>'creditAvailable')::numeric,0));
 if f->>'kind'<>'ACCOUNT_CREDIT' or credit<=0 then return null; end if;
 return public.record_customer_account_entry(d.company_id,d.customer_id,'CREDIT','DOCUMENT',d.id,credit,
  'Crédito por devolución de remito',d.issue_date,null,jsonb_build_object('source','remito_return_workflow','origin_document_id',o.id,'origin_cash_sale_id',f->'cash_sale_id'),d.id,null);
end $$;

-- Reversal uses the credit actually posted, not the return face value.
create or replace function public.register_customer_account_debit_reversal_from_return_cancel(p_document_id uuid)
returns public.customer_account_entries language plpgsql security definer set search_path=public,pg_temp as $$
declare d public.documents; e public.customer_account_entries; existing public.customer_account_entries;
begin
 select * into d from public.documents where id=p_document_id;
 if not found or d.doc_type<>'REMITO_DEVOLUCION' then return null; end if;
 select * into e from public.customer_account_entries where company_id=d.company_id and origin_type='DOCUMENT' and origin_id=d.id and entry_type='CREDIT';
 if not found then return null; end if;
 select * into existing from public.customer_account_entries where company_id=d.company_id and origin_type='DOCUMENT' and origin_id=d.id and entry_type='DEBIT';
 if found then return existing; end if;
 return public.record_customer_account_entry(d.company_id,e.customer_id,'DEBIT','DOCUMENT',d.id,e.amount,
  'Reversa de crédito por anulación de devolución',(now() at time zone 'America/Argentina/Buenos_Aires')::date,null,
  jsonb_build_object('source','remito_return_cancel','reverses_entry_id',e.id,'origin_document_id',d.origin_document_id),d.id,null);
end $$;

alter function public.transition_document_status(uuid,public.document_status) rename to _transition_document_fifo_legacy;
revoke all on function public._transition_document_fifo_legacy(uuid,public.document_status) from public,anon,authenticated;
create function public.transition_document_status(p_document_id uuid,p_target_status public.document_status)
returns public.documents language plpgsql security definer set search_path=public,pg_temp as $$
declare d public.documents; result public.documents; debit public.customer_account_entries;
begin
 d:=public._remito_lock_document(p_document_id,case when p_target_status='ANULADO' then 'documents.cancel' else 'documents.approve' end);
 if d.status=p_target_status then return d; end if;
 if p_target_status='ANULADO' and d.doc_type='REMITO' and exists(select 1 from public.documents r where r.company_id=d.company_id and r.origin_document_id=d.id and r.doc_type='REMITO_DEVOLUCION' and r.status='EMITIDO') then
  raise exception 'Anulá primero las devoluciones emitidas del remito'; end if;
 if p_target_status='ANULADO' and d.doc_type in ('REMITO','REMITO_DEVOLUCION') and d.status='EMITIDO' then
  perform 1 from public.items i where i.company_id=d.company_id and i.id in(select l.item_id from public.document_lines l where l.document_id=d.id) order by i.id for update;
 end if;
 result:=public._transition_document_fifo_legacy(p_document_id,p_target_status);
 if d.doc_type='REMITO' and d.status='EMITIDO' and p_target_status='ANULADO' then
  select * into debit from public.customer_account_entries e where e.company_id=d.company_id and e.origin_type='DOCUMENT' and e.origin_id=d.id and e.entry_type='DEBIT';
  if found and not exists(select 1 from public.customer_account_entries e where e.company_id=d.company_id and e.origin_type='DOCUMENT' and e.origin_id=d.id and e.entry_type='CREDIT') then
   perform public.record_customer_account_entry(d.company_id,debit.customer_id,'CREDIT','DOCUMENT',d.id,debit.amount,
    'Reversa de débito por anulación de remito',(now() at time zone 'America/Argentina/Buenos_Aires')::date,null,jsonb_build_object('reverses_entry_id',debit.id,'source','remito_cancel'),d.id,null);
  end if;
 end if;
 return result;
end $$;

-- Refund is an explicit recorded transaction, not an external payment.
-- A linked origin cash sale is required and refunds cannot exceed its amount.
-- The current business date may differ from the return date; old adjustments
-- without linkage retain their original day-alignment behavior.
create or replace function public.validate_cash_adjustment_document()
returns trigger language plpgsql set search_path=public,pg_temp as $$
declare d public.documents; sale public.cash_sales; origin_doc public.documents; doc_date date;
begin
 select * into d from public.documents where id=new.document_id and company_id=new.company_id;
 if not found or d.doc_type<>'REMITO_DEVOLUCION' or d.status<>'EMITIDO' then raise exception 'Sólo devoluciones emitidas de esta empresa'; end if;
 doc_date:=coalesce(d.issue_date,(d.created_at at time zone 'America/Argentina/Buenos_Aires')::date);
 if new.refund_origin_cash_sale_id is null then
  if new.business_date<>doc_date then raise exception 'La fecha de caja debe coincidir con la fecha de emisión de la devolución'; end if;
 else
  if new.business_date<doc_date or new.business_date>(now() at time zone 'America/Argentina/Buenos_Aires')::date then raise exception 'Fecha de reintegro inválida'; end if;
  select * into origin_doc from public.documents where id=d.origin_document_id and company_id=d.company_id;
  select * into sale from public.cash_sales where id=new.refund_origin_cash_sale_id and company_id=d.company_id;
  if origin_doc.id is null or sale.id is null or sale.status='ANULADA' or origin_doc.status<>'EMITIDO'
    or origin_doc.customer_kind='INTERNO' or (origin_doc.technician_id is not null and origin_doc.customer_id is null)
    or not (sale.document_id=origin_doc.id or (sale.receipt_kind='FACTURA' and origin_doc.external_invoice_status='ACTIVE' and nullif(btrim(origin_doc.external_invoice_number),'') is not null and btrim(sale.receipt_reference)=btrim(origin_doc.external_invoice_number)))
    or sale.payment_method not in ('EFECTIVO','EFECTIVO_REMITO','EFECTIVO_FACTURABLE','POINT','TRANSFERENCIA')
    or new.amount_total>d.total then raise exception 'Reintegro de origen no verificable'; end if;
 end if;
 new.adjustment_kind:='REMITO_DEVOLUCION'; new.payment_method:='SERVICIOS_REMITO';
 new.amount_total:=coalesce(new.amount_total,d.total); new.signed_amount:=-new.amount_total;
 new.customer_id:=d.customer_id; new.customer_name_snapshot:=coalesce(nullif(btrim(d.customer_name),''),'Consumidor Final');
 return new;
end $$;

create function public.register_remito_return_refund(p_company_id uuid,p_document_id uuid,p_amount numeric,p_business_date date,p_notes text,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare d public.documents; o public.documents; adjustment public.cash_adjustments; cl public.cash_closures; f jsonb;
 previous public.remito_workflow_requests; payload jsonb; result jsonb; eligible numeric;
begin
 perform public._remito_scope(p_company_id,'cash.create');
 perform public._remito_scope(p_company_id,'cash.view');
 if p_request_id is null or p_amount is null or p_amount<=0 or p_amount<>round(p_amount,2) or p_amount::text in ('NaN','Infinity','-Infinity') or p_business_date is null or char_length(coalesce(p_notes,''))>5000 then
  raise exception 'Importe, fecha o solicitud de reintegro inválidos'; end if;
 payload:=jsonb_build_object('return',p_document_id,'amount',p_amount,'date',p_business_date,'notes',p_notes);
 perform pg_advisory_xact_lock(hashtextextended(p_company_id::text||':'||auth.uid()::text||':'||p_request_id::text,0));
 select * into previous from public.remito_workflow_requests w where w.company_id=p_company_id and w.actor_id=auth.uid() and w.request_id=p_request_id;
 if found then
  if previous.operation<>'REFUND' or previous.payload is distinct from payload then raise exception 'Identificador usado para otra solicitud'; end if;
  return previous.result;
 end if;
 if not exists(select 1 from public.documents where id=p_document_id and company_id=p_company_id and doc_type='REMITO_DEVOLUCION') then raise exception 'Devolución no disponible' using errcode='42501'; end if;
 d:=public._remito_lock_document(p_document_id,'cash.create');
 if d.status<>'EMITIDO' then raise exception 'La devolución debe estar emitida'; end if;
 select * into o from public.documents where id=d.origin_document_id and company_id=p_company_id;
 if p_business_date<d.issue_date or p_business_date>(now() at time zone 'America/Argentina/Buenos_Aires')::date then raise exception 'Fecha operativa de reintegro inválida'; end if;
 select * into adjustment from public.cash_adjustments where company_id=p_company_id and document_id=d.id and cancelled_at is null;
 if found then
  if adjustment.amount_total is distinct from p_amount or adjustment.business_date is distinct from p_business_date then raise exception 'Ya existe un reintegro activo para esta devolución'; end if;
 else
  f:=public._remito_financial(o.id,d.id); eligible:=coalesce((f->>'refundAvailable')::numeric,0);
  -- New return documents are verified by source-line calculations at emission.
  -- An old unlinked return is not assumed to have a reliable amount.
  if exists(select 1 from public.document_lines where document_id=d.id and origin_line_id is null) then
   raise exception 'Devolución histórica sin líneas de origen verificadas; requiere conciliación';
  end if;
  if f->>'kind'<>'CASH_REFUND' or coalesce((f->>'can_refund')::boolean,false)=false or p_amount>eligible then
   raise exception 'No hay un cobro real reintegrable por ese importe'; end if;
  select * into cl from public.cash_closures where company_id=p_company_id and business_date=p_business_date for update;
  if found and cl.status='CERRADO' then raise exception 'El cierre diario está cerrado; usá una fecha operativa abierta correspondiente al reintegro real'; end if;
  if not found then cl:=public.get_or_create_cash_closure(p_business_date,p_company_id); end if;
  select * into cl from public.cash_closures where id=cl.id and company_id=p_company_id for update;
  if not found or cl.status='CERRADO' then raise exception 'El cierre ya no está operativo'; end if;
  insert into public.cash_adjustments(company_id,business_date,occurred_at,document_id,adjustment_kind,payment_method,
    amount_total,signed_amount,customer_id,customer_name_snapshot,notes,created_by,refund_origin_cash_sale_id)
  values(p_company_id,p_business_date,now(),d.id,'REMITO_DEVOLUCION','SERVICIOS_REMITO',p_amount,-p_amount,
    d.customer_id,coalesce(d.customer_name,'Consumidor Final'),nullif(btrim(coalesce(p_notes,'')),''),auth.uid(),(f->>'cash_sale_id')::uuid)
  returning * into adjustment;
  perform public.recalculate_cash_closure_totals(cl.id);
 end if;
 result:=jsonb_build_object('adjustmentId',adjustment.id,'amount',adjustment.amount_total,'status','REGISTERED');
 insert into public.remito_workflow_requests values(p_company_id,auth.uid(),p_request_id,'REFUND',payload,result,now());
 return result;
end $$;

-- Existing callers can retrieve an already registered adjustment idempotently,
-- but cannot register a new refund through the amount/date-implicit legacy RPC.
create or replace function public.register_cash_adjustment_from_return(p_document_id uuid,p_business_date date default null,p_notes text default null)
returns public.cash_adjustments language plpgsql security definer set search_path=public,pg_temp as $$
declare d public.documents; a public.cash_adjustments;
begin
 select * into d from public.documents where id=p_document_id and doc_type='REMITO_DEVOLUCION';
 if not found then raise exception 'Devolución no disponible' using errcode='42501'; end if;
 perform public._remito_scope(d.company_id,'cash.create');
 perform public._remito_scope(d.company_id,'cash.view');
 select * into a from public.cash_adjustments where company_id=d.company_id and document_id=d.id and cancelled_at is null;
 if found then return a; end if;
 raise exception 'Registrá el ajuste de reintegro confirmado desde la devolución, indicando importe y fecha real';
end $$;

-- Cancellation takes origin/return lock before adjustment, like registration.
alter function public.cancel_cash_adjustment(uuid,text) rename to _cancel_cash_adjustment_legacy;
revoke all on function public._cancel_cash_adjustment_legacy(uuid,text) from public,anon,authenticated;
create function public.cancel_cash_adjustment(p_adjustment_id uuid,p_reason text default null)
returns public.cash_adjustments language plpgsql security definer set search_path=public,pg_temp as $$
declare a public.cash_adjustments; d public.documents;
begin
 select * into a from public.cash_adjustments where id=p_adjustment_id;
 if not found then raise exception 'Ajuste no disponible' using errcode='42501'; end if;
 perform public._remito_scope(a.company_id,'cash.cancel');
 perform public._remito_scope(a.company_id,'cash.view');
 d:=public._remito_lock_document(a.document_id,'cash.cancel');
 select * into a from public.cash_adjustments where id=p_adjustment_id and company_id=d.company_id and document_id=d.id for update;
 if not found then raise exception 'Ajuste no disponible'; end if;
 if a.cancelled_at is not null then return a; end if;
 if exists(select 1 from public.cash_closures cl where cl.company_id=a.company_id and cl.business_date=a.business_date and cl.status='CERRADO') then
  raise exception 'El día del reintegro ya está cerrado; no se modifica su histórico'; end if;
 return public._cancel_cash_adjustment_legacy(p_adjustment_id,p_reason);
end $$;
revoke all on function public.cancel_cash_adjustment(uuid,text) from public,anon,authenticated;
grant execute on function public.cancel_cash_adjustment(uuid,text) to authenticated;

-- Internal remitos cannot be directly registered in the commercial Caja.
alter function public.register_cash_sale_from_remito(uuid,uuid,public.cash_payment_method) rename to _register_cash_sale_from_remito_legacy;
revoke all on function public._register_cash_sale_from_remito_legacy(uuid,uuid,public.cash_payment_method) from public,anon,authenticated;
create function public.register_cash_sale_from_remito(p_company_id uuid,p_document_id uuid,p_payment_method public.cash_payment_method)
returns public.cash_sales language plpgsql security definer set search_path=public,pg_temp as $$
declare d public.documents;
begin
 perform public._remito_scope(p_company_id,'cash.create');
 select * into d from public.documents where id=p_document_id and company_id=p_company_id for update;
 if not found then raise exception 'Remito no disponible' using errcode='42501'; end if;
 if d.customer_kind='INTERNO' then raise exception 'El remito interno no genera venta de Caja'; end if;
 if exists(select 1 from public.documents r where r.company_id=d.company_id and r.origin_document_id=d.id and r.doc_type='REMITO_DEVOLUCION' and r.status='EMITIDO')
   and not exists(select 1 from public.cash_sales cs where cs.company_id=d.company_id and cs.status<>'ANULADA'
    and (cs.document_id=d.id or (cs.receipt_kind='FACTURA' and d.external_invoice_status='ACTIVE' and nullif(btrim(d.external_invoice_number),'') is not null and btrim(cs.receipt_reference)=btrim(d.external_invoice_number)))) then
  raise exception 'El remito ya tiene devoluciones emitidas y no tiene cobro registrado: requiere conciliación antes de registrar el importe completo';
 end if;
 return public._register_cash_sale_from_remito_legacy(p_company_id,p_document_id,p_payment_method);
end $$;

-- Serialize browser line writes with the same parent lock as issuance. This
-- protects a draft being issued from concurrent direct writes, including the
-- legacy compatibility path. Trusted administrative fixtures are not affected.
create function public._remito_guard_browser_line_write()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare d public.documents; id_to_lock uuid;
begin
 if coalesce(current_setting('role',true),'none') not in ('authenticated','anon') then return case when tg_op='DELETE' then old else new end; end if;
 if tg_op='UPDATE' and new.document_id is distinct from old.document_id then raise exception 'No se puede mover una línea entre documentos'; end if;
 id_to_lock:=case when tg_op='DELETE' then old.document_id else new.document_id end;
 select * into d from public.documents where id=id_to_lock for update;
 if not found and tg_op='DELETE' and pg_trigger_depth()>1 then return old; end if;
 if not found or d.status<>'BORRADOR' or not coalesce(public.is_company_member(auth.uid(),d.company_id),false) then
  raise exception 'El documento ya no es un borrador editable' using errcode='42501';
 end if;
 return case when tg_op='DELETE' then old else new end;
end $$;
create trigger remito_guard_browser_line_write before insert or update or delete on public.document_lines
for each row execute function public._remito_guard_browser_line_write();
revoke all on function public._remito_guard_browser_line_write() from public,anon,authenticated;

-- Protect the other existing Caja entry points from an INTERNAL document.
-- Identity-only trigger preserves attaching existing historical sales to a
-- closure without mutating their history.
create function public._remito_reject_internal_cash_sale()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if new.status='ANULADA' then return new; end if;
 if exists(select 1 from public.documents d where d.company_id=new.company_id and d.customer_kind='INTERNO'
    and (d.id=new.document_id or (new.receipt_kind='FACTURA' and d.external_invoice_status='ACTIVE'
    and nullif(btrim(d.external_invoice_number),'') is not null and btrim(d.external_invoice_number)=btrim(new.receipt_reference)))) then
   raise exception 'Los remitos internos no generan ventas en Caja';
 end if;
 return new;
end $$;
create trigger remito_reject_internal_cash_sale before insert or update of company_id,document_id,receipt_kind,receipt_reference
on public.cash_sales for each row execute function public._remito_reject_internal_cash_sale();
revoke all on function public._remito_reject_internal_cash_sale() from public,anon,authenticated;

-- Cash sale cancellation must reverse a CASH_SALE debit actually posted and
-- cannot invalidate an origin already returned. Original DOCUMENT debt is
-- reversed only when its remito is annulled.
alter function public.cancel_cash_sale(uuid,text) rename to _cancel_cash_sale_legacy;
revoke all on function public._cancel_cash_sale_legacy(uuid,text) from public,anon,authenticated;
create function public.cancel_cash_sale(p_sale_id uuid,p_reason text default null)
returns public.cash_sales language plpgsql security definer set search_path=public,pg_temp as $$
declare initial public.cash_sales; s public.cash_sales; result public.cash_sales; o public.documents; debit public.customer_account_entries;
begin
 select * into initial from public.cash_sales where id=p_sale_id;
 if not found then raise exception 'Venta no disponible' using errcode='42501'; end if;
 perform public._remito_scope(initial.company_id,'cash.cancel');
 select * into o from public.documents d where d.company_id=initial.company_id and d.doc_type='REMITO'
  and (d.id=initial.document_id or (initial.receipt_kind='FACTURA' and d.external_invoice_status='ACTIVE' and nullif(btrim(d.external_invoice_number),'') is not null and btrim(d.external_invoice_number)=btrim(initial.receipt_reference)))
  order by d.id limit 1 for update;
 select * into s from public.cash_sales where id=p_sale_id and company_id=initial.company_id for update;
 if not found then raise exception 'Venta no disponible'; end if;
 if s.status='ANULADA' then return s; end if;
 if o.id is not null and exists(select 1 from public.documents d where d.company_id=o.company_id and d.origin_document_id=o.id and d.doc_type='REMITO_DEVOLUCION' and d.status='EMITIDO') then
   raise exception 'Anulá primero las devoluciones emitidas antes de anular el cobro original';
 end if;
 result:=public._cancel_cash_sale_legacy(p_sale_id,p_reason);
 select * into debit from public.customer_account_entries e where e.company_id=s.company_id and e.origin_type='CASH_SALE' and e.origin_id=s.id and e.entry_type='DEBIT';
 if found and not exists(select 1 from public.customer_account_entries e where e.company_id=s.company_id and e.origin_type='CASH_SALE' and e.origin_id=s.id and e.entry_type='CREDIT') then
  perform public.record_customer_account_entry(s.company_id,debit.customer_id,'CREDIT','CASH_SALE',s.id,debit.amount,
   'Reversa de débito por anulación de venta',(now() at time zone 'America/Argentina/Buenos_Aires')::date,null,jsonb_build_object('source','cash_sale_cancel','reverses_entry_id',debit.id),null,s.id);
 end if;
 return result;
end $$;
revoke all on function public.cancel_cash_sale(uuid,text) from public,anon,authenticated;
grant execute on function public.cancel_cash_sale(uuid,text) to authenticated;

-- Only the guarded cancellation entry point may set a cash sale to ANULADA.
create function public._remito_guard_cash_sale_cancel()
returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
 if current_user in ('authenticated','anon') and new.status='ANULADA' and old.status is distinct from new.status then
  raise exception 'Usá la anulación de Caja para revertir el registro' using errcode='42501';
 end if;
 return new;
end $$;
create trigger remito_guard_cash_sale_cancel before update of status on public.cash_sales for each row execute function public._remito_guard_cash_sale_cancel();
revoke all on function public._remito_guard_cash_sale_cancel() from public,anon,authenticated;

-- Browser users may not create emitted headers, edit return snapshots or
-- invoke internal ledger helpers. Existing non-return draft routes keep RLS.
drop policy if exists documents_insert_company_member on public.documents;
create policy documents_insert_company_member on public.documents for insert to authenticated with check(
 status='BORRADOR' and document_number is null and doc_type<>'REMITO_DEVOLUCION' and origin_document_id is null
 and company_id in(select public.get_user_company_ids(auth.uid())) and public.has_company_permission(auth.uid(),company_id,'documents.create') and created_by=auth.uid());
drop policy if exists documents_update_company_member on public.documents;
create policy documents_update_company_member on public.documents for update to authenticated using(
 status='BORRADOR' and doc_type<>'REMITO_DEVOLUCION' and public.is_company_member(auth.uid(),company_id) and public.has_company_permission(auth.uid(),company_id,'documents.edit'))
 with check(status='BORRADOR' and doc_type<>'REMITO_DEVOLUCION' and document_number is null and origin_document_id is null and public.is_company_member(auth.uid(),company_id) and public.has_company_permission(auth.uid(),company_id,'documents.edit'));
drop policy if exists documents_delete_company_member on public.documents;
create policy documents_delete_company_member on public.documents for delete to authenticated using(status='BORRADOR' and doc_type<>'REMITO_DEVOLUCION' and public.is_company_member(auth.uid(),company_id) and public.has_company_permission(auth.uid(),company_id,'documents.edit'));
drop policy if exists document_lines_insert_company_member on public.document_lines;
create policy document_lines_insert_company_member on public.document_lines for insert to authenticated with check(origin_line_id is null and exists(select 1 from public.documents d where d.id=document_id and d.status='BORRADOR' and d.doc_type<>'REMITO_DEVOLUCION' and public.is_company_member(auth.uid(),d.company_id) and (d.created_by=auth.uid() or public.has_company_permission(auth.uid(),d.company_id,'documents.edit'))));
drop policy if exists document_lines_update_company_member on public.document_lines;
create policy document_lines_update_company_member on public.document_lines for update to authenticated using(exists(select 1 from public.documents d where d.id=document_id and d.status='BORRADOR' and d.doc_type<>'REMITO_DEVOLUCION' and public.is_company_member(auth.uid(),d.company_id) and (d.created_by=auth.uid() or public.has_company_permission(auth.uid(),d.company_id,'documents.edit'))))
with check(origin_line_id is null and exists(select 1 from public.documents d where d.id=document_id and d.status='BORRADOR' and d.doc_type<>'REMITO_DEVOLUCION' and public.is_company_member(auth.uid(),d.company_id) and (d.created_by=auth.uid() or public.has_company_permission(auth.uid(),d.company_id,'documents.edit'))));
drop policy if exists document_lines_delete_company_member on public.document_lines;
create policy document_lines_delete_company_member on public.document_lines for delete to authenticated using(exists(select 1 from public.documents d where d.id=document_id and d.status='BORRADOR' and d.doc_type<>'REMITO_DEVOLUCION' and public.is_company_member(auth.uid(),d.company_id) and (d.created_by=auth.uid() or public.has_company_permission(auth.uid(),d.company_id,'documents.edit'))));
revoke insert,update,delete,truncate on public.cash_adjustments from public,anon,authenticated;
-- The sole browser direct cash_sales insertion is a pending, unattached sale.
-- Remitos and facturas must use their already-guarded SECURITY DEFINER RPC.
drop policy if exists cash_sales_insert_company_member on public.cash_sales;
create policy cash_sales_insert_company_member on public.cash_sales for insert to authenticated with check(
 company_id in(select public.get_user_company_ids(auth.uid())) and created_by=auth.uid()
 and public.has_company_permission(auth.uid(),company_id,'cash.create')
 and receipt_kind='PENDIENTE' and document_id is null and receipt_reference is null);

revoke all on function public._remito_scope(uuid,text) from public,anon,authenticated;
revoke all on function public._remito_lock_document(uuid,text) from public,anon,authenticated;
revoke all on function public._remito_financial(uuid,uuid) from public,anon,authenticated;
revoke all on function public._remito_return_rows(uuid,uuid) from public,anon,authenticated;
revoke all on function public._remito_return_calculate(uuid,uuid,jsonb) from public,anon,authenticated;
revoke all on function public.register_customer_account_credit_from_document(uuid) from public,anon,authenticated;
revoke all on function public.register_customer_account_debit_reversal_from_return_cancel(uuid) from public,anon,authenticated;
revoke all on function public.get_remito_workflow_capability(uuid) from public,anon,authenticated;
revoke all on function public.get_remito_return_context(uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function public.save_remito_return_atomic(uuid,uuid,uuid,jsonb,text,boolean,uuid,timestamptz) from public,anon,authenticated;
revoke all on function public.register_remito_return_refund(uuid,uuid,numeric,date,text,uuid) from public,anon,authenticated;
revoke all on function public.issue_document(uuid) from public,anon,authenticated;
revoke all on function public.transition_document_status(uuid,public.document_status) from public,anon,authenticated;
revoke all on function public.register_cash_sale_from_remito(uuid,uuid,public.cash_payment_method) from public,anon,authenticated;
grant execute on function public.get_remito_workflow_capability(uuid) to authenticated;
grant execute on function public.get_remito_return_context(uuid,uuid,uuid) to authenticated;
grant execute on function public.save_remito_return_atomic(uuid,uuid,uuid,jsonb,text,boolean,uuid,timestamptz) to authenticated;
grant execute on function public.register_remito_return_refund(uuid,uuid,numeric,date,text,uuid) to authenticated;
grant execute on function public.issue_document(uuid) to authenticated;
grant execute on function public.transition_document_status(uuid,public.document_status) to authenticated;
grant execute on function public.register_cash_sale_from_remito(uuid,uuid,public.cash_payment_method) to authenticated;
notify pgrst,'reload schema';
commit;
