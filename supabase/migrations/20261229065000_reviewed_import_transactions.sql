begin;
-- Import receipts are private to checked RPCs; only completed transactions
-- produce receipts. No draft/version is visible after a rolled-back request.
create table public.reviewed_import_receipts (
  company_id uuid not null references public.companies(id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade,
  operation_id uuid not null,
  kind text not null check(kind in ('PRICE_ARCHIVE','LEGACY_CATALOG','SUPPLIER_ARCHIVE','APPLY_COSTS')),
  fingerprint text not null,
  request jsonb not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key(company_id,actor_id,kind,operation_id)
);
create index reviewed_import_receipts_fingerprint_idx on public.reviewed_import_receipts(company_id,kind,fingerprint);
alter table public.reviewed_import_receipts enable row level security;
revoke all on public.reviewed_import_receipts from public,anon,authenticated;

alter table public.price_list_versions
  add column if not exists import_file_name text,
  add column if not exists import_sheet text,
  add column if not exists import_semantics text check(import_semantics in ('ARCHIVE','ARCHIVE_NET','ARCHIVE_GROSS','NET_COST_PER_STOCK_UNIT')),
  add column if not exists import_currency text check(import_currency in ('ARS','USD')),
  add column if not exists import_row_count integer,
  add column if not exists import_rejected_count integer,
  add column if not exists import_actor_id uuid references auth.users(id);
alter table public.price_list_lines add column if not exists import_row_index integer;
-- Existing deployments did not persist reasons. Keep historical rows NULL.
alter table public.price_list_lines add column if not exists match_reason text
  check (match_reason is null or match_reason in ('SUPPLIER_CODE','ALIAS_TOKEN','ALIAS_CONTAINS','NONE'));
create index if not exists price_import_versions_comparison_idx on public.price_list_versions(company_id,price_list_id,created_at desc,id);

create function public.require_reviewed_import_permission(p_company uuid,p_permission text)
returns uuid language plpgsql stable security definer set search_path=public,pg_temp as $$
declare a uuid:=auth.uid();
begin
 if a is null or not coalesce(public.is_company_member(a,p_company),false)
   or not coalesce(public.has_company_permission(a,p_company,p_permission),false)
   or not exists(select 1 from public.companies where id=p_company and status='ACTIVE')
 then raise exception 'No tenés permiso para esta operación en la empresa' using errcode='42501'; end if;
 return a;
end $$;

create function public.reviewed_import_fingerprint(p_request jsonb)
returns text language sql immutable set search_path=public,pg_temp as $$
 select encode(sha256(convert_to(p_request::text,'UTF8')),'hex')
$$;
create function public.reviewed_import_normalize(p_value text)
returns text language sql immutable set search_path=public,pg_temp as $$
 select lower(regexp_replace(btrim(coalesce(p_value,'')),'[[:space:]]+',' ','g'))
$$;
-- Serialize same company/kind so concurrent imports can't claim the same
-- fingerprint or create duplicate legacy codes in parallel.
create function public.find_reviewed_import_receipt(p_company uuid,p_actor uuid,p_kind text,p_id uuid,p_request jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.reviewed_import_receipts%rowtype; f text:=public.reviewed_import_fingerprint(p_request);
begin
 if p_id is null then raise exception 'Falta identificador de intento' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_company::text||':'||p_kind,0));
 select * into r from public.reviewed_import_receipts where company_id=p_company and actor_id=p_actor and kind=p_kind and operation_id=p_id;
 if found then
   if r.request is distinct from p_request then raise exception 'El intento contiene otros datos; verificá antes de continuar' using errcode='22023'; end if;
   return r.result;
 end if;
 select * into r from public.reviewed_import_receipts where company_id=p_company and kind=p_kind and fingerprint=f order by created_at,operation_id limit 1;
 if found then
   if r.request is distinct from p_request then raise exception 'Conflicto de huella de importación' using errcode='22023'; end if;
   r.result:=r.result||jsonb_build_object('operation_id',p_id);
   insert into public.reviewed_import_receipts values(p_company,p_actor,p_id,p_kind,f,p_request,r.result,now());
   return r.result;
 end if;
 return null;
