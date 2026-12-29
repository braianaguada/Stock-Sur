-- Account balances and ledger reads must respect the member + customers.view RLS
-- applied to customer_account_entries. Only authorized transaction entrypoints
-- (document issuance/return, cash and manual collection) may append entries.
begin;
alter view public.customer_account_summary set (security_invoker = true);
alter view public.customer_account_balances set (security_invoker = true);
alter function public.customer_account_summary(uuid, uuid) security invoker;
alter function public.list_customer_account_entries(uuid, uuid, integer) security invoker;
revoke all on function public.customer_account_summary(uuid, uuid) from public, anon;
revoke all on function public.list_customer_account_entries(uuid, uuid, integer) from public, anon;
grant execute on function public.customer_account_summary(uuid, uuid) to authenticated;
grant execute on function public.list_customer_account_entries(uuid, uuid, integer) to authenticated;
revoke all on public.customer_account_summary, public.customer_account_balances from public, anon;
grant select on public.customer_account_summary, public.customer_account_balances to authenticated;
revoke insert, update, delete, truncate on public.customer_account_entries from public, anon, authenticated;
drop policy if exists "customer_account_entries_insert_owner_or_admin" on public.customer_account_entries;
-- Internal helpers have no direct frontend consumers and accept internal origin
-- and amount parameters. They are called by SECURITY DEFINER transaction/trigger
-- entrypoints rather than by the browser.
revoke all on function public.record_customer_account_entry(uuid, uuid, public.customer_account_entry_type, public.customer_account_origin_type, uuid, numeric, text, date, text, jsonb, uuid, uuid) from public, anon, authenticated;
revoke all on function public.register_customer_account_debit_from_document(uuid, uuid, uuid, numeric, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.register_customer_account_debit_from_cash_sale(uuid, uuid, uuid, numeric, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.register_customer_account_credit_from_cash_sale(uuid, uuid, uuid, numeric, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.register_customer_account_credit_from_document(uuid) from public, anon, authenticated;
revoke all on function public.register_customer_account_debit_reversal_from_return_cancel(uuid) from public, anon, authenticated;
commit;
