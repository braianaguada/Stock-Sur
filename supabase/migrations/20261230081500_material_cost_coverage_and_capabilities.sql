begin;
-- Read-only compatibility check. Never attempt a write merely to probe a preview schema.
create function public.stock_entry_capabilities(p_company_id uuid) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,public as $$
begin
 if auth.uid() is null or not coalesce(public.is_company_operable(p_company_id),false)
 or not coalesce(public.is_company_member(auth.uid(),p_company_id),false)
 or not coalesce(public.has_company_permission(auth.uid(),p_company_id,'stock.edit'),false) then
 raise exception 'Sin permiso para registrar stock' using errcode='42501'; end if;
 return jsonb_build_object(
  'legacy',to_regprocedure('public.register_item_stock_entry_atomic(uuid,uuid,uuid,numeric)') is not null,
  'v2',to_regprocedure('public.register_item_stock_entry_atomic_v2(uuid,uuid,uuid,numeric,numeric,uuid,boolean)') is not null,
  'manual',to_regprocedure('public.register_manual_stock_movement_atomic(uuid,uuid,uuid,public.movement_type,numeric,text,numeric,text)') is not null);
end $$;
revoke all on function public.stock_entry_capabilities(uuid) from public,anon,authenticated;
grant execute on function public.stock_entry_capabilities(uuid) to authenticated;

-- Bounded read of actual FIFO allocation history for issued documents.
-- Duplicate item lines are grouped before reconciling allocation quantity.
-- The original lot cost or captured manual revision is used; catalog cost
-- and later estimated revisions are not historical acquisition costs.
create function public.get_document_material_cost_coverage(
 p_company_id uuid,p_document_ids uuid[],p_include_returns boolean default false
) returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare result jsonb;
begin
 if auth.uid() is null or not coalesce(public.is_company_operable(p_company_id),false)
 or not coalesce(public.is_company_member(auth.uid(),p_company_id),false)
 or not coalesce(public.has_company_permission(auth.uid(),p_company_id,'documents.view'),false)
 or not coalesce(public.has_company_permission(auth.uid(),p_company_id,'stock.view'),false) then
 raise exception 'Sin permiso para consultar costos de documentos' using errcode='42501'; end if;
 if p_document_ids is null or cardinality(p_document_ids)>40 then
 raise exception 'Consultar hasta 40 documentos por vez' using errcode='22023'; end if;
 with selected as (
  select d.id,d.id root_id,d.doc_type::text kind
  from public.documents d where d.company_id=p_company_id and d.id=any(p_document_ids)
  and d.status='EMITIDO' and d.doc_type in ('REMITO','REMITO_DEVOLUCION')
  union all
  select r.id,d.id,r.doc_type::text from public.documents d join public.documents r
    on r.origin_document_id=d.id and r.company_id=d.company_id
  where p_include_returns and d.company_id=p_company_id and d.id=any(p_document_ids)
    and d.status='EMITIDO' and d.doc_type='REMITO' and r.status='EMITIDO' and r.doc_type='REMITO_DEVOLUCION'
    and not(r.id=any(p_document_ids))
 ), expected as (
  select s.id,s.root_id,s.kind,l.item_id,sum(l.quantity) expected_qty
  from selected s left join public.document_lines l on l.document_id=s.id
  group by s.id,s.root_id,s.kind,l.item_id
 ), allocations as (
  select e.id,e.item_id,e.expected_qty,e.root_id,e.kind,
   coalesce(sum(abs(a.quantity)),0) allocated_qty,
   coalesce(sum(abs(a.quantity)) filter(where (case when a.manual_cost_revision_id is not null then a.manual_unit_cost_snapshot else lot.unit_cost_ars end) is not null),0) known_qty,
   coalesce(sum(abs(a.quantity)*(case when a.manual_cost_revision_id is not null then a.manual_unit_cost_snapshot else lot.unit_cost_ars end)),0) amount
  from expected e
  left join public.stock_movements m on m.cost_document_id=e.id and m.company_id=p_company_id and m.item_id=e.item_id and not m.cost_is_cancellation
  left join public.stock_cost_allocations a on a.movement_id=m.id and a.company_id=p_company_id and a.item_id=e.item_id
    and ((e.kind='REMITO' and a.quantity<0) or (e.kind='REMITO_DEVOLUCION' and a.quantity>0))
  left join public.stock_cost_lots lot on lot.id=a.lot_id and lot.company_id=p_company_id and lot.item_id=e.item_id
  group by e.id,e.item_id,e.expected_qty,e.root_id,e.kind
 ), per_doc as (
  select root_id document_id,
   coalesce(sum(case when expected_qty=allocated_qty and item_id is not null and expected_qty>0 then
      amount * case when p_include_returns and kind='REMITO_DEVOLUCION' then -1 else 1 end else 0 end),0) known_cost,
   count(*) filter(where expected_qty=allocated_qty and known_qty=expected_qty and expected_qty>0 and item_id is not null) known_groups,
   count(*) total_groups
  from allocations group by root_id
 )
 select coalesce(jsonb_agg(to_jsonb(p) order by document_id),'[]'::jsonb) into result from per_doc p;
 return result;
end $$;
revoke all on function public.get_document_material_cost_coverage(uuid,uuid[],boolean) from public,anon,authenticated;
grant execute on function public.get_document_material_cost_coverage(uuid,uuid[],boolean) to authenticated;
notify pgrst,'reload schema';
commit;
