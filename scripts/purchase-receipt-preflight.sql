-- Read-only staging preflight. No mutation or receipt is performed.
select
  to_regclass('public.supplier_purchase_orders') is not null as orders_present,
  to_regclass('public.supplier_purchase_order_lines') is not null as lines_present,
  to_regclass('public.stock_cost_lots') is not null as fifo_lots_present,
  to_regclass('public.stock_cost_allocations') is not null as fifo_allocations_present,
  to_regprocedure('public.is_company_operable(uuid)') is not null as active_company_guard_present,
  to_regprocedure('public.is_company_member(uuid,uuid)') is not null as membership_guard_present,
  to_regprocedure('public.has_company_permission(uuid,uuid,text)') is not null as permission_guard_present,
  to_regprocedure('public.normalize_sale_unit(text)') is not null as unit_guard_present,
  exists(select 1 from pg_trigger where tgrelid=to_regclass('public.stock_movements')
    and tgname='stock_purchase_lots' and tgenabled in ('O','A')) as fifo_trigger_enabled,
  exists(select 1 from pg_trigger where tgrelid=to_regclass('public.stock_movements')
    and tgname='validate_stock_sale_quantity' and tgenabled in ('O','A')) as stock_quantity_trigger_enabled,
  exists(select 1 from information_schema.columns where table_schema='public' and table_name='stock_movements' and column_name='unit_cost_ars') as frozen_cost_column_present,
  not has_table_privilege('authenticated','public.supplier_purchase_orders','UPDATE') as protected_order_updates,
  not has_table_privilege('authenticated','public.supplier_purchase_order_lines','UPDATE') as protected_line_updates,
  to_regclass('public.purchase_order_receipts') is not null as receipt_migration_already_present;
