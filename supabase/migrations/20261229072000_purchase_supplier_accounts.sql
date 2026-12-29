-- Smart purchases phase 4: operational supplier balances. No transfer or payment is sent.
begin;

insert into public.permissions(code,module,action,description) values
 ('suppliers.account.view','suppliers','account.view','Ver saldos y pagos de proveedores'),
 ('suppliers.account.edit','suppliers','account.edit','Registrar pagos y notas de crédito de proveedores')
on conflict(code) do nothing;
insert into public.role_permissions(role_id,permission_id)
select r.id,p.id from public.roles r cross join public.permissions p where r.code='admin' and r.scope='COMPANY'
and p.code in ('suppliers.account.view','suppliers.account.edit') on conflict do nothing;
create function public._supplier_purchase_account_access(p_company uuid,p_edit boolean) returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select coalesce(auth.uid() is not null and public.is_company_operable(p_company) and public.is_company_member(auth.uid(),p_company)
 and public.has_company_permission(auth.uid(),p_company,'suppliers.view')
 and public.has_company_permission(auth.uid(),p_company,'suppliers.account.view')
 and (not p_edit or (coalesce(auth.jwt()->>'is_impersonation','false')<>'true' and public.has_company_permission(auth.uid(),p_company,'suppliers.account.edit'))),false)
$$;
revoke all on function public._supplier_purchase_account_access(uuid,boolean) from public,anon,authenticated;

create table public.purchase_payments (
 id uuid primary key,company_id uuid not null references public.companies(id),supplier_id uuid not null references public.suppliers(id),
 party_kind text not null check(party_kind in ('SUPPLIER','EXTERNAL_EXPENSE')), payee_snapshot text not null,
 payment_date date not null, method text not null check(method in ('EFECTIVO_CAJA','TRANSFERENCIA','OTRO')),
 payment_currency text not null check(payment_currency in ('ARS','USD')), payment_amount numeric(16,2) not null check(payment_amount>0),
 balance_currency text not null check(balance_currency in ('ARS','USD')), balance_amount numeric(16,2) not null check(balance_amount>0),
 exchange_rate numeric not null check(exchange_rate>0 and exchange_rate<'Infinity'::numeric),
 reference text not null, cash_expense_id uuid references public.cash_expenses(id), cash_link_origin text check(cash_link_origin in ('CREATED','LINKED')), request_payload jsonb not null,
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 cancelled_at timestamptz,cancelled_by uuid references auth.users(id),cancel_reason text,
 check((method='EFECTIVO_CAJA' and cash_expense_id is not null and payment_currency='ARS' and cash_link_origin is not null) or (method<>'EFECTIVO_CAJA' and cash_expense_id is null and cash_link_origin is null)),
 check((cancelled_at is null and cancelled_by is null and cancel_reason is null) or (cancelled_at is not null and cancelled_by is not null and cancel_reason is not null))
);
create unique index purchase_active_payment_reference on public.purchase_payments(company_id,supplier_id,party_kind,payment_date,method,payment_currency,payment_amount,lower(btrim(reference))) where cancelled_at is null;
create unique index purchase_active_cash_expense_link on public.purchase_payments(cash_expense_id) where cancelled_at is null and cash_expense_id is not null;
create table public.purchase_payment_allocations (
 payment_id uuid not null references public.purchase_payments(id),invoice_id uuid not null references public.purchase_cost_invoices(id),
 company_id uuid not null references public.companies(id), amount numeric(16,2) not null check(amount>0), expense_key text,
 primary key(payment_id,invoice_id)
);
create index purchase_payment_allocations_invoice_idx on public.purchase_payment_allocations(company_id,invoice_id,expense_key);
create table public.purchase_supplier_credit_notes (
 id uuid primary key, company_id uuid not null references public.companies(id),supplier_id uuid not null references public.suppliers(id),
 invoice_id uuid not null references public.purchase_cost_invoices(id),credit_key text not null,credit_reference text not null,
 credit_date date not null,currency text not null check(currency in ('ARS','USD')),amount numeric(16,2) not null check(amount>0),
 note text, evidence_path text,created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 cancelled_at timestamptz,cancelled_by uuid references auth.users(id),cancel_reason text,
 unique(company_id,supplier_id,credit_key)
);
alter table public.purchase_payments enable row level security;
alter table public.purchase_payment_allocations enable row level security;
alter table public.purchase_supplier_credit_notes enable row level security;
revoke all on public.purchase_payments,public.purchase_payment_allocations,public.purchase_supplier_credit_notes from public,anon,authenticated;

