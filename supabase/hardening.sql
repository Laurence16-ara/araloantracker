-- =====================================================================
-- Ara Loan Tracker — hardening (December 2026 audit)
-- Additive and safe to run more than once. Nothing is dropped and no rows are rewritten,
-- except: loans.client_id changes from ON DELETE CASCADE to ON DELETE RESTRICT.
-- Run AFTER schema.sql and money.sql.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Admin check: the login must belong to a confirmed account whose email is listed in admins.
--    (Before: any login token carrying the email text counted.)
-- ---------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql stable security definer
set search_path = public, auth
as $$
  select exists (
    select 1
    from public.admins a
    join auth.users u on lower(u.email) = lower(a.email)
    where u.id = auth.uid()
      and u.email_confirmed_at is not null
  );
$$;

-- ---------------------------------------------------------------------
-- 2. The public settings no longer include the lender's signature image.
--    It is still shown on signing links (get_sign_request) and signed contracts.
-- ---------------------------------------------------------------------
create or replace function public.public_settings()
returns json
language sql stable security definer
set search_path = public
as $$
  select json_build_object(
    'lender_name', lender_name,
    'lender_address', lender_address,
    'default_rate', default_rate,
    'penalty_rate', penalty_rate,
    'apply_open', apply_open,
    'min_amount', min_amount,
    'max_amount', max_amount,
    'contract_template', contract_template
  ) from public.settings where id = 1;
$$;

-- ---------------------------------------------------------------------
-- 3. Loan status follows its payments, in the database.
--    Paid in full → 'paid' (paid_at = last payment date).
--    A payment removed or lowered so the loan is no longer covered → back to 'active'.
--    Adding a payment never reopens a loan, so "Mark as fully paid" by hand still sticks.
-- ---------------------------------------------------------------------
create or replace function public.sync_loan_status(p_loan_id uuid, p_may_reopen boolean)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  l public.loans;
  v_paid numeric;
  v_last date;
begin
  select * into l from public.loans where id = p_loan_id for update;
  if not found then return; end if;
  select coalesce(sum(amount), 0), max(paid_on) into v_paid, v_last from public.payments where loan_id = p_loan_id;
  if l.status = 'active' and v_paid >= l.principal + l.interest then
    update public.loans set status = 'paid', paid_at = v_last where id = l.id;
  elsif l.status = 'paid' and p_may_reopen and v_paid < l.principal + l.interest then
    update public.loans set status = 'active', paid_at = null where id = l.id;
  elsif l.status = 'paid' and v_paid >= l.principal + l.interest and l.paid_at is distinct from v_last then
    update public.loans set paid_at = v_last where id = l.id;
  end if;
end;
$$;

create or replace function public.payments_sync_status()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform public.sync_loan_status(new.loan_id, false);
  elsif tg_op = 'DELETE' then
    perform public.sync_loan_status(old.loan_id, true);
  else
    perform public.sync_loan_status(new.loan_id, new.amount < old.amount or new.loan_id <> old.loan_id);
    if new.loan_id <> old.loan_id then perform public.sync_loan_status(old.loan_id, true); end if;
  end if;
  return null;
end;
$$;
drop trigger if exists payments_sync_status on public.payments;
create trigger payments_sync_status after insert or update or delete on public.payments
for each row execute function public.payments_sync_status();
revoke all on function public.sync_loan_status(uuid, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 4. A client who has loans can't be deleted (it used to erase their loans and payments too).
--    Merge or move the loans first. Deleting a single loan still removes its own payments.
-- ---------------------------------------------------------------------
do $$
declare c text;
begin
  select conname into c from pg_constraint
   where conrelid = 'public.loans'::regclass and contype = 'f' and confrelid = 'public.clients'::regclass;
  if c is not null and (select confdeltype from pg_constraint where conname = c and conrelid = 'public.loans'::regclass) <> 'r' then
    execute format('alter table public.loans drop constraint %I', c);
    alter table public.loans add constraint loans_client_id_fkey
      foreign key (client_id) references public.clients(id) on delete restrict;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 5. Audit log: who changed what, and when. Admins can read it; nobody can edit it.
--    Signature images and long contract text are left out to keep it small.
-- ---------------------------------------------------------------------
create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor text,
  action text not null,
  table_name text not null,
  row_id text,
  old_data jsonb,
  new_data jsonb
);
create index if not exists audit_log_at_idx on public.audit_log (at desc);
create index if not exists audit_log_row_idx on public.audit_log (table_name, row_id);
alter table public.audit_log enable row level security;
drop policy if exists admin_read on public.audit_log;
create policy admin_read on public.audit_log for select to authenticated using (public.is_admin());
revoke all on public.audit_log from public, anon, authenticated;
grant select on public.audit_log to authenticated;