end $$;
create function public.get_reviewed_import_receipt(p_company_id uuid,p_kind text,p_operation_id uuid)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare a uuid; result jsonb;
begin
 a:=public.require_reviewed_import_permission(p_company_id,case p_kind when 'PRICE_ARCHIVE' then 'imports.create' when 'LEGACY_CATALOG' then 'stock.edit' when 'SUPPLIER_ARCHIVE' then 'suppliers.edit' when 'APPLY_COSTS' then 'price_lists.edit' else 'invalid' end);
 select r.result into result from public.reviewed_import_receipts r where r.company_id=p_company_id and r.actor_id=a and r.kind=p_kind and r.operation_id=p_operation_id;
 return result;
end $$;

-- All matching is exact and company-scoped. A vendor code is automatically
-- matched only to that vendor's aliases, never another supplier's aliases.
-- Global SKU/legacy codes are considered on supplier-less price lists.
create function public.review_price_list_import(p_company_id uuid,p_list_id uuid,p_semantics text,p_currency text,p_rows jsonb)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare a uuid; v_supplier uuid; previous_version uuid; reviewed jsonb; token text;
begin
 a:=public.require_reviewed_import_permission(p_company_id,'imports.create');
 if p_semantics is null or p_currency is null or p_semantics not in ('ARCHIVE','ARCHIVE_NET','ARCHIVE_GROSS','NET_COST_PER_STOCK_UNIT') or p_currency not in ('ARS','USD')
   or (p_semantics='NET_COST_PER_STOCK_UNIT' and p_currency<>'ARS')
   or jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)>50000
 then raise exception 'Formato, moneda o cantidad de filas inválidos' using errcode='22023'; end if;
 select pl.supplier_id into v_supplier from public.price_lists pl where pl.company_id=p_company_id and pl.id=p_list_id;
 if not found then raise exception 'Lista no disponible' using errcode='42501'; end if;
 if exists(select 1 from jsonb_to_recordset(p_rows) x(row_index integer,raw_description text,price numeric)
    where row_index is null or row_index<1 or nullif(btrim(raw_description),'') is null or price is null or price<0 or price>='Infinity'::numeric)
   or exists(select 1 from jsonb_to_recordset(p_rows) x(row_index integer) group by row_index having count(*)>1)
 then raise exception 'Filas inválidas o coordenadas repetidas' using errcode='22023'; end if;
 -- Old, untyped versions are never assumed comparable.
 select pv.id into previous_version from public.price_list_versions pv
 where pv.company_id=p_company_id and pv.price_list_id=p_list_id and pv.import_semantics=p_semantics and pv.import_currency=p_currency
   and pv.import_row_count is not null and p_semantics<>'ARCHIVE'
 order by pv.created_at desc,pv.id desc limit 1;
 with source as (
   select x.*, case when public.reviewed_import_normalize(x.supplier_code)<>'' then 'C:'||public.reviewed_import_normalize(x.supplier_code)
         else 'D:'||public.reviewed_import_normalize(x.raw_description) end ident
   from jsonb_to_recordset(p_rows) x(row_index integer,supplier_code text,raw_description text,price numeric)
 ), duplicates as (
   select ident,count(*) n from source group by ident
 ), prev as (
   select case when public.reviewed_import_normalize(l.supplier_code)<>'' then 'C:'||public.reviewed_import_normalize(l.supplier_code)
      else 'D:'||public.reviewed_import_normalize(l.raw_description) end ident,
      count(*) n,min(l.price) price
   from public.price_list_lines l where l.company_id=p_company_id and l.version_id=previous_version group by 1
 ), candidates as (
   select s.row_index, i.id, i.name,true is_code
   from source s join public.items i on i.company_id=p_company_id and i.is_active
   where v_supplier is null and public.reviewed_import_normalize(s.supplier_code)<>'' and public.reviewed_import_normalize(i.sku)=public.reviewed_import_normalize(s.supplier_code)
   union
   select s.row_index,i.id,i.name,al.is_supplier_code is_code
   from source s join public.item_aliases al on al.company_id=p_company_id
   join public.items i on i.company_id=p_company_id and i.id=al.item_id and i.is_active
   where (al.is_supplier_code and al.supplier_id is not distinct from v_supplier
     and public.reviewed_import_normalize(s.supplier_code)<>'' and public.reviewed_import_normalize(al.alias)=public.reviewed_import_normalize(s.supplier_code))
      or (not al.is_supplier_code and al.supplier_id is null and public.reviewed_import_normalize(al.alias)=public.reviewed_import_normalize(s.raw_description))
 ), unique_candidates as (
   select row_index,id,name,bool_or(is_code) is_code from candidates group by row_index,id,name
 ), matched as (
   select row_index,count(*) n,(array_agg(id order by id))[1] item_id,(array_agg(name order by id))[1] item_name,bool_or(is_code) is_code from unique_candidates group by row_index
 )
 select coalesce(jsonb_agg(jsonb_build_object('row_index',s.row_index,'supplier_code',s.supplier_code,'raw_description',s.raw_description,'price',s.price,
   'previous_price',case when p.n=1 then p.price else null end,
   'change',case when d.n>1 then 'DUPLICATE' when p.n>1 then 'CONFLICT' when p.n=1 and p.price=s.price then 'UNCHANGED'
   when p.n=1 then 'UPDATED' when previous_version is null then 'NO_HISTORY' else 'NEW' end,
   'match',case when coalesce(m.n,0)>1 then 'CONFLICT' when m.n=1 then 'MATCHED' else 'PENDING' end,
   'item_id',case when m.n=1 and d.n=1 then m.item_id else null end,
   'match_reason',case when m.n=1 and d.n=1 and m.is_code then 'SUPPLIER_CODE' when m.n=1 and d.n=1 then 'ALIAS_TOKEN' else 'NONE' end,
   'item_name',case when m.n=1 and d.n=1 then m.item_name else null end) order by s.row_index),'[]'::jsonb)
 into reviewed from source s join duplicates d on d.ident=s.ident left join prev p on p.ident=s.ident left join matched m on m.row_index=s.row_index;
 token:=public.reviewed_import_fingerprint(jsonb_build_object('previous_version',previous_version,'rows',reviewed));
 return jsonb_build_object('previous_version_id',previous_version,'rows',reviewed,'token',token);