create function public._purchase_invoice_account(p_company_id uuid,p_supplier_id uuid)
returns table(invoice_id uuid,invoice_number text,issue_date date,currency text,gross numeric,paid numeric,credits numeric,balance numeric,revision integer)
language sql stable security definer set search_path=pg_catalog,public as $$
 select i.id,i.invoice_number,e.issue_date,e.currency,e.source_net+e.source_vat+e.source_supplier_charges,
  coalesce(p.paid,0),coalesce(n.credits,0),e.source_net+e.source_vat+e.source_supplier_charges-coalesce(p.paid,0)-coalesce(n.credits,0),i.current_revision
 from public.purchase_cost_invoices i join public.purchase_cost_events e on e.invoice_id=i.id and e.revision=i.current_revision and e.company_id=i.company_id
 left join lateral (select sum(a.amount) paid from public.purchase_payment_allocations a join public.purchase_payments p on p.id=a.payment_id and p.company_id=a.company_id
  where a.invoice_id=i.id and a.company_id=i.company_id and a.expense_key is null and p.cancelled_at is null and p.party_kind='SUPPLIER') p on true
 left join lateral (select sum(n.amount) credits from public.purchase_supplier_credit_notes n where n.invoice_id=i.id and n.company_id=i.company_id and n.cancelled_at is null) n on true
 where i.company_id=p_company_id and i.supplier_id=p_supplier_id
$$;
revoke all on function public._purchase_invoice_account(uuid,uuid) from public,anon,authenticated;

create function public._purchase_external_account(p_company_id uuid,p_supplier_id uuid)
returns table(invoice_id uuid,invoice_number text,expense_key text,reference text,payee text,category text,gross_ars numeric,paid_ars numeric,balance_ars numeric,revision integer)
language sql stable security definer set search_path=pg_catalog,public as $$
 select i.id,i.invoice_number,x.key,x.reference,x.payee,x.category,x.amount_ars+coalesce(x.tax_ars,0),
  coalesce(p.paid,0),x.amount_ars+coalesce(x.tax_ars,0)-coalesce(p.paid,0),i.current_revision
 from public.purchase_cost_invoices i join public.purchase_cost_events e on e.invoice_id=i.id and e.revision=i.current_revision and e.company_id=i.company_id
 cross join lateral (select x.*,lower(btrim(x.payee))||':'||lower(btrim(x.reference)) key from jsonb_to_recordset(e.expenses) x(reference text,payee text,category text,amount_ars numeric,tax_ars numeric)) x
 left join lateral (select sum(a.amount) paid from public.purchase_payment_allocations a join public.purchase_payments p on p.id=a.payment_id and p.company_id=a.company_id
  where a.invoice_id=i.id and a.company_id=i.company_id and a.expense_key=x.key and p.party_kind='EXTERNAL_EXPENSE' and p.cancelled_at is null) p on true
 where i.company_id=p_company_id and i.supplier_id=p_supplier_id
$$;
revoke all on function public._purchase_external_account(uuid,uuid) from public,anon,authenticated;

