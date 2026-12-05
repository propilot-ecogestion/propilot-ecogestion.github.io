-- Draft migration: validate in test environment before applying in production.
-- Restricts new administrative data to the existing approved-teacher class roles.
begin;
create table public.pp_pfmp_search_interviews (
id uuid primary key default gen_random_uuid(),
class_id uuid not null references public.pp_classes(id) on delete cascade,
student_id uuid not null references public.pp_students(id) on delete cascade,
pfmp_period_id uuid not null references public.pp_pfmp_periods(id) on delete restrict,
created_by uuid not null default auth.uid(),
created_at timestamptz not null default now(),
interview_date date not null default current_date, started boolean not null default false, status text not null check(status in ('none','search','waiting','found','signing','signed')), methods text[] not null default '{}', companies_count integer not null default 0 check(companies_count >= 0), results text not null default '', difficulties text not null default '', actions text not null default '', objectives text not null default '', next_date date, notes text not null default ''
);
create index pp_pfmp_search_interviews_class_period_idx on public.pp_pfmp_search_interviews(class_id,pfmp_period_id,student_id);
alter table public.pp_pfmp_search_interviews enable row level security;
revoke all on public.pp_pfmp_search_interviews from public, anon, authenticated;
grant select,insert,update on public.pp_pfmp_search_interviews to authenticated;
create policy pp_pfmp_search_interviews_view on public.pp_pfmp_search_interviews for select to authenticated using (private.pp_class_can_view(class_id) and exists(select 1 from public.pp_students s where s.id=pp_pfmp_search_interviews.student_id and s.class_id=pp_pfmp_search_interviews.class_id) and exists(select 1 from public.pp_pfmp_periods p where p.id=pp_pfmp_search_interviews.pfmp_period_id and p.class_id=pp_pfmp_search_interviews.class_id));
create policy pp_pfmp_search_interviews_insert on public.pp_pfmp_search_interviews for insert to authenticated with check (private.pp_class_can_edit(class_id) and created_by=(select auth.uid()) and exists(select 1 from public.pp_students s where s.id=pp_pfmp_search_interviews.student_id and s.class_id=pp_pfmp_search_interviews.class_id) and exists(select 1 from public.pp_pfmp_periods p where p.id=pp_pfmp_search_interviews.pfmp_period_id and p.class_id=pp_pfmp_search_interviews.class_id));
create table public.pp_pfmp_admin (
id uuid primary key default gen_random_uuid(),
class_id uuid not null references public.pp_classes(id) on delete cascade,
student_id uuid not null references public.pp_students(id) on delete cascade,
pfmp_period_id uuid not null references public.pp_pfmp_periods(id) on delete restrict,
created_by uuid not null default auth.uid(),
created_at timestamptz not null default now(),
company text not null default '', tutor_name text not null default '', situation text not null default 'pending' check(situation in ('pending','complete','partial','company','student','other','none')), interruption_date date, reason text not null default '', planned_days numeric(7,3) check(planned_days >= 0), worked_days numeric(7,3) check(worked_days >= 0), required_recovery_days numeric(7,3) check(required_recovery_days >= 0), waived_days numeric(7,3) not null default 0 check(waived_days >= 0), waiver_reference text not null default '', late_count integer not null default 0 check(late_count >= 0), documents jsonb not null default '{}' check(jsonb_typeof(documents)='object'), notes text not null default '', closed boolean not null default false, unique(student_id,pfmp_period_id), check(worked_days <= planned_days), check(waived_days=0 or length(trim(waiver_reference))>0), check(required_recovery_days is null or required_recovery_days <= greatest(0,planned_days-worked_days-waived_days))
);
create index pp_pfmp_admin_class_period_idx on public.pp_pfmp_admin(class_id,pfmp_period_id,student_id);
alter table public.pp_pfmp_admin enable row level security;
revoke all on public.pp_pfmp_admin from public, anon, authenticated;
grant select,insert,update on public.pp_pfmp_admin to authenticated;
create policy pp_pfmp_admin_view on public.pp_pfmp_admin for select to authenticated using (private.pp_class_can_view(class_id) and exists(select 1 from public.pp_students s where s.id=pp_pfmp_admin.student_id and s.class_id=pp_pfmp_admin.class_id) and exists(select 1 from public.pp_pfmp_periods p where p.id=pp_pfmp_admin.pfmp_period_id and p.class_id=pp_pfmp_admin.class_id));
create policy pp_pfmp_admin_insert on public.pp_pfmp_admin for insert to authenticated with check (private.pp_class_can_edit(class_id) and created_by=(select auth.uid()) and exists(select 1 from public.pp_students s where s.id=pp_pfmp_admin.student_id and s.class_id=pp_pfmp_admin.class_id) and exists(select 1 from public.pp_pfmp_periods p where p.id=pp_pfmp_admin.pfmp_period_id and p.class_id=pp_pfmp_admin.class_id));
create policy pp_pfmp_admin_update on public.pp_pfmp_admin for update to authenticated using (private.pp_class_can_edit(class_id) and exists(select 1 from public.pp_students s where s.id=pp_pfmp_admin.student_id and s.class_id=pp_pfmp_admin.class_id) and exists(select 1 from public.pp_pfmp_periods p where p.id=pp_pfmp_admin.pfmp_period_id and p.class_id=pp_pfmp_admin.class_id)) with check (private.pp_class_can_edit(class_id) and exists(select 1 from public.pp_students s where s.id=pp_pfmp_admin.student_id and s.class_id=pp_pfmp_admin.class_id) and exists(select 1 from public.pp_pfmp_periods p where p.id=pp_pfmp_admin.pfmp_period_id and p.class_id=pp_pfmp_admin.class_id));
create table public.pp_pfmp_absences (
id uuid primary key default gen_random_uuid(),
class_id uuid not null references public.pp_classes(id) on delete cascade,
student_id uuid not null references public.pp_students(id) on delete cascade,
pfmp_period_id uuid not null references public.pp_pfmp_periods(id) on delete restrict,
created_by uuid not null default auth.uid(),
created_at timestamptz not null default now(),
absence_date date not null, duration_unit text not null check(duration_unit in ('day','half','hour')), duration numeric(7,3) not null check(duration>0), equivalent_days numeric(7,3) not null check(equivalent_days>0 and equivalent_days<=1), status text not null check(status in ('justified','unjustified','waiting')), proof text not null default 'none' check(proof in ('none','medical','other')), proof_received boolean not null default false, notes text not null default '', check(not proof_received or proof <> 'none')
);
create index pp_pfmp_absences_class_period_idx on public.pp_pfmp_absences(class_id,pfmp_period_id,student_id);
alter table public.pp_pfmp_absences enable row level security;
revoke all on public.pp_pfmp_absences from public, anon, authenticated;
grant select,insert,update on public.pp_pfmp_absences to authenticated;
create policy pp_pfmp_absences_view on public.pp_pfmp_absences for select to authenticated using (private.pp_class_can_view(class_id) and exists(select 1 from public.pp_students s where s.id=pp_pfmp_absences.student_id and s.class_id=pp_pfmp_absences.class_id) and exists(select 1 from public.pp_pfmp_periods p where p.id=pp_pfmp_absences.pfmp_period_id and p.class_id=pp_pfmp_absences.class_id));
create policy pp_pfmp_absences_insert on public.pp_pfmp_absences for insert to authenticated with check (private.pp_class_can_edit(class_id) and created_by=(select auth.uid()) and exists(select 1 from public.pp_students s where s.id=pp_pfmp_absences.student_id and s.class_id=pp_pfmp_absences.class_id) and exists(select 1 from public.pp_pfmp_periods p where p.id=pp_pfmp_absences.pfmp_period_id and p.class_id=pp_pfmp_absences.class_id));
create policy pp_pfmp_absences_update on public.pp_pfmp_absences for update to authenticated using (private.pp_class_can_edit(class_id) and exists(select 1 from public.pp_students s where s.id=pp_pfmp_absences.student_id and s.class_id=pp_pfmp_absences.class_id) and exists(select 1 from public.pp_pfmp_periods p where p.id=pp_pfmp_absences.pfmp_period_id and p.class_id=pp_pfmp_absences.class_id)) with check (private.pp_class_can_edit(class_id) and exists(select 1 from public.pp_students s where s.id=pp_pfmp_absences.student_id and s.class_id=pp_pfmp_absences.class_id) and exists(select 1 from public.pp_pfmp_periods p where p.id=pp_pfmp_absences.pfmp_period_id and p.class_id=pp_pfmp_absences.class_id));
create table public.pp_pfmp_recoveries (
id uuid primary key default gen_random_uuid(),
class_id uuid not null references public.pp_classes(id) on delete cascade,
student_id uuid not null references public.pp_students(id) on delete cascade,
pfmp_period_id uuid not null references public.pp_pfmp_periods(id) on delete restrict,
created_by uuid not null default auth.uid(),
created_at timestamptz not null default now(),
start_date date, end_date date, company text not null default '', planned_days numeric(7,3) not null default 0 check(planned_days>=0), completed_days numeric(7,3) not null default 0 check(completed_days>=0 and completed_days<=planned_days), status text not null default 'draft' check(status in ('draft','proposed','validated','partial','done','refused','cancelled')), notes text not null default '', check(start_date is null or end_date is null or start_date<=end_date), check(status not in ('proposed','validated','partial','done') or (start_date is not null and end_date is not null and planned_days>0)), check(status in ('partial','done') or completed_days=0), check(status <> 'done' or completed_days=planned_days), check(status <> 'partial' or (completed_days>0 and completed_days<planned_days))
);
create index pp_pfmp_recoveries_class_period_idx on public.pp_pfmp_recoveries(class_id,pfmp_period_id,student_id);
alter table public.pp_pfmp_recoveries enable row level security;
revoke all on public.pp_pfmp_recoveries from public, anon, authenticated;
grant select,insert,update on public.pp_pfmp_recoveries to authenticated;
create policy pp_pfmp_recoveries_view on public.pp_pfmp_recoveries for select to authenticated using (private.pp_class_can_view(class_id) and exists(select 1 from public.pp_students s where s.id=pp_pfmp_recoveries.student_id and s.class_id=pp_pfmp_recoveries.class_id) and exists(select 1 from public.pp_pfmp_periods p where p.id=pp_pfmp_recoveries.pfmp_period_id and p.class_id=pp_pfmp_recoveries.class_id));
create policy pp_pfmp_recoveries_insert on public.pp_pfmp_recoveries for insert to authenticated with check (private.pp_class_can_edit(class_id) and created_by=(select auth.uid()) and exists(select 1 from public.pp_students s where s.id=pp_pfmp_recoveries.student_id and s.class_id=pp_pfmp_recoveries.class_id) and exists(select 1 from public.pp_pfmp_periods p where p.id=pp_pfmp_recoveries.pfmp_period_id and p.class_id=pp_pfmp_recoveries.class_id));
create policy pp_pfmp_recoveries_update on public.pp_pfmp_recoveries for update to authenticated using (private.pp_class_can_edit(class_id) and exists(select 1 from public.pp_students s where s.id=pp_pfmp_recoveries.student_id and s.class_id=pp_pfmp_recoveries.class_id) and exists(select 1 from public.pp_pfmp_periods p where p.id=pp_pfmp_recoveries.pfmp_period_id and p.class_id=pp_pfmp_recoveries.class_id)) with check (private.pp_class_can_edit(class_id) and exists(select 1 from public.pp_students s where s.id=pp_pfmp_recoveries.student_id and s.class_id=pp_pfmp_recoveries.class_id) and exists(select 1 from public.pp_pfmp_periods p where p.id=pp_pfmp_recoveries.pfmp_period_id and p.class_id=pp_pfmp_recoveries.class_id));
create table public.pp_pfmp_contacts (
id uuid primary key default gen_random_uuid(),
class_id uuid not null references public.pp_classes(id) on delete cascade,
student_id uuid not null references public.pp_students(id) on delete cascade,
pfmp_period_id uuid not null references public.pp_pfmp_periods(id) on delete restrict,
created_by uuid not null default auth.uid(),
created_at timestamptz not null default now(),
contact_date date not null default current_date, interlocutor text not null, channel text not null, reason text not null default '', summary text not null default '', action text not null default '', next_date date
);
create index pp_pfmp_contacts_class_period_idx on public.pp_pfmp_contacts(class_id,pfmp_period_id,student_id);
alter table public.pp_pfmp_contacts enable row level security;
revoke all on public.pp_pfmp_contacts from public, anon, authenticated;
grant select,insert,update on public.pp_pfmp_contacts to authenticated;
create policy pp_pfmp_contacts_view on public.pp_pfmp_contacts for select to authenticated using (private.pp_class_can_view(class_id) and exists(select 1 from public.pp_students s where s.id=pp_pfmp_contacts.student_id and s.class_id=pp_pfmp_contacts.class_id) and exists(select 1 from public.pp_pfmp_periods p where p.id=pp_pfmp_contacts.pfmp_period_id and p.class_id=pp_pfmp_contacts.class_id));
create policy pp_pfmp_contacts_insert on public.pp_pfmp_contacts for insert to authenticated with check (private.pp_class_can_edit(class_id) and created_by=(select auth.uid()) and exists(select 1 from public.pp_students s where s.id=pp_pfmp_contacts.student_id and s.class_id=pp_pfmp_contacts.class_id) and exists(select 1 from public.pp_pfmp_periods p where p.id=pp_pfmp_contacts.pfmp_period_id and p.class_id=pp_pfmp_contacts.class_id));
-- Interviews and contacts are append-only for teachers. Identity columns are immutable.
create function private.pp_pfmp_keep_identity() returns trigger language plpgsql security invoker set search_path='' as $$
begin
if row(new.id,new.class_id,new.student_id,new.pfmp_period_id,new.created_by,new.created_at) is distinct from row(old.id,old.class_id,old.student_id,old.pfmp_period_id,old.created_by,old.created_at) then raise exception 'Identité de la fiche PFMP non modifiable'; end if;
return new;
end;$$;
create trigger pp_pfmp_admin_identity before update on public.pp_pfmp_admin for each row execute function private.pp_pfmp_keep_identity();
create trigger pp_pfmp_absences_identity before update on public.pp_pfmp_absences for each row execute function private.pp_pfmp_keep_identity();
create trigger pp_pfmp_recoveries_identity before update on public.pp_pfmp_recoveries for each row execute function private.pp_pfmp_keep_identity();
commit;