end $$;

create function public.archive_price_list_import(p_company_id uuid,p_operation_id uuid,p_list_id uuid,p_semantics text,p_currency text,p_file_name text,p_sheet text,p_notes text,p_rows jsonb,p_rejected_count integer,p_review_token text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare a uuid; req jsonb; old_result jsonb; review jsonb; version uuid; n integer; matched integer; result jsonb;
begin
 a:=public.require_reviewed_import_permission(p_company_id,'imports.create');
 if nullif(btrim(p_file_name),'') is null or p_rejected_count is null or p_rejected_count<0 then raise exception 'Datos de origen inválidos' using errcode='22023'; end if;
 req:=jsonb_build_object('list',p_list_id,'semantics',p_semantics,'currency',p_currency,'file',p_file_name,'sheet',p_sheet,'notes',p_notes,'rows',p_rows,'rejected',p_rejected_count);
 old_result:=public.find_reviewed_import_receipt(p_company_id,a,'PRICE_ARCHIVE',p_operation_id,req);
 if old_result is not null then return old_result; end if;
 perform 1 from public.price_lists where company_id=p_company_id and id=p_list_id for update;
 if not found then raise exception 'Lista no disponible' using errcode='42501'; end if;
 review:=public.review_price_list_import(p_company_id,p_list_id,p_semantics,p_currency,p_rows);
 if review->>'token' is distinct from p_review_token then
   raise exception 'La comparación o los vínculos cambiaron; volvé a revisar antes de guardar' using errcode='40001'; end if;
 select count(*),count(*) filter(where x.item_id is not null) into n,matched
 from jsonb_to_recordset(review->'rows') x(change text,match text,item_id uuid) where x.change not in ('DUPLICATE','CONFLICT') and x.match<>'CONFLICT';
 if n=0 then raise exception 'No hay filas válidas para archivar'; end if;
 insert into public.price_list_versions(company_id,price_list_id,notes,import_file_name,import_sheet,import_semantics,import_currency,import_row_count,import_rejected_count,import_actor_id)
 values(p_company_id,p_list_id,nullif(btrim(p_notes),''),p_file_name,p_sheet,p_semantics,p_currency,n,p_rejected_count+jsonb_array_length(p_rows)-n,a)
 returning id into version;
 insert into public.price_list_lines(company_id,version_id,supplier_code,raw_description,price,currency,item_id,match_status,match_reason,import_row_index)
 select p_company_id,version,nullif(btrim(x.supplier_code),''),btrim(x.raw_description),x.price,p_currency,x.item_id,
  case when x.item_id is not null then 'MATCHED'::public.match_status else 'PENDING'::public.match_status end,
  x.match_reason,x.row_index
 from jsonb_to_recordset(review->'rows') x(row_index integer,supplier_code text,raw_description text,price numeric,item_id uuid,match text,change text,match_reason text)
 where x.change not in ('DUPLICATE','CONFLICT') and x.match<>'CONFLICT';
 result:=jsonb_build_object('version_id',version,'total',n,'matched',matched,'rejected',p_rejected_count+jsonb_array_length(p_rows)-n,'semantics',p_semantics,'currency',p_currency,'operation_id',p_operation_id);
 insert into public.reviewed_import_receipts values(p_company_id,a,p_operation_id,'PRICE_ARCHIVE',public.reviewed_import_fingerprint(req),req,result,now());
 return result;
end $$;

create function public.review_legacy_catalog_import(p_company_id uuid,p_rows jsonb)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare a uuid; reviewed jsonb;
begin
 a:=public.require_reviewed_import_permission(p_company_id,'stock.edit');
 if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)>50000 then raise exception 'Filas de catálogo inválidas'; end if;
 with source as (
   select x.*,public.reviewed_import_normalize(x.code) ident from jsonb_to_recordset(p_rows) x(row_index integer,code text,name text,unit text,category text,brand text)
 ), duplicates as(select ident,count(*) n from source group by ident)
 select coalesce(jsonb_agg(jsonb_build_object('row_index',s.row_index,'state',case
   when s.row_index is null or s.row_index<1 or s.ident='' or nullif(btrim(s.name),'') is null or s.unit not in ('un','kg','g','lt','ml','m','cm') or s.unit is null then 'INVALID'
   when d.n>1 then 'DUPLICATE'
   when exists(select 1 from public.item_aliases al where al.company_id=p_company_id and public.reviewed_import_normalize(al.alias)=s.ident)
     or exists(select 1 from public.items i where i.company_id=p_company_id and public.reviewed_import_normalize(i.sku)=s.ident) then 'EXISTING'
   else 'NEW' end) order by s.row_index),'[]'::jsonb) into reviewed
 from source s join duplicates d on d.ident=s.ident;
 return reviewed;