-- Historical payment amounts are never re-denominated by invoice revisions.
create function public.guard_paid_purchase_invoice_correction() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_currency text;
begin
 select e.currency into v_currency from public.purchase_cost_invoices i join public.purchase_cost_events e on e.invoice_id=i.id and e.revision=i.current_revision where i.id=new.invoice_id;
 if found and v_currency<>new.currency and (
  exists(select 1 from public.purchase_payment_allocations a join public.purchase_payments p on p.id=a.payment_id where a.invoice_id=new.invoice_id and p.cancelled_at is null)
  or exists(select 1 from public.purchase_supplier_credit_notes n where n.invoice_id=new.invoice_id and n.cancelled_at is null)
 ) then raise exception 'No se puede cambiar moneda con pagos o notas de crédito registrados';end if;
 if exists(select 1 from public.purchase_payment_allocations a join public.purchase_payments p on p.id=a.payment_id
  where a.invoice_id=new.invoice_id and p.cancelled_at is null and a.expense_key is not null and not exists(
    select 1 from jsonb_to_recordset(new.expenses) x(reference text,payee text)
    where lower(btrim(x.payee))||':'||lower(btrim(x.reference))=a.expense_key))
 then raise exception 'La revisión no puede quitar un gasto que tiene pagos registrados';end if;
 return new;
end $$;
revoke all on function public.guard_paid_purchase_invoice_correction() from public,anon,authenticated;
create trigger guard_paid_purchase_invoice_correction before insert on public.purchase_cost_events for each row execute function public.guard_paid_purchase_invoice_correction();

create function public.register_purchase_payment(
 p_company_id uuid,p_supplier_id uuid,p_id uuid,p_date date,p_method text,p_payment_currency text,p_payment_amount numeric,p_rate numeric,
 p_reference text,p_allocations jsonb,p_party_kind text default 'SUPPLIER',p_expense_key text default null,p_existing_cash_expense uuid default null
) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare x record; inv record; pay public.purchase_payments; exp public.cash_expenses; v_curr text; v_total numeric:=0; v_expected numeric;
 v_payee text; v_cash_id uuid; v_payload jsonb; v_count integer;