create or replace function public.audit_row()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  big text[] := array['signature', 'lender_signature', 'lender_signature_snapshot', 'contract_text', 'contract_template'];
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) - big end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) - big end;
begin
  if tg_op = 'UPDATE' and o = n then return null; end if;
  insert into public.audit_log (actor, action, table_name, row_id, old_data, new_data)
  values (coalesce(auth.jwt() ->> 'email', current_user), lower(tg_op), tg_table_name,
          coalesce(n ->> 'id', o ->> 'id'), o, n);
  return null;
end;
$$;
revoke all on function public.audit_row() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['clients', 'loans', 'payments', 'settings', 'admins', 'money_entries', 'money_recurring', 'money_config'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists audit_row on public.%I', t);
      execute format('create trigger audit_row after insert or update or delete on public.%I for each row execute function public.audit_row()', t);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 6. Daily snapshots of all records, kept 14 days, so a wrong delete or edit can be recovered.
--    (Signature images are not included; contracts are.) Admins can download them from Settings.
-- ---------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.snapshots (
  id bigint generated always as identity primary key,
  taken_at timestamptz not null default now(),
  data jsonb not null
);
alter table private.snapshots enable row level security;
revoke all on private.snapshots from public, anon, authenticated;

create or replace function public.take_snapshot()
returns bigint
language plpgsql security definer
set search_path = public, private
as $$
declare
  v_id bigint;
  img text[] := array['signature', 'lender_signature', 'lender_signature_snapshot'];
begin
  if current_user not in ('postgres', 'supabase_admin', 'service_role') and not public.is_admin() then
    raise exception 'Admin access required.';
  end if;
  insert into private.snapshots (data)
  select jsonb_build_object(
    'taken_at', now(),
    'settings', (select coalesce(jsonb_agg(to_jsonb(s) - img), '[]') from public.settings s),
    'clients', (select coalesce(jsonb_agg(to_jsonb(c) - img order by c.created_at), '[]') from public.clients c),
    'loans', (select coalesce(jsonb_agg(to_jsonb(l) - img order by l.loan_no), '[]') from public.loans l),
    'payments', (select coalesce(jsonb_agg(to_jsonb(p) order by p.paid_on), '[]') from public.payments p),
    'money_entries', (select coalesce(jsonb_agg(to_jsonb(m) order by m.entry_date), '[]') from public.money_entries m),
    'money_recurring', (select coalesce(jsonb_agg(to_jsonb(r)), '[]') from public.money_recurring r)
  )
  returning id into v_id;
  delete from private.snapshots where taken_at < now() - interval '14 days';
  return v_id;
end;
$$;

create or replace function public.list_snapshots()
returns table (id bigint, taken_at timestamptz, size_kb int)
language plpgsql stable security definer
set search_path = public, private
as $$
begin
  if not public.is_admin() then raise exception 'Admin access required.'; end if;
  return query select s.id, s.taken_at, (pg_column_size(s.data) / 1024)::int from private.snapshots s order by s.taken_at desc;
end;
$$;

create or replace function public.get_snapshot(p_id bigint)
returns jsonb
language plpgsql stable security definer
set search_path = public, private
as $$
declare d jsonb;
begin
  if not public.is_admin() then raise exception 'Admin access required.'; end if;
  select data into d from private.snapshots where id = p_id;
  return d;
end;
$$;
revoke all on function public.take_snapshot() from public, anon;
revoke all on function public.list_snapshots() from public, anon;
revoke all on function public.get_snapshot(bigint) from public, anon;
grant execute on function public.take_snapshot(), public.list_snapshots(), public.get_snapshot(bigint) to authenticated;

-- Every day at 2:00 AM Manila (18:00 UTC). Needs the pg_cron extension (on by default on Supabase).
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('ara-daily-snapshot', '0 18 * * *', 'select public.take_snapshot()');
exception when others then
  raise notice 'pg_cron not available here; daily snapshots not scheduled (%).', sqlerrm;
end $$;

-- ---------------------------------------------------------------------
-- 7. Privacy consent on the application form (Data Privacy Act).
-- ---------------------------------------------------------------------
alter table public.clients add column if not exists privacy_consent_at timestamptz;

create or replace function public.submit_application(p jsonb)
returns json
language plpgsql security definer
set search_path = public
as $$
declare
  s public.settings;
  v_client uuid;
  v_loan public.loans;
  v_amount numeric;
begin
  select * into s from public.settings where id = 1;
  if not s.apply_open then
    raise exception 'Applications are closed right now.';
  end if;
  if coalesce(p ->> 'privacy_consent', '') <> 'true' then
    raise exception 'Please agree to the privacy notice before submitting.';
  end if;

  v_amount := (p ->> 'principal')::numeric;
  if v_amount is null or v_amount < s.min_amount or v_amount > s.max_amount then
    raise exception 'Amount must be between % and %.', s.min_amount, s.max_amount;
  end if;
  if coalesce(p ->> 'payout_method', '') not in ('gcash','maya','seabank','other') then
    raise exception 'Please choose where to send your loan.';
  end if;
  if coalesce(p ->> 'payout_account', '') !~ '^[0-9]{10,20}$' then
    raise exception 'Please enter a valid account number.';
  end if;
  if coalesce(trim(p ->> 'full_name'), '') = '' or coalesce(trim(p ->> 'phone'), '') = ''
     or coalesce(trim(p ->> 'address'), '') = '' then
    raise exception 'Name, phone and address are required.';
  end if;
  if coalesce(p ->> 'phone', '') !~ '^[0-9+ ()-]{7,20}$' then
    raise exception 'Please enter a valid mobile number.';
  end if;
  if coalesce(p ->> 'id_photo_path', '') not like 'applications/%'
     or coalesce(p ->> 'selfie_path', '') not like 'applications/%' then
    raise exception 'Valid ID and selfie are required.';
  end if;
  if coalesce(p ->> 'signature', '') not like 'data:image/png;base64,%' or length(p ->> 'signature') > 400000 then
    raise exception 'Please sign in the signature box.';
  end if;
  if not public.application_contract_ok(p ->> 'contract_text', s.contract_template, left(trim(p ->> 'full_name'), 120),
       v_amount, round(v_amount * s.default_rate / 100, 2), s.default_rate, s.penalty_rate) then
    raise exception 'The loan agreement changed while you were applying. Please refresh the page and sign again.';
  end if;

  insert into public.clients (full_name, phone, address,
                              id_type, id_photo_path, selfie_path, signature, status, source, privacy_consent_at)
  values (left(trim(p ->> 'full_name'), 120), left(trim(p ->> 'phone'), 20),
          left(trim(p ->> 'address'), 300), left(p ->> 'id_type', 60),
          p ->> 'id_photo_path', p ->> 'selfie_path', p ->> 'signature', 'pending', 'online', now())
  returning id into v_client;

  insert into public.loans (client_id, principal, interest_rate, interest, schedule,
                            status, source,
                            payout_method, payout_other, payout_account,
                            contract_text, signature, signed_name, signed_at, signed_via,
                            lender_name_snapshot, lender_signature_snapshot)
  values (v_client, v_amount, s.default_rate, round(v_amount * s.default_rate / 100, 2),
          'monthly', 'for_release', 'online',
          p ->> 'payout_method', left(trim(p ->> 'payout_other'), 60), p ->> 'payout_account',
          p ->> 'contract_text', p ->> 'signature', left(trim(p ->> 'full_name'), 120), now(), 'application',
          s.lender_name, s.lender_signature)
  returning * into v_loan;

  return json_build_object('loan_no', v_loan.loan_no);
end;
$$;
revoke all on function public.submit_application(jsonb) from public, anon, authenticated;
grant execute on function public.submit_application(jsonb) to service_role;

-- ---------------------------------------------------------------------
-- 8. Indexes for the lists the app filters most.
-- ---------------------------------------------------------------------
create index if not exists payments_paid_on_idx on public.payments (paid_on);
create index if not exists loans_status_idx on public.loans (status);

-- ---------------------------------------------------------------------
-- 9. A client's signature must be a real PNG data address and nothing else. The public forms send it,
--    so without this someone could store page code in its place.
--    NOT VALID: rows already there are not checked when this is added.
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['loans', 'clients'] loop
    if not exists (select 1 from pg_constraint where conname = t || '_signature_png') then
      execute format('alter table public.%I add constraint %I check (signature is null or signature ~ %L) not valid',
        t, t || '_signature_png', '^data:image/png;base64,[A-Za-z0-9+/]+={0,2}$');
    end if;
  end loop;
end $$;