end $$;
create function public.create_legacy_catalog_import(p_company_id uuid,p_operation_id uuid,p_rows jsonb,p_expected_review jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare a uuid; req jsonb; old_result jsonb; review jsonb; row_record record; item_id uuid; n integer:=0; result jsonb;
begin
 a:=public.require_reviewed_import_permission(p_company_id,'stock.edit');
 perform public.require_reviewed_import_permission(p_company_id,'stock.view');
 req:=jsonb_build_object('rows',p_rows);
 old_result:=public.find_reviewed_import_receipt(p_company_id,a,'LEGACY_CATALOG',p_operation_id,req);
 if old_result is not null then return old_result; end if;
 review:=public.review_legacy_catalog_import(p_company_id,p_rows);
 if review is distinct from p_expected_review then raise exception 'El catálogo cambió; revisá altas y duplicados nuevamente' using errcode='40001'; end if;
 if exists(select 1 from jsonb_to_recordset(p_rows) x(row_index integer) group by row_index having count(*)>1) then raise exception 'Coordenadas repetidas'; end if;
 for row_record in select x.* from jsonb_to_recordset(p_rows) x(row_index integer,code text,name text,unit text,category text,brand text)
 join jsonb_to_recordset(review) r(row_index integer,state text) using(row_index) where r.state='NEW' order by x.row_index
 loop
   insert into public.items(company_id,created_by,name,unit,category,brand,is_active,sku)
   values(p_company_id,a,btrim(row_record.name),row_record.unit,nullif(btrim(row_record.category),''),nullif(btrim(row_record.brand),''),true,'') returning id into item_id;
   insert into public.item_aliases(company_id,item_id,alias,is_supplier_code,created_by)
   values(p_company_id,item_id,btrim(row_record.code),true,a);
   n:=n+1;
 end loop;
 result:=jsonb_build_object('selected',jsonb_array_length(p_rows),'created',n,'skipped',jsonb_array_length(p_rows)-n,'operation_id',p_operation_id);
 insert into public.reviewed_import_receipts values(p_company_id,a,p_operation_id,'LEGACY_CATALOG',public.reviewed_import_fingerprint(req),req,result,now());
 return result;
end $$;

-- Cost application is intentionally separate. Only a declared NET ARS price
-- per stock unit may be applied, from a saved version and unique item line.
create function public.review_import_costs(p_company_id uuid,p_version_id uuid)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare a uuid; rows jsonb;
begin
 a:=public.require_reviewed_import_permission(p_company_id,'price_lists.edit');
 if not exists(select 1 from public.price_list_versions where company_id=p_company_id and id=p_version_id and import_semantics='NET_COST_PER_STOCK_UNIT' and import_currency='ARS') then
 raise exception 'La versión no fue declarada como costo neto ARS por unidad de stock' using errcode='22023'; end if;
 with uniq as (select item_id from public.price_list_lines where company_id=p_company_id and version_id=p_version_id and item_id is not null group by item_id having count(*)=1)
 select coalesce(jsonb_agg(jsonb_build_object('line_id',l.id,'item_id',i.id,'name',i.name,'unit',i.unit,
 'current_cost',b.base_cost,'updated_at',b.updated_at,'new_cost',l.price,
 'protected_prices',(select count(*) from public.price_list_items p where p.company_id=p_company_id and p.item_id=i.id and p.manual_price_enabled and p.is_active),
 'affected_lists',(select count(*) from public.price_list_items p where p.company_id=p_company_id and p.item_id=i.id and p.is_active),
 'prices',(select coalesce(jsonb_agg(jsonb_build_object('list_id',pl.id,'list_name',pl.name,'freight',pl.flete_pct,'margin',pl.utilidad_pct,'tax',pl.impuesto_pct,
 'manual',p.manual_price_enabled,'override',p.final_price_override,'current',case when p.manual_price_enabled and p.final_price_override is not null then p.final_price_override else p.calculated_price end,
 'projected',case when p.manual_price_enabled and p.final_price_override is not null then p.final_price_override else public.compute_price_list_value(l.price,pl.flete_pct,pl.utilidad_pct,pl.impuesto_pct) end) order by pl.id),'[]'::jsonb)
 from public.price_list_items p join public.price_lists pl on pl.company_id=p.company_id and pl.id=p.price_list_id where p.company_id=p_company_id and p.item_id=i.id and p.is_active))
 order by i.name,i.id),'[]'::jsonb) into rows
 from public.price_list_lines l join uniq u on u.item_id=l.item_id join public.items i on i.company_id=p_company_id and i.id=l.item_id and i.is_active
 join public.item_pricing_base b on b.company_id=p_company_id and b.item_id=i.id
 where l.company_id=p_company_id and l.version_id=p_version_id and l.currency='ARS' and l.price>0 and l.price<'Infinity'::numeric;
 return rows;
end $$;
create function public.apply_reviewed_import_costs(p_company_id uuid,p_operation_id uuid,p_version_id uuid,p_selection jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare a uuid; req jsonb; old_result jsonb; row_record record; expected_count integer; n integer:=0; result jsonb; actual jsonb;
begin
 a:=public.require_reviewed_import_permission(p_company_id,'price_lists.edit');
 if jsonb_typeof(p_selection) is distinct from 'array' or jsonb_array_length(p_selection)=0 then raise exception 'Elegí costos a aplicar'; end if;
 req:=jsonb_build_object('version',p_version_id,'selection',p_selection);
 old_result:=public.find_reviewed_import_receipt(p_company_id,a,'APPLY_COSTS',p_operation_id,req);
 if old_result is not null then return old_result; end if;
 if exists(select 1 from jsonb_to_recordset(p_selection) x(line_id uuid) group by line_id having count(*)>1) then raise exception 'Selección duplicada'; end if;
 expected_count:=jsonb_array_length(p_selection);
 -- Lock in stable order and compare the actual version of each cost BEFORE writing.
 perform 1 from public.item_pricing_base b join public.price_list_lines l on l.company_id=b.company_id and l.item_id=b.item_id
 join jsonb_to_recordset(p_selection) x(line_id uuid) on x.line_id=l.id
 where b.company_id=p_company_id and l.version_id=p_version_id order by b.item_id for update of b;
 perform 1 from public.price_list_lines l join jsonb_to_recordset(p_selection) x(line_id uuid) on x.line_id=l.id
 where l.company_id=p_company_id and l.version_id=p_version_id order by l.id for update of l;
 perform 1 from public.price_list_items p where p.company_id=p_company_id and p.item_id in(
 select l.item_id from public.price_list_lines l join jsonb_to_recordset(p_selection) x(line_id uuid) on x.line_id=l.id where l.company_id=p_company_id and l.version_id=p_version_id)
 order by p.item_id,p.price_list_id for update;
 perform 1 from public.price_lists pl where pl.company_id=p_company_id and exists(select 1 from public.price_list_items p where p.company_id=p_company_id and p.price_list_id=pl.id and p.item_id in(
 select l.item_id from public.price_list_lines l join jsonb_to_recordset(p_selection) x(line_id uuid) on x.line_id=l.id where l.company_id=p_company_id and l.version_id=p_version_id))
 order by pl.id for update;
 actual:=public.review_import_costs(p_company_id,p_version_id);
 for row_record in select r.* from jsonb_to_recordset(actual) r(line_id uuid,item_id uuid,current_cost numeric,updated_at timestamptz,new_cost numeric,protected_prices integer,affected_lists integer,prices jsonb)
 join jsonb_to_recordset(p_selection) x(line_id uuid,expected_cost numeric,expected_updated_at timestamptz,expected_new_cost numeric,protected_prices integer,affected_lists integer,prices jsonb) on x.line_id=r.line_id
 where r.current_cost is not distinct from x.expected_cost and r.updated_at is not distinct from x.expected_updated_at
 and r.new_cost is not distinct from x.expected_new_cost and r.protected_prices=x.protected_prices and r.affected_lists=x.affected_lists and r.prices=x.prices order by r.item_id
 loop
   perform public.update_item_base_cost(p_company_id,row_record.item_id,row_record.new_cost);
   n:=n+1;
 end loop;
 if n<>expected_count then raise exception 'Un costo, vínculo o precio particular cambió; revisá la selección nuevamente' using errcode='40001'; end if;
 result:=jsonb_build_object('applied',n,'version_id',p_version_id,'operation_id',p_operation_id);
 insert into public.reviewed_import_receipts values(p_company_id,a,p_operation_id,'APPLY_COSTS',public.reviewed_import_fingerprint(req),req,result,now());
 return result;
end $$;

-- Wrap the existing atomic supplier import; the existing entry point remains
-- available for older clients, but the reviewed client never falls back to it.
create function public.archive_reviewed_supplier_import(p_company_id uuid,p_operation_id uuid,p_request jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare a uuid; old_result jsonb; result jsonb; supplier uuid; rejected integer;
begin
 a:=public.require_reviewed_import_permission(p_company_id,'suppliers.edit');
 supplier:=(p_request->>'p_supplier_id')::uuid; rejected:=coalesce((p_request->>'rejected_count')::integer,0);
 if rejected<0 or not exists(select 1 from public.suppliers where company_id=p_company_id and id=supplier and is_active) then raise exception 'Proveedor o conteo inválido'; end if;
 old_result:=public.find_reviewed_import_receipt(p_company_id,a,'SUPPLIER_ARCHIVE',p_operation_id,p_request);
 if old_result is not null then return old_result; end if;
 -- This is an archive of offers, never an operational item linkage or cost write.
 if jsonb_typeof(p_request->'p_lines') is distinct from 'array' or jsonb_array_length(p_request->'p_lines')>50000 then raise exception 'Cantidad de ofertas inválida'; end if;
 if exists(select 1 from jsonb_to_recordset(p_request->'p_lines') x(supplier_code text,raw_description text,product_name text,presentation_raw text,package_quantity numeric,content_value numeric,content_unit text)
 group by coalesce(nullif(public.reviewed_import_normalize(x.supplier_code),''),public.reviewed_import_normalize(coalesce(x.product_name,x.raw_description))),public.reviewed_import_normalize(x.presentation_raw),x.package_quantity,x.content_value,x.content_unit having count(*)>1)
 then raise exception 'Hay ofertas duplicadas; verificá las presentaciones'; end if;
 if exists(select 1 from jsonb_array_elements(p_request->'p_lines') l where nullif(l->>'matched_item_id','') is not null or coalesce(l->>'match_status','PENDING')<>'PENDING') then raise exception 'No vincules ítems automáticamente al archivar ofertas'; end if;
 result:=public.create_supplier_catalog_import_atomic(supplier,p_request->>'p_document_title',p_request->>'p_file_name',p_request->>'p_file_type',p_request->>'p_document_notes',
 nullif(p_request->>'p_catalog_id','')::uuid,p_request->>'p_catalog_title',p_request->>'p_catalog_notes',p_request->>'p_version_title',p_request->'p_lines');
 update public.supplier_catalog_versions set rejected_row_count=rejected where company_id=p_company_id and id=(result->>'version_id')::uuid;
 result:=result||jsonb_build_object('rejected_count',rejected,'operation_id',p_operation_id);
 insert into public.reviewed_import_receipts values(p_company_id,a,p_operation_id,'SUPPLIER_ARCHIVE',public.reviewed_import_fingerprint(p_request),p_request,result,now());
 return result;
end $$;

revoke all on function public.require_reviewed_import_permission(uuid,text),public.reviewed_import_fingerprint(jsonb),public.reviewed_import_normalize(text),public.find_reviewed_import_receipt(uuid,uuid,text,uuid,jsonb) from public,anon,authenticated;
revoke all on function public.get_reviewed_import_receipt(uuid,text,uuid),public.review_price_list_import(uuid,uuid,text,text,jsonb),public.archive_price_list_import(uuid,uuid,uuid,text,text,text,text,text,jsonb,integer,text),public.review_legacy_catalog_import(uuid,jsonb),public.create_legacy_catalog_import(uuid,uuid,jsonb,jsonb),public.review_import_costs(uuid,uuid),public.apply_reviewed_import_costs(uuid,uuid,uuid,jsonb),public.archive_reviewed_supplier_import(uuid,uuid,jsonb) from public,anon;
grant execute on function public.get_reviewed_import_receipt(uuid,text,uuid),public.review_price_list_import(uuid,uuid,text,text,jsonb),public.archive_price_list_import(uuid,uuid,uuid,text,text,text,text,text,jsonb,integer,text),public.review_legacy_catalog_import(uuid,jsonb),public.create_legacy_catalog_import(uuid,uuid,jsonb,jsonb),public.review_import_costs(uuid,uuid),public.apply_reviewed_import_costs(uuid,uuid,uuid,jsonb),public.archive_reviewed_supplier_import(uuid,uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
