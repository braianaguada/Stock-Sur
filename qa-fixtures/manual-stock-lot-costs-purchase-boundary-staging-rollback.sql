-- Run after 070/071 purchase fixtures in one outer rollback-only transaction on schema including 076000.
select set_config('request.jwt.claim.sub',pg_temp.qid('actor')::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.qid('actor'),'role','authenticated')::text,true);
set local role authenticated;
do $$declare c uuid:=pg_temp.qid('company'); r record; n int:=0;
begin
 for r in
  select l.id,l.item_id,sum(a.quantity) balance
  from public.stock_cost_lots l join public.purchase_order_receipt_lines p on p.movement_id=l.movement_id and p.company_id=l.company_id
  join public.stock_cost_allocations a on a.lot_id=l.id and a.company_id=l.company_id
  where l.company_id=c group by l.id,l.item_id having sum(a.quantity)>0
 loop
  n:=n+1;
  begin perform public.correct_stock_lot_unit_cost(c,r.id,1000,'QA no pisar factura','QA prueba','DOCUMENTED',null,gen_random_uuid(),r.balance);
  raise exception 'QA receipt-backed lot accepted manual cost';
  exception when invalid_parameter_value then if sqlerrm not like 'Compra vinculada:%' then raise;end if;end;
  if not exists(select 1 from jsonb_array_elements(public.list_stock_cost_lots(c,r.item_id)) x where (x->>'id')::uuid=r.id
   and not (x->>'can_correct_cost')::boolean and x->>'cost_correction_block_reason' like 'Compra vinculada:%') then raise exception 'QA receipt lot misleading correction capability';end if;
 end loop;
 if n<1 then raise exception 'QA purchase fixture no positive linked lots';end if;
end $$;
reset role;
select 'PASS: receipt-associated stock (with or without posted invoice) must use purchase valuation, never manual override' result;