begin
 if not public._supplier_purchase_account_access(p_company_id,true) then raise exception 'Sin permiso para registrar pagos' using errcode='42501';end if;
 if p_id is null or p_date is null or p_method is null or p_method not in ('EFECTIVO_CAJA','TRANSFERENCIA','OTRO')
 or p_payment_currency is null or p_payment_currency not in ('ARS','USD') or p_party_kind is null or p_party_kind not in ('SUPPLIER','EXTERNAL_EXPENSE')
 or p_payment_amount is null or p_payment_amount<=0 or p_payment_amount>99999999999999.99 or p_payment_amount<>round(p_payment_amount,2)
 or p_rate is null or p_rate<=0 or p_rate>1e9 or nullif(btrim(p_reference),'') is null or length(p_reference)>200
 or jsonb_typeof(p_allocations) is distinct from 'array' or jsonb_array_length(p_allocations) not between 1 and 100
 or (p_party_kind='SUPPLIER' and p_expense_key is not null) or (p_party_kind='EXTERNAL_EXPENSE' and (p_expense_key is null or jsonb_array_length(p_allocations)<>1))
 or (p_method='EFECTIVO_CAJA' and p_payment_currency<>'ARS') or (p_method<>'EFECTIVO_CAJA' and p_existing_cash_expense is not null)
 then raise exception 'Datos de pago inválidos';end if;
 if exists(select 1 from jsonb_to_recordset(p_allocations) x(invoice_id uuid,amount numeric,revision integer) where invoice_id is null or amount is null or amount<=0 or amount>99999999999999.99 or amount<>round(amount,2) or revision is null)
 or exists(select 1 from jsonb_to_recordset(p_allocations) x(invoice_id uuid) group by invoice_id having count(*)>1) then raise exception 'Imputación de pago inválida';end if;
 v_payload:=jsonb_build_object('supplier',p_supplier_id,'date',p_date,'method',p_method,'currency',p_payment_currency,'amount',p_payment_amount,'rate',p_rate,'reference',btrim(p_reference),'allocations',p_allocations,'party',p_party_kind,'expense',p_expense_key,'cash',p_existing_cash_expense);
 perform pg_advisory_xact_lock(hashtextextended(p_company_id::text||':payment:'||p_id::text,0));
 select * into pay from public.purchase_payments where company_id=p_company_id and id=p_id;
 if found then
  if pay.request_payload is distinct from v_payload then raise exception 'El identificador ya está vinculado a otro pago';end if;
  return jsonb_build_object('payment',to_jsonb(pay)-'request_payload','replayed',true);
 end if;
 select name into v_payee from public.suppliers where id=p_supplier_id and company_id=p_company_id;
 if not found then raise exception 'Proveedor no disponible';end if;
 -- Serializes allocations/revisions by invoice; duplicate and concurrent payments are bounded.
 perform i.id from public.purchase_cost_invoices i join jsonb_to_recordset(p_allocations) alloc(invoice_id uuid) on alloc.invoice_id=i.id
 where i.company_id=p_company_id and i.supplier_id=p_supplier_id order by i.id for update of i;
 for x in select * from jsonb_to_recordset(p_allocations) q(invoice_id uuid,amount numeric,revision integer) order by invoice_id loop
  if p_party_kind='SUPPLIER' then
   select z.currency,z.balance,z.revision into inv from public._purchase_invoice_account(p_company_id,p_supplier_id) z where z.invoice_id=x.invoice_id;
  else
   select 'ARS' currency,z.balance_ars balance,z.revision,z.payee into inv from public._purchase_external_account(p_company_id,p_supplier_id) z where z.invoice_id=x.invoice_id and z.expense_key=p_expense_key;
   if found then v_payee:=inv.payee;end if;
  end if;
  if not found or inv.revision<>x.revision or inv.balance<x.amount then raise exception 'La deuda cambió o el importe supera el saldo disponible' using errcode='40001';end if;
  if v_curr is not null and v_curr<>inv.currency then raise exception 'Separá los pagos por moneda del comprobante';end if;
  v_curr:=inv.currency;v_total:=v_total+x.amount;
 end loop;
 if p_payment_currency=v_curr then if p_rate<>1 then raise exception 'En la misma moneda el factor debe ser uno';end if;v_expected:=v_total;
 elsif p_payment_currency='ARS' then v_expected:=round(v_total*p_rate,2);
 else v_expected:=round(v_total/p_rate,2);end if;
 if v_expected<>p_payment_amount then raise exception 'El pago no coincide con las imputaciones y el tipo de cambio';end if;
 if p_method='EFECTIVO_CAJA' then
  if not coalesce(public.has_company_permission(auth.uid(),p_company_id,'cash.view'),false)
  or not coalesce(public.has_company_permission(auth.uid(),p_company_id,'cash.create'),false) then raise exception 'Sin permiso de Caja' using errcode='42501';end if;
  if p_existing_cash_expense is not null then
   if not coalesce(public.has_company_permission(auth.uid(),p_company_id,'cash.edit'),false) then raise exception 'Sin permiso para vincular un gasto existente' using errcode='42501';end if;
   select * into exp from public.cash_expenses where company_id=p_company_id and id=p_existing_cash_expense for update;
   if not found or exp.cancelled_at is not null or exp.business_date<>p_date or exp.expense_kind<>'CAJA' or exp.amount_total<>p_payment_amount or exists(select 1 from public.purchase_payments where cash_expense_id=exp.id and cancelled_at is null)
   then raise exception 'El gasto existente no coincide o ya fue vinculado';end if;
   v_cash_id:=exp.id;
  else
   insert into public.cash_expenses(company_id,business_date,spent_at,expense_kind,category,amount_total,description,has_receipt,receipt_reference,notes,created_by)
   values(p_company_id,p_date,clock_timestamp(),'CAJA','INSUMOS',p_payment_amount,'Pago de compra: '||v_payee,false,null,'Pago real confirmado desde compras. Referencia: '||btrim(p_reference),auth.uid()) returning id into v_cash_id;
  end if;
 end if;
 insert into public.purchase_payments(id,company_id,supplier_id,party_kind,payee_snapshot,payment_date,method,payment_currency,payment_amount,balance_currency,balance_amount,exchange_rate,reference,cash_expense_id,cash_link_origin,request_payload,created_by)
 values(p_id,p_company_id,p_supplier_id,p_party_kind,v_payee,p_date,p_method,p_payment_currency,p_payment_amount,v_curr,v_total,p_rate,btrim(p_reference),v_cash_id,case when p_method='EFECTIVO_CAJA' then case when p_existing_cash_expense is null then 'CREATED' else 'LINKED' end end,v_payload,auth.uid()) returning * into pay;
 insert into public.purchase_payment_allocations(payment_id,invoice_id,company_id,amount,expense_key)
 select pay.id,alloc.invoice_id,p_company_id,alloc.amount,p_expense_key from jsonb_to_recordset(p_allocations) alloc(invoice_id uuid,amount numeric);
 return jsonb_build_object('payment',to_jsonb(pay)-'request_payload','replayed',false);
