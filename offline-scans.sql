begin;
create table if not exists public.offline_scans (
  id bigint generated always as identity primary key,
  employee_id text not null,
  scanned_at timestamptz not null,
  code text,
  received_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  decided_at timestamptz,
  unique (employee_id, scanned_at));
alter table public.offline_scans enable row level security;
drop policy if exists sess_admin_all on public.offline_scans;
create policy sess_admin_all on public.offline_scans for all to anon
  using ((select app_role()) = 'admin') with check ((select app_role()) = 'admin');
drop policy if exists sess_emp_insert on public.offline_scans;
create policy sess_emp_insert on public.offline_scans for insert to anon
  with check ((select app_role()) = 'employee' and employee_id = (select app_emp_id()) and status = 'pending'
              and received_at > now() - interval '1 minute' and scanned_at < now() + interval '10 minutes'
              and scanned_at > now() - interval '7 days');
commit;
