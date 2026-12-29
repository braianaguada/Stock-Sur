-- Supplier returns are physical lot-specific movements. Credit notes are separate.
begin;
create table public.purchase_supplier_returns (
 id uuid primary key,company_id uuid not null references public.companies(id),supplier_id uuid not null references public.suppliers(id),
 reference text not null,reference_key text not null,return_date date not null,reason text not null,
 status text not null default 'ISSUED' check(status in ('ISSUED','CANCELLED')),request_payload jsonb not null,
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 cancelled_by uuid references auth.users(id),cancelled_at timestamptz,cancel_reason text,
 unique(company_id,supplier_id,reference_key),
 check((status='ISSUED' and cancelled_at is null and cancelled_by is null and cancel_reason is null) or
       (status='CANCELLED' and cancelled_at is not null and cancelled_by is not null and cancel_reason is not null))
);
create table public.purchase_supplier_return_lines (
 id uuid primary key default gen_random_uuid(),company_id uuid not null references public.companies(id),return_id uuid not null references public.purchase_supplier_returns(id),
 receipt_line_id uuid not null references public.purchase_order_receipt_lines(id),lot_id uuid not null references public.stock_cost_lots(id),
 item_id uuid not null references public.items(id),item_name text not null,sku text not null,stock_unit text not null,
 quantity numeric not null check(quantity>0 and quantity<'Infinity'::numeric),effective_unit_cost numeric,
 planned_out_id uuid not null unique,planned_cancel_id uuid unique,
 unique(return_id,receipt_line_id)
);
create table public.purchase_supplier_return_credit_links (
 company_id uuid not null references public.companies(id),return_id uuid not null references public.purchase_supplier_returns(id),
 credit_id uuid not null references public.purchase_supplier_credit_notes(id),created_at timestamptz not null default now(),created_by uuid not null references auth.users(id),
 primary key(return_id,credit_id)
);
create index purchase_supplier_return_lines_lot_idx on public.purchase_supplier_return_lines(company_id,lot_id);
alter table public.purchase_supplier_returns enable row level security;
alter table public.purchase_supplier_return_lines enable row level security;
alter table public.purchase_supplier_return_credit_links enable row level security;
revoke all on public.purchase_supplier_returns,public.purchase_supplier_return_lines,public.purchase_supplier_return_credit_links from public,anon,authenticated;
alter table public.stock_movements add column purchase_return_line_id uuid references public.purchase_supplier_return_lines(id);
create unique index stock_purchase_return_movement_type_idx on public.stock_movements(purchase_return_line_id,type) where purchase_return_line_id is not null;

create function public._allocate_supplier_return_movement(p_company uuid,p_item uuid,p_movement uuid,p_line uuid,p_delta numeric) returns void
language plpgsql security definer set search_path=pg_catalog,public as $$
declare t record; v_available numeric;
begin
 select l.*,h.status into t from public.purchase_supplier_return_lines l join public.purchase_supplier_returns h on h.id=l.return_id and h.company_id=l.company_id
 where l.id=p_line and l.item_id=p_item and l.company_id=p_company;
 if not found then raise exception 'La devolución no corresponde a este producto o empresa';end if;
 if p_delta<0 then
  if t.status<>'ISSUED' or p_movement<>t.planned_out_id or abs(p_delta)<>t.quantity then raise exception 'Movimiento de devolución no autorizado';end if;
  select coalesce(sum(a.quantity),0) into v_available from public.stock_cost_allocations a where company_id=p_company and item_id=p_item and lot_id=t.lot_id;
  if v_available<t.quantity then raise exception 'La disponibilidad de esa partida cambió; no se reemplaza con otro lote';end if;
 elsif p_delta>0 then
  if t.status<>'CANCELLED' or p_movement is distinct from t.planned_cancel_id or p_delta<>t.quantity or
   not exists(select 1 from public.stock_cost_allocations a where a.company_id=p_company and a.item_id=p_item and a.lot_id=t.lot_id and a.movement_id=t.planned_out_id and a.quantity=-t.quantity)
  then raise exception 'Reversión de devolución no autorizada';end if;
 else raise exception 'Cantidad inválida';end if;
 insert into public.stock_cost_allocations(company_id,item_id,lot_id,movement_id,quantity) values(p_company,p_item,t.lot_id,p_movement,p_delta);