end $$;

create function public.guard_purchase_payment_cash_expense() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
declare p public.purchase_payments;
begin
 select * into p from public.purchase_payments where cash_expense_id=old.id and company_id=old.company_id and cancelled_at is null;
 if not found then if tg_op='DELETE' then return old;else return new;end if;end if;
 if tg_op='DELETE' then raise exception 'El gasto está vinculado a un pago de proveedor';end if;

 if new.amount_total is distinct from old.amount_total or new.expense_kind is distinct from old.expense_kind or new.business_date is distinct from old.business_date or new.company_id is distinct from old.company_id
  or (new.cancelled_at is distinct from old.cancelled_at and p.cancelled_at is null)
 then raise exception 'Gestioná este gasto desde el pago vinculado en Compras';end if;
 return new;
end $$;
revoke all on function public.guard_purchase_payment_cash_expense() from public,anon,authenticated;
create trigger guard_purchase_payment_cash_expense before update or delete on public.cash_expenses for each row execute function public.guard_purchase_payment_cash_expense();

create function public.cancel_purchase_payment(p_company_id uuid,p_payment_id uuid,p_reason text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare p public.purchase_payments;
begin
 if not public._supplier_purchase_account_access(p_company_id,true) then raise exception 'Sin permiso' using errcode='42501';end if;
 if nullif(btrim(p_reason),'') is null or length(p_reason)>300 then raise exception 'Indicá un motivo';end if;
 select * into p from public.purchase_payments where company_id=p_company_id and id=p_payment_id for update;
 if not found then raise exception 'Pago no disponible';end if;
 if p.cancelled_at is not null then return to_jsonb(p)-'request_payload';end if;
 perform i.id from public.purchase_cost_invoices i join public.purchase_payment_allocations a on a.invoice_id=i.id where a.payment_id=p.id order by i.id for update of i;
 if p.cash_expense_id is not null and p.cash_link_origin='CREATED' and not coalesce(public.has_company_permission(auth.uid(),p_company_id,'cash.cancel'),false) then raise exception 'Sin permiso para anular gasto vinculado' using errcode='42501';end if;
 update public.purchase_payments set cancelled_at=now(),cancelled_by=auth.uid(),cancel_reason=btrim(p_reason) where id=p.id returning * into p;
 if p.cash_expense_id is not null and p.cash_link_origin='CREATED' then perform public.cancel_cash_expense(p.cash_expense_id,'Anulación de pago de compra: '||btrim(p_reason));end if;
 return to_jsonb(p)-'request_payload';
end $$;

create function public.register_purchase_credit_note(p_company_id uuid,p_supplier_id uuid,p_id uuid,p_invoice_id uuid,p_reference text,p_date date,p_amount numeric,p_revision integer,p_note text default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare n public.purchase_supplier_credit_notes; inv record; v_key text;
begin
 if not public._supplier_purchase_account_access(p_company_id,true) then raise exception 'Sin permiso' using errcode='42501';end if;
 if p_id is null or p_date is null or p_amount is null or p_amount<=0 or p_amount>99999999999999.99 or p_amount<>round(p_amount,2) or nullif(btrim(p_reference),'') is null or length(p_reference)>150 or length(coalesce(p_note,''))>500 then raise exception 'Nota de crédito inválida';end if;
 v_key:=regexp_replace(upper(p_reference),'[^[:alnum:]]','','g');if v_key='' then raise exception 'Referencia inválida';end if;
 perform i.id from public.purchase_cost_invoices i where i.company_id=p_company_id and i.supplier_id=p_supplier_id and i.id=p_invoice_id for update;
 if not found then raise exception 'Factura no disponible';end if;
 select * into n from public.purchase_supplier_credit_notes where company_id=p_company_id and id=p_id;
 if found then
  if n.invoice_id<>p_invoice_id or n.credit_key<>v_key or n.amount<>p_amount or n.credit_date<>p_date then raise exception 'Identificador de nota ya usado';end if;
  return to_jsonb(n);
 end if;
 select * into inv from public._purchase_invoice_account(p_company_id,p_supplier_id) a where a.invoice_id=p_invoice_id;
 if not found or inv.revision<>p_revision or p_amount>inv.gross-inv.credits then raise exception 'La nota supera el importe disponible o la factura cambió';end if;
 if exists(select 1 from public.purchase_supplier_credit_notes where company_id=p_company_id and supplier_id=p_supplier_id and credit_key=v_key) then raise exception 'Nota de crédito ya registrada';end if;
 insert into public.purchase_supplier_credit_notes(id,company_id,supplier_id,invoice_id,credit_key,credit_reference,credit_date,currency,amount,note,created_by)
 values(p_id,p_company_id,p_supplier_id,p_invoice_id,v_key,btrim(p_reference),p_date,inv.currency,p_amount,nullif(btrim(p_note),''),auth.uid()) returning * into n;
 return to_jsonb(n);
end $$;

create function public.cancel_purchase_credit_note(p_company_id uuid,p_id uuid,p_reason text) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare n public.purchase_supplier_credit_notes;
begin
 if not public._supplier_purchase_account_access(p_company_id,true) then raise exception 'Sin permiso' using errcode='42501';end if;
 if nullif(btrim(p_reason),'') is null or length(p_reason)>300 then raise exception 'Indicá un motivo';end if;
 select * into n from public.purchase_supplier_credit_notes where company_id=p_company_id and id=p_id for update;
 if not found then raise exception 'Nota no disponible';end if;
 if n.cancelled_at is not null then return to_jsonb(n);end if;
 perform 1 from public.purchase_cost_invoices where id=n.invoice_id for update;
 update public.purchase_supplier_credit_notes set cancelled_at=now(),cancelled_by=auth.uid(),cancel_reason=btrim(p_reason) where id=n.id returning * into n;
 return to_jsonb(n);
end $$;

create function public.get_supplier_purchase_account(p_company_id uuid,p_supplier_id uuid,p_page integer default 1,p_size integer default 20) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare v jsonb;
begin
 if not public._supplier_purchase_account_access(p_company_id,false) then raise exception 'Sin permiso' using errcode='42501';end if;
 if p_page<1 or p_size not between 1 and 100 then raise exception 'Paginación inválida';end if;
 if not exists(select 1 from public.suppliers where id=p_supplier_id and company_id=p_company_id) then raise exception 'Proveedor no disponible' using errcode='42501';end if;
 with invoices as (select * from public._purchase_invoice_account(p_company_id,p_supplier_id)),
 ext as (select * from public._purchase_external_account(p_company_id,p_supplier_id)),
 summary as (select currency,sum(gross) gross,sum(paid) paid,sum(credits) credits,sum(greatest(balance,0)) due,sum(greatest(-balance,0)) credit_balance from invoices group by currency),
 ip as (select * from invoices order by issue_date desc,invoice_id desc limit p_size offset (p_page-1)::bigint*p_size),
 ep as (select * from ext order by invoice_number,expense_key limit p_size offset (p_page-1)::bigint*p_size),
 payments as (select p.* from public.purchase_payments p where p.company_id=p_company_id and p.supplier_id=p_supplier_id order by p.payment_date desc,p.id desc limit p_size offset (p_page-1)::bigint*p_size),
 credits as (select n.* from public.purchase_supplier_credit_notes n where n.company_id=p_company_id and n.supplier_id=p_supplier_id order by n.credit_date desc,n.id desc limit p_size offset (p_page-1)::bigint*p_size)
 select jsonb_build_object('summary',coalesce((select jsonb_agg(to_jsonb(summary) order by currency) from summary),'[]'::jsonb),
 'invoices',coalesce((select jsonb_agg(to_jsonb(ip) order by issue_date desc,invoice_id desc) from ip),'[]'::jsonb),'invoice_count',(select count(*) from invoices),
 'external',coalesce((select jsonb_agg(to_jsonb(ep) order by invoice_number,expense_key) from ep),'[]'::jsonb),'external_count',(select count(*) from ext),
 'external_due_ars',coalesce((select sum(greatest(balance_ars,0)) from ext),0),
 'external_credit_ars',coalesce((select sum(greatest(-balance_ars,0)) from ext),0),
 'payments',coalesce((select jsonb_agg((to_jsonb(payments)-'request_payload')||jsonb_build_object('allocations',coalesce((select jsonb_agg(jsonb_build_object('invoice_id',a.invoice_id,'invoice_number',i.invoice_number,'amount',a.amount,'expense_key',a.expense_key) order by a.invoice_id) from public.purchase_payment_allocations a join public.purchase_cost_invoices i on i.id=a.invoice_id where a.payment_id=payments.id),'[]'::jsonb)) order by payment_date desc,id desc) from payments),'[]'::jsonb),
 'payment_count',(select count(*) from public.purchase_payments where company_id=p_company_id and supplier_id=p_supplier_id),
 'credits',coalesce((select jsonb_agg(to_jsonb(credits) order by credit_date desc,id desc) from credits),'[]'::jsonb),
 'credit_count',(select count(*) from public.purchase_supplier_credit_notes where company_id=p_company_id and supplier_id=p_supplier_id)) into v;
 return v;
end $$;

revoke all on function public.register_purchase_payment(uuid,uuid,uuid,date,text,text,numeric,numeric,text,jsonb,text,text,uuid),public.cancel_purchase_payment(uuid,uuid,text),
 public.register_purchase_credit_note(uuid,uuid,uuid,uuid,text,date,numeric,integer,text),public.cancel_purchase_credit_note(uuid,uuid,text),public.get_supplier_purchase_account(uuid,uuid,integer,integer) from public,anon,authenticated;
grant execute on function public.register_purchase_payment(uuid,uuid,uuid,date,text,text,numeric,numeric,text,jsonb,text,text,uuid),public.cancel_purchase_payment(uuid,uuid,text),
 public.register_purchase_credit_note(uuid,uuid,uuid,uuid,text,date,numeric,integer,text),public.cancel_purchase_credit_note(uuid,uuid,text),public.get_supplier_purchase_account(uuid,uuid,integer,integer) to authenticated;

create function public.list_purchase_cash_payment_candidates(p_company_id uuid,p_date date,p_amount numeric) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,public as $$
begin
 if not public._supplier_purchase_account_access(p_company_id,true) or not coalesce(public.has_company_permission(auth.uid(),p_company_id,'cash.view'),false)
 or not coalesce(public.has_company_permission(auth.uid(),p_company_id,'cash.edit'),false) then raise exception 'Sin permiso para consultar gastos de Caja' using errcode='42501';end if;
 if p_date is null or p_amount is null or p_amount<=0 or p_amount<>round(p_amount,2) then raise exception 'Fecha e importe requeridos';end if;
 return coalesce((select jsonb_agg(to_jsonb(q) order by q.spent_at desc,q.id) from (
 select e.id,e.business_date,e.spent_at,e.amount_total,e.description,e.receipt_reference
 from public.cash_expenses e where e.company_id=p_company_id and e.business_date=p_date and e.expense_kind='CAJA' and e.amount_total=p_amount
 and e.cancelled_at is null and not exists(select 1 from public.purchase_payments p where p.cash_expense_id=e.id and p.cancelled_at is null)
 order by e.spent_at desc,e.id limit 50) q),'[]'::jsonb);
end $$;
revoke all on function public.list_purchase_cash_payment_candidates(uuid,date,numeric) from public,anon,authenticated;
grant execute on function public.list_purchase_cash_payment_candidates(uuid,date,numeric) to authenticated;

notify pgrst,'reload schema';
commit;