end $$;
revoke all on function public._allocate_supplier_return_movement(uuid,uuid,uuid,uuid,numeric) from public,anon,authenticated;

create function public.issue_purchase_supplier_return(p_company_id uuid,p_supplier_id uuid,p_id uuid,p_reference text,p_date date,p_reason text,p_lines jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare h public.purchase_supplier_returns; line_data record; candidate record; v_line public.purchase_supplier_return_lines; v_key text;
 v_payload jsonb; v_available numeric; v_cost numeric; v_move uuid;
begin
 if not public._purchase_intake_access(p_company_id,true) then raise exception 'Sin permiso de devolución' using errcode='42501';end if;
 if p_id is null or p_date is null or nullif(btrim(p_reference),'') is null or length(p_reference)>100 or nullif(btrim(p_reason),'') is null or length(p_reason)>500
 or jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 200 then raise exception 'Revisá referencia, motivo y renglones';end if;
 if exists(select 1 from jsonb_to_recordset(p_lines) a(receipt_line_id uuid,quantity numeric) where receipt_line_id is null or quantity is null or quantity<=0 or quantity>1e12 or quantity<>round(quantity,3))
 or exists(select 1 from jsonb_to_recordset(p_lines) a(receipt_line_id uuid) group by receipt_line_id having count(*)>1) then raise exception 'Cantidades de devolución inválidas';end if;
 v_key:=regexp_replace(upper(p_reference),'[^[:alnum:]]','','g');if v_key='' then raise exception 'Referencia inválida';end if;
 v_payload:=jsonb_build_object('supplier',p_supplier_id,'reference',v_key,'date',p_date,'reason',btrim(p_reason),'lines',p_lines);
 perform pg_advisory_xact_lock(hashtextextended(p_company_id::text||':supplier-return:'||p_id::text,0));
 select * into h from public.purchase_supplier_returns where company_id=p_company_id and id=p_id;
 if found then
  if h.request_payload is distinct from v_payload then raise exception 'La devolución ya fue registrada con otros datos';end if;
  return jsonb_build_object('return',to_jsonb(h)-'request_payload','replayed',true);
 end if;
 if not exists(select 1 from public.suppliers where company_id=p_company_id and id=p_supplier_id) then raise exception 'Proveedor no disponible';end if;
 insert into public.purchase_supplier_returns(id,company_id,supplier_id,reference,reference_key,return_date,reason,request_payload,created_by)
 values(p_id,p_company_id,p_supplier_id,btrim(p_reference),v_key,p_date,btrim(p_reason),v_payload,auth.uid()) returning * into h;
 perform i.id from public.items i where i.company_id=p_company_id and i.id in (select pl.item_id from public.purchase_order_receipt_lines pl
    join jsonb_to_recordset(p_lines) a(receipt_line_id uuid) on a.receipt_line_id=pl.id where pl.company_id=p_company_id) order by i.id for update;
 for line_data in select * from jsonb_to_recordset(p_lines) a(receipt_line_id uuid,quantity numeric) order by receipt_line_id loop
  select pl.id,pl.item_id,pl.item_name_snapshot,pl.item_sku_snapshot,pl.stock_unit_snapshot,l.id lot_id,l.unit_cost_ars,i.unit current_unit
  into candidate from public.purchase_order_receipt_lines pl join public.purchase_order_receipts pr on pr.id=pl.receipt_id and pr.company_id=pl.company_id
  left join public.supplier_purchase_orders po on po.id=pr.purchase_order_id and po.company_id=pr.company_id
  join public.stock_cost_lots l on l.company_id=pl.company_id and l.item_id=pl.item_id and l.movement_id=pl.movement_id and l.kind in('PURCHASE','UNVALUED')
  join public.items i on i.id=pl.item_id and i.company_id=pl.company_id
  where pl.id=line_data.receipt_line_id and pl.company_id=p_company_id and coalesce(pr.supplier_id,po.supplier_id)=p_supplier_id;
  if not found or public.normalize_sale_unit(candidate.current_unit) is distinct from public.normalize_sale_unit(candidate.stock_unit_snapshot) then raise exception 'Partida o unidad no verificable';end if;
  select coalesce(sum(a.quantity),0) into v_available from public.stock_cost_allocations a where a.company_id=p_company_id and a.item_id=candidate.item_id and a.lot_id=candidate.lot_id;
  if v_available<line_data.quantity then raise exception 'No hay stock suficiente de la partida original';end if;
  select c.landed_unit_cost into v_cost from public._current_purchase_cost_lots(p_company_id) c where c.lot_id=candidate.lot_id;
  if not found then v_cost:=candidate.unit_cost_ars;end if;
  v_move:=gen_random_uuid();
  insert into public.purchase_supplier_return_lines(company_id,return_id,receipt_line_id,lot_id,item_id,item_name,sku,stock_unit,quantity,effective_unit_cost,planned_out_id)
  values(p_company_id,h.id,candidate.id,candidate.lot_id,candidate.item_id,candidate.item_name_snapshot,candidate.item_sku_snapshot,candidate.stock_unit_snapshot,line_data.quantity,v_cost,v_move) returning * into v_line;
  insert into public.stock_movements(id,company_id,item_id,type,quantity,reference,created_by,purchase_return_line_id)
  values(v_move,p_company_id,candidate.item_id,'OUT',line_data.quantity,'Devolución a proveedor '||h.reference,auth.uid(),v_line.id);
 end loop;
 return jsonb_build_object('return',to_jsonb(h)-'request_payload','replayed',false);
end $$;

create function public.cancel_purchase_supplier_return(p_company_id uuid,p_return_id uuid,p_reason text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare h public.purchase_supplier_returns; l public.purchase_supplier_return_lines; v_move uuid;
begin
 if not public._purchase_intake_access(p_company_id,true) then raise exception 'Sin permiso' using errcode='42501';end if;
 if nullif(btrim(p_reason),'') is null or length(p_reason)>500 then raise exception 'Indicá un motivo';end if;
 select * into h from public.purchase_supplier_returns where id=p_return_id and company_id=p_company_id for update;
 if not found then raise exception 'Devolución no disponible';end if;
 if h.status='CANCELLED' then return to_jsonb(h)-'request_payload';end if;
 if exists(select 1 from public.purchase_supplier_return_credit_links b join public.purchase_supplier_credit_notes n on n.id=b.credit_id and n.company_id=b.company_id
 where b.return_id=h.id and n.cancelled_at is null) then raise exception 'La devolución tiene nota de crédito vinculada; conciliá primero';end if;
 perform i.id from public.items i join public.purchase_supplier_return_lines rl on rl.item_id=i.id and rl.company_id=i.company_id where rl.return_id=h.id order by i.id for update of i;
 update public.purchase_supplier_returns set status='CANCELLED',cancelled_by=auth.uid(),cancelled_at=now(),cancel_reason=btrim(p_reason) where id=h.id returning * into h;
 for l in select * from public.purchase_supplier_return_lines where return_id=h.id order by item_id,id loop
  if not exists(select 1 from public.items i where i.id=l.item_id and i.company_id=p_company_id and public.normalize_sale_unit(i.unit)=public.normalize_sale_unit(l.stock_unit))
  then raise exception 'La unidad del producto cambió; requiere conciliación';end if;
  v_move:=gen_random_uuid();update public.purchase_supplier_return_lines set planned_cancel_id=v_move where id=l.id;
  insert into public.stock_movements(id,company_id,item_id,type,quantity,reference,created_by,purchase_return_line_id)
  values(v_move,p_company_id,l.item_id,'IN',l.quantity,'Reversión de devolución proveedor '||h.reference,auth.uid(),l.id);
 end loop;
 return to_jsonb(h)-'request_payload';
end $$;

create function public.link_supplier_return_credit(p_company_id uuid,p_return_id uuid,p_credit_id uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare h public.purchase_supplier_returns;n public.purchase_supplier_credit_notes;
begin
 if not public._supplier_purchase_account_access(p_company_id,true) then raise exception 'Sin permiso' using errcode='42501';end if;
 select * into h from public.purchase_supplier_returns where id=p_return_id and company_id=p_company_id for update;
 if not found or h.status<>'ISSUED' then raise exception 'Devolución no disponible';end if;
 select * into n from public.purchase_supplier_credit_notes where id=p_credit_id and company_id=p_company_id and supplier_id=h.supplier_id for update;
 if not found or n.cancelled_at is not null then raise exception 'Nota de crédito no disponible';end if;
 if not exists(select 1 from public.purchase_supplier_return_lines l join public.purchase_cost_lot_bindings b on b.lot_id=l.lot_id and b.company_id=l.company_id
  where l.return_id=h.id and b.invoice_id=n.invoice_id) then raise exception 'La nota no corresponde a una factura de los productos devueltos';end if;
 insert into public.purchase_supplier_return_credit_links(company_id,return_id,credit_id,created_by) values(p_company_id,h.id,n.id,auth.uid()) on conflict do nothing;
 return jsonb_build_object('return_id',h.id,'credit_id',n.id);
end $$;

create function public.list_supplier_purchase_returns(p_company_id uuid,p_supplier_id uuid,p_page integer default 1,p_size integer default 20) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare v jsonb;
begin
 if not public._purchase_intake_access(p_company_id,false) then raise exception 'Sin permiso' using errcode='42501';end if;
 if p_page<1 or p_size not between 1 and 100 then raise exception 'Paginación inválida';end if;
 with h as (select * from public.purchase_supplier_returns where company_id=p_company_id and supplier_id=p_supplier_id),
 page as(select * from h order by return_date desc,id desc limit p_size offset(p_page-1)::bigint*p_size)
 select jsonb_build_object('total',(select count(*) from h),'rows',coalesce((select jsonb_agg((to_jsonb(page)-'request_payload')||jsonb_build_object(
 'lines',(select jsonb_agg(to_jsonb(l) order by l.id) from public.purchase_supplier_return_lines l where l.return_id=page.id),
 'credits',coalesce((select jsonb_agg(jsonb_build_object('id',n.id,'reference',n.credit_reference,'currency',n.currency,'amount',n.amount,'cancelled_at',n.cancelled_at)) from public.purchase_supplier_return_credit_links b join public.purchase_supplier_credit_notes n on n.id=b.credit_id where b.return_id=page.id and public._supplier_purchase_account_access(p_company_id,false)),'[]'::jsonb))
 order by return_date desc,id desc) from page),'[]'::jsonb)) into v;
 return v;
end $$;
revoke all on function public.issue_purchase_supplier_return(uuid,uuid,uuid,text,date,text,jsonb),public.cancel_purchase_supplier_return(uuid,uuid,text),public.link_supplier_return_credit(uuid,uuid,uuid),public.list_supplier_purchase_returns(uuid,uuid,integer,integer) from public,anon,authenticated;
grant execute on function public.issue_purchase_supplier_return(uuid,uuid,uuid,text,date,text,jsonb),public.cancel_purchase_supplier_return(uuid,uuid,text),public.link_supplier_return_credit(uuid,uuid,uuid),public.list_supplier_purchase_returns(uuid,uuid,integer,integer) to authenticated;

create or replace function public.track_stock_purchase_lots()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_delta numeric := public.stock_quantity_delta(new.type::text, new.quantity);
  v_remaining numeric;
  v_take numeric;
  v_lot uuid;
  v_row record;
  v_positive record;
  v_negative record;
  v_doc public.documents%rowtype;
  v_origin uuid;
  v_tracked boolean := false;
begin
  -- Serializes every receipt, document and manual movement for the same item.
  perform 1 from public.items where id = new.item_id and company_id = new.company_id for update;
  if not found then raise exception 'El producto no pertenece a la empresa'; end if;
  if not exists (select 1 from public.companies where id = new.company_id and status = 'ACTIVE') then
    raise exception 'La empresa debe estar activa para registrar stock';
  end if;
  if v_delta = 0 or abs(v_delta) >= 'Infinity'::numeric then
    raise exception 'La cantidad de stock debe ser finita y distinta de cero';
  end if;
  if new.unit_cost_ars is not null and (v_delta < 0 or new.cost_document_id is not null) then
    raise exception 'El costo de compra solo corresponde a ingresos manuales';
  end if;

  if new.purchase_return_line_id is not null then
    if new.cost_document_id is not null or new.unit_cost_ars is not null then raise exception 'La devolución de compra no puede mezclar otros orígenes';end if;
    perform public._allocate_supplier_return_movement(new.company_id,new.item_id,new.id,new.purchase_return_line_id,v_delta);
    v_tracked := true;
  end if;
  if new.cost_document_id is not null then
    select * into v_doc from public.documents where id = new.cost_document_id and company_id = new.company_id;
    if not found then raise exception 'Documento de stock ajeno a la empresa'; end if;
    if new.cost_is_cancellation then
      if v_doc.doc_type = 'REMITO' and exists (
        select 1 from public.documents where origin_document_id = v_doc.id
        and company_id = new.company_id and doc_type = 'REMITO_DEVOLUCION' and status = 'EMITIDO'
      ) then raise exception 'Anula primero las devoluciones emitidas del remito'; end if;
      -- Reverse the exact original allocations, including shortage compensation.
      for v_row in
        select a.* from public.stock_cost_allocations a
        join public.stock_movements m on m.id = a.movement_id
        where m.cost_document_id = v_doc.id and not m.cost_is_cancellation
          and m.company_id = new.company_id and m.item_id = new.item_id
          and a.company_id = new.company_id and a.item_id = new.item_id
          and not exists (
            select 1 from public.stock_movements previous
            where previous.cost_document_id = v_doc.id and previous.cost_is_cancellation
              and previous.company_id = new.company_id and previous.item_id = new.item_id and previous.id <> new.id
          )
      loop
        insert into public.stock_cost_allocations(company_id,item_id,lot_id,movement_id,quantity,source_allocation_id)
        values(new.company_id,new.item_id,v_row.lot_id,new.id,-v_row.quantity,v_row.source_allocation_id);
        v_tracked := true;
      end loop;
      -- Document lines may repeat an item: reverse only this movement's quantity.
      -- Emission/cancellation functions below aggregate by item to avoid duplicates.
    elsif v_doc.doc_type = 'REMITO_DEVOLUCION' then
      v_origin := v_doc.origin_document_id;
      v_remaining := v_delta;
      for v_row in
        select a.*, -a.quantity - coalesce((select sum(r.quantity)
          from public.stock_cost_allocations r where r.source_allocation_id = a.id),0) available
        from public.stock_cost_allocations a join public.stock_movements m on m.id = a.movement_id
        join public.stock_cost_lots l on l.id = a.lot_id
        where m.cost_document_id = v_origin and not m.cost_is_cancellation
          and m.company_id = new.company_id and m.item_id = new.item_id
          and a.quantity < 0 and a.company_id = new.company_id and a.item_id = new.item_id
        order by l.acquired_at,l.id,a.id
      loop
        v_tracked := true;
        v_take := least(v_remaining, greatest(v_row.available,0));
        if v_take > 0 then
          insert into public.stock_cost_allocations(company_id,item_id,lot_id,movement_id,quantity,source_allocation_id)
          values(new.company_id,new.item_id,v_row.lot_id,new.id,v_take,v_row.id);
          v_remaining := v_remaining - v_take;
          v_tracked := true;
        end if;
        exit when v_remaining = 0;
      end loop;
      if v_tracked and v_remaining <> 0 then raise exception 'La devolucion supera las unidades consumidas pendientes de devolver'; end if;
    end if;
  end if;

  if not v_tracked then
    if v_delta > 0 then
      insert into public.stock_cost_lots(company_id,item_id,movement_id,received_quantity,unit_cost_ars,supplier,kind)
      values(new.company_id,new.item_id,new.id,v_delta,new.unit_cost_ars,nullif(btrim(new.purchase_supplier),''),
        case when new.unit_cost_ars is null then 'UNVALUED' else 'PURCHASE' end) returning id into v_lot;
      insert into public.stock_cost_allocations(company_id,item_id,lot_id,movement_id,quantity)
      values(new.company_id,new.item_id,v_lot,new.id,v_delta);
    else
      v_remaining := -v_delta;
      for v_row in
        select l.id, sum(a.quantity) available from public.stock_cost_lots l
        join public.stock_cost_allocations a on a.lot_id = l.id
        where l.company_id = new.company_id and l.item_id = new.item_id
        group by l.id having sum(a.quantity) > 0 order by l.acquired_at,l.id
      loop
        v_take := least(v_remaining,v_row.available);
        insert into public.stock_cost_allocations(company_id,item_id,lot_id,movement_id,quantity)
        values(new.company_id,new.item_id,v_row.id,new.id,-v_take);
        v_remaining := v_remaining - v_take;
        exit when v_remaining = 0;
      end loop;
      if v_remaining > 0 then
        insert into public.stock_cost_lots(company_id,item_id,movement_id,received_quantity,kind)
        values(new.company_id,new.item_id,new.id,0,'SHORTAGE') returning id into v_lot;
        insert into public.stock_cost_allocations(company_id,item_id,lot_id,movement_id,quantity)
        values(new.company_id,new.item_id,v_lot,new.id,-v_remaining);
      end if;
    end if;
  end if;

  -- Cover previous negative stock before leaving newly received units available.
  -- Paired allocations do not change the total quantity of this movement.
  loop
    select l.id,sum(a.quantity) available into v_negative
    from public.stock_cost_lots l join public.stock_cost_allocations a on a.lot_id=l.id
    where l.company_id=new.company_id and l.item_id=new.item_id
    group by l.id having sum(a.quantity)<0 order by l.acquired_at,l.id limit 1;
    exit when not found;
    select l.id,sum(a.quantity) available into v_positive
    from public.stock_cost_lots l join public.stock_cost_allocations a on a.lot_id=l.id
    where l.company_id=new.company_id and l.item_id=new.item_id
    group by l.id having sum(a.quantity)>0 order by l.acquired_at,l.id limit 1;
    exit when not found;
    v_take := least(-v_negative.available,v_positive.available);
    insert into public.stock_cost_allocations(company_id,item_id,lot_id,movement_id,quantity) values
      (new.company_id,new.item_id,v_negative.id,new.id,v_take),
      (new.company_id,new.item_id,v_positive.id,new.id,-v_take);
  end loop;
  if (select coalesce(sum(quantity),0) from public.stock_cost_allocations where movement_id=new.id) <> v_delta then
    raise exception 'El movimiento no coincide con la asignacion de lotes';
  end if;
  return new;
end;
$$;


create function public.list_supplier_return_credit_candidates(p_company_id uuid,p_return_id uuid) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,public as $$
begin
 if not public._supplier_purchase_account_access(p_company_id,false) then raise exception 'Sin permiso' using errcode='42501';end if;
 if not exists(select 1 from public.purchase_supplier_returns h where h.id=p_return_id and h.company_id=p_company_id and h.status='ISSUED') then raise exception 'Devolución no disponible';end if;
 return coalesce((select jsonb_agg(to_jsonb(q) order by q.credit_date desc,q.id) from (
 select distinct n.id,n.credit_reference,n.credit_date,n.currency,n.amount,i.invoice_number
 from public.purchase_supplier_returns h join public.purchase_supplier_return_lines l on l.return_id=h.id and l.company_id=h.company_id
 join public.purchase_cost_lot_bindings b on b.lot_id=l.lot_id and b.company_id=l.company_id
 join public.purchase_supplier_credit_notes n on n.invoice_id=b.invoice_id and n.company_id=h.company_id and n.supplier_id=h.supplier_id and n.cancelled_at is null
 join public.purchase_cost_invoices i on i.id=n.invoice_id
 where h.id=p_return_id and h.company_id=p_company_id and not exists(select 1 from public.purchase_supplier_return_credit_links cl where cl.return_id=h.id and cl.credit_id=n.id)
 order by n.credit_date desc,n.id limit 100) q),'[]'::jsonb);
end $$;
revoke all on function public.list_supplier_return_credit_candidates(uuid,uuid) from public,anon,authenticated;
grant execute on function public.list_supplier_return_credit_candidates(uuid,uuid) to authenticated;

notify pgrst,'reload schema';
commit;
