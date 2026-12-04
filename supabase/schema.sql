-- =====================================================================
-- AGC Learning Portal — Supabase database setup.
--
-- Run this whole file once in Supabase → SQL Editor → New query → Run.
-- It is safe to run again after an update (it replaces functions and policies).
--
-- Who can see what is enforced HERE, by Row Level Security, not by the web page:
--   superadmin, developer  everything
--   admin                  what the Super Admin allows (app_settings.adminPerms)
--   tutor                  only students whose "tutors" list includes the tutor's full name
--   parent, student        only their own student (profiles.student_id)
--   no role yet            nothing (new accounts wait until the Super Admin gives them a role)
-- =====================================================================

-- ---------- tables ----------
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  email       text not null default '',
  full_name   text not null default '',
  role        text check (role in ('student','parent','tutor','admin','superadmin','developer')),
  student_id  text,
  created_at  timestamptz not null default now()
);

-- Student basics: name, grade, parent, parent email, tutors, courses, lessons done,
-- and the package's sessions ({name,total,used,expires}). No money, no private details.
create table if not exists public.students (
  id          text primary key,
  data        jsonb not null default '{}',
  updated_at  timestamptz not null default now()
);

-- Private details: birthday, school, address, family phones, emergency contact, learning needs.
create table if not exists public.student_profiles (
  student_id  text primary key references public.students(id) on delete cascade,
  data        jsonb not null default '{}',
  updated_at  timestamptz not null default now()
);

-- Money: package price, amount paid, due date, previous balance, package history.
create table if not exists public.student_billing (
  student_id  text primary key references public.students(id) on delete cascade,
  data        jsonb not null default '{}',
  updated_at  timestamptz not null default now()
);

-- One row per assignment, assessment result, session note, scheduled session or renewal.
create table if not exists public.student_items (
  kind        text not null check (kind in ('assignment','result','note','session','renewal')),
  id          text not null,
  student_id  text not null references public.students(id) on delete cascade,
  data        jsonb not null default '{}',
  updated_at  timestamptz not null default now(),
  primary key (kind, id)
);
create index if not exists student_items_student_idx on public.student_items(student_id);

-- Portal-wide settings and content: courses, quizzes, tutor, adminPerms, accessLog, pay, unavail, devLog.
create table if not exists public.app_settings (
  key         text primary key,
  data        jsonb not null,
  updated_at  timestamptz not null default now()
);

-- ---------- helper functions (used by the policies) ----------
create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid()
$$;

create or replace function public.my_student() returns text
language sql stable security definer set search_path = public as $$
  select student_id from public.profiles where id = auth.uid()
$$;

create or replace function public.my_name() returns text
language sql stable security definer set search_path = public as $$
  select full_name from public.profiles where id = auth.uid()
$$;

create or replace function public.is_full_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('superadmin','developer'), false)
$$;

-- Is this Admin permission turned on by the Super Admin?
create or replace function public.admin_can(perm text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.my_role() = 'admin'
     and coalesce((select (data ->> perm)::boolean from public.app_settings where key = 'adminPerms'), false)
$$;

-- Is the signed-in tutor assigned to this student?
create or replace function public.tutor_has(sid text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.my_role() = 'tutor'
     and coalesce(public.my_name(), '') <> ''
     and exists (select 1 from public.students s where s.id = sid and s.data -> 'tutors' ? public.my_name())
$$;

-- Can the signed-in person see this student's data in this area?
-- area: 'core', or an Admin permission key such as 'viewProfiles', 'viewBilling', 'viewNotes'.
create or replace function public.can_view(sid text, area text) returns boolean
language sql stable security definer set search_path = public as $$
  select case public.my_role()
    when 'superadmin' then true
    when 'developer'  then true
    when 'admin'      then area = 'core' or public.admin_can(area)
    when 'tutor'      then public.tutor_has(sid)
    when 'parent'     then sid = public.my_student()
    when 'student'    then sid = public.my_student()
    else false end
$$;

create or replace function public.item_area(kind text) returns text
language sql immutable as $$
  select case kind when 'note' then 'viewNotes' when 'session' then 'viewSchedule'
                   when 'renewal' then 'viewBilling' else 'viewResults' end
$$;

-- Settings: who may read / write each key.
create or replace function public.settings_can(k text, write boolean) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.is_full_staff() then true
    when write then (k = 'unavail' and public.my_role() = 'tutor')
    when k in ('courses','quizzes','tutor','adminPerms') then public.my_role() is not null
    when k = 'unavail' then public.my_role() = 'tutor' or public.admin_can('viewSchedule')
    when k = 'pay'     then public.my_role() = 'tutor'
    else false end
$$;

-- ---------- guards: limit WHICH fields each role may change ----------
create or replace function public.guard_students() returns trigger
language plpgsql security definer set search_path = public as $$
declare r text := public.my_role();
begin
  -- SQL editor, full staff, or a trusted portal function (update_my_profile)
  if auth.uid() is null or public.is_full_staff() or current_setting('agc.trusted', true) = '1' then return new; end if;
  if r = 'student' then
    if (new.data - 'done') is distinct from (old.data - 'done') then
      raise exception 'Students can only update their completed lessons';
    end if;
  elsif r = 'admin' then  -- edit profile: name, grade, parent, parent email, tutors
    if (new.data - array['name','grade','parent','parentEmail','tutors']::text[])
       is distinct from (old.data - array['name','grade','parent','parentEmail','tutors']::text[]) then
      raise exception 'The Admin can only change profile fields';
    end if;
  elsif r = 'tutor' then  -- log a session (sessions used, parent email) and assign work (courses)
    if (new.data - array['pkg','parentEmail','courses']::text[]) is distinct from (old.data - array['pkg','parentEmail','courses']::text[])
       or ((new.data -> 'pkg') - 'used') is distinct from ((old.data -> 'pkg') - 'used') then
      raise exception 'Tutors can only update sessions used, parent email and courses';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists guard_students on public.students;
create trigger guard_students before update on public.students
  for each row execute function public.guard_students();

create or replace function public.guard_items() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_full_staff() then return new; end if;
  if new.student_id is distinct from old.student_id or new.kind is distinct from old.kind then
    raise exception 'Items cannot be moved to another student';
  end if;
  if public.my_role() = 'student' then  -- submitting an assignment
    if (new.data - array['submission','status']::text[]) is distinct from (old.data - array['submission','status']::text[])
       or new.data ->> 'status' <> 'submitted' or old.data ->> 'status' <> 'assigned' then
      raise exception 'Students can only submit their own assignments';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists guard_items on public.student_items;
create trigger guard_items before update on public.student_items
  for each row execute function public.guard_items();

create or replace function public.guard_profiles() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if new.id = auth.uid() and new.role is distinct from old.role then
    raise exception 'You cannot change your own role';
  end if;
  return new;
end $$;
drop trigger if exists guard_profiles on public.profiles;
create trigger guard_profiles before update on public.profiles
  for each row execute function public.guard_profiles();

-- New sign-ups get a profile with no role (no access) until the Super Admin assigns one.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, coalesce(new.email, ''), coalesce(new.raw_user_meta_data ->> 'full_name', ''))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- Row Level Security ----------
alter table public.profiles         enable row level security;
alter table public.students         enable row level security;
alter table public.student_profiles enable row level security;
alter table public.student_billing  enable row level security;
alter table public.student_items    enable row level security;
alter table public.app_settings     enable row level security;

do $$ declare t text; p record; begin
  foreach t in array array['profiles','students','student_profiles','student_billing','student_items','app_settings'] loop
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
  end loop;
end $$;

-- profiles: everyone sees their own; full staff see and manage all
create policy profiles_read   on public.profiles for select to authenticated using (id = auth.uid() or public.is_full_staff());
create policy profiles_update on public.profiles for update to authenticated using (public.is_full_staff()) with check (public.is_full_staff());
create policy profiles_delete on public.profiles for delete to authenticated using (public.is_full_staff());

-- students (basics)
create policy students_read   on public.students for select to authenticated using (public.can_view(id, 'core'));
create policy students_insert on public.students for insert to authenticated with check (public.is_full_staff());
create policy students_update on public.students for update to authenticated
  using (public.is_full_staff() or public.admin_can('editProfiles') or public.tutor_has(id)
         or (public.my_role() = 'student' and id = public.my_student()))
  with check (public.is_full_staff() or public.admin_can('editProfiles') or public.my_role() = 'tutor'
         or (public.my_role() = 'student' and id = public.my_student()));
create policy students_delete on public.students for delete to authenticated using (public.is_full_staff());

-- student_profiles (private details)
create policy sprof_read  on public.student_profiles for select to authenticated using (public.can_view(student_id, 'viewProfiles'));
create policy sprof_write on public.student_profiles for insert to authenticated with check (public.is_full_staff() or public.admin_can('editProfiles'));
create policy sprof_update on public.student_profiles for update to authenticated
  using (public.is_full_staff() or public.admin_can('editProfiles')) with check (public.is_full_staff() or public.admin_can('editProfiles'));
create policy sprof_delete on public.student_profiles for delete to authenticated using (public.is_full_staff());

-- student_billing (money)
create policy sbill_read  on public.student_billing for select to authenticated using (public.can_view(student_id, 'viewBilling'));
create policy sbill_write on public.student_billing for insert to authenticated with check (public.is_full_staff() or public.admin_can('editBilling'));
create policy sbill_update on public.student_billing for update to authenticated
  using (public.is_full_staff() or public.admin_can('editBilling')) with check (public.is_full_staff() or public.admin_can('editBilling'));
create policy sbill_delete on public.student_billing for delete to authenticated using (public.is_full_staff());

-- student_items (assignments, results, notes, sessions, renewals)
create policy items_read on public.student_items for select to authenticated
  using (public.can_view(student_id, public.item_area(kind)));
create policy items_insert on public.student_items for insert to authenticated with check (
  public.is_full_staff()
  or (kind in ('note','assignment','session') and public.tutor_has(student_id))
  or (kind = 'result' and public.my_role() = 'student' and student_id = public.my_student()));
create policy items_update on public.student_items for update to authenticated
  using (public.is_full_staff()
    or (kind in ('note','assignment','session') and public.tutor_has(student_id))
    or (kind = 'assignment' and public.my_role() = 'student' and student_id = public.my_student()))
  with check (public.is_full_staff()
    or (kind in ('note','assignment','session') and public.tutor_has(student_id))
    or (kind = 'assignment' and public.my_role() = 'student' and student_id = public.my_student()));
create policy items_delete on public.student_items for delete to authenticated
  using (public.is_full_staff() or (kind in ('note','assignment','session') and public.tutor_has(student_id)));

-- app_settings
create policy settings_read   on public.app_settings for select to authenticated using (public.settings_can(key, false));
create policy settings_insert on public.app_settings for insert to authenticated with check (public.settings_can(key, true));
create policy settings_update on public.app_settings for update to authenticated
  using (public.settings_can(key, true)) with check (public.settings_can(key, true));
create policy settings_delete on public.app_settings for delete to authenticated using (public.is_full_staff());

-- ---------- package renewal (parents) ----------
-- Parents can't edit billing directly; renewing runs here so prices can't be changed from the browser.
-- Keep this price list in step with PACKAGES in js/data.js: [sessions, price].
create or replace function public.renew_package(p_student text, p_package text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  cat jsonb := '{"Flex Aspire Pass":[1,100],"Sprint Growth Pack":[8,720],"Momentum Growth Pack":[16,1360],
                 "Ascent Progress Pack":[32,2560],"Semester Conquer Pass":[48,3600],"Apex Scholar Elite":[72,5040]}';
  today date := (now() at time zone 'America/New_York')::date;
  core jsonb; bill jsonb; sess int; price numeric; carry int; owed numeric; total int; amount numeric; rid text;
begin
  if not ((public.my_role() = 'parent' and p_student = public.my_student()) or public.is_full_staff()) then
    raise exception 'You can only renew your own child''s package';
  end if;
  if cat -> p_package is null then raise exception 'Unknown package: %', p_package; end if;
  sess := (cat -> p_package ->> 0)::int; price := (cat -> p_package ->> 1)::numeric;
  select data into core from public.students where id = p_student for update;
  if core is null then raise exception 'Student not found'; end if;
  select data into bill from public.student_billing where student_id = p_student for update;
  bill   := coalesce(bill, '{}');
  carry  := greatest(0, coalesce((core -> 'pkg' ->> 'total')::int, 0) - coalesce((core -> 'pkg' ->> 'used')::int, 0));
  owed   := greatest(0, coalesce((bill ->> 'price')::numeric, 0) - coalesce((bill ->> 'paid')::numeric, 0));
  total  := sess + carry;
  amount := price + owed;
  bill := jsonb_build_object(
      'price', amount, 'paid', 0, 'due', to_char(today + 7, 'YYYY-MM-DD'),
      'pkgHistory', coalesce(bill -> 'pkgHistory', '[]') || jsonb_build_array(
          coalesce(core -> 'pkg', '{}') || (bill - 'pkgHistory')
          || jsonb_build_object('carried', carry, 'renewed', to_char(today, 'YYYY-MM-DD'))))
    || case when owed > 0 then jsonb_build_object('prevOwed', owed) else '{}' end;
  rid := 'rn' || substr(md5(random()::text), 1, 6);
  insert into public.student_items (kind, id, student_id, data) values ('renewal', rid, p_student, jsonb_build_object(
    'id', rid, 'student', p_student, 'date', to_char(today, 'YYYY-MM-DD'), 'from', core -> 'pkg' ->> 'name', 'to', p_package,
    'sessions', sess, 'carried', carry, 'amount', amount, 'by', core ->> 'parent'));
  core := jsonb_set(core, '{pkg}', jsonb_build_object('name', p_package, 'total', total, 'used', 0,
    'expires', to_char(today + greatest(30, total * 7), 'YYYY-MM-DD')));
  update public.students set data = core, updated_at = now() where id = p_student;
  insert into public.student_billing (student_id, data) values (p_student, bill)
    on conflict (student_id) do update set data = excluded.data, updated_at = now();
  return jsonb_build_object('name', p_package, 'total', total, 'amount', amount, 'due', bill ->> 'due');
end $$;
revoke all on function public.renew_package(text, text) from public, anon;
grant execute on function public.renew_package(text, text) to authenticated;

-- ---------- Settings page: people update their own profile ----------
-- Everyone except students can change their name (a student's name is the official record).
-- A tutor's new name is also changed in every student's Tutor list, so they keep their students.
-- Parents can also change their phone number.
create or replace function public.update_my_profile(p_name text, p_phone text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r text := public.my_role(); old_name text := coalesce(public.my_name(), ''); sid text := public.my_student();
  nm text := btrim(coalesce(p_name, ''));
begin
  if auth.uid() is null or r is null then raise exception 'Your account does not have access yet'; end if;
  if nm = '' then raise exception 'Please enter your name'; end if;
  if length(nm) > 120 then raise exception 'That name is too long'; end if;
  if p_phone is not null and length(btrim(p_phone)) > 40 then raise exception 'That phone number is too long'; end if;
  if r = 'student' and nm is distinct from old_name then
    raise exception 'Students can''t change their name here. Ask AGC Tutorials to update it.';
  end if;
  perform set_config('agc.trusted', '1', true);
  update public.profiles set full_name = nm where id = auth.uid();
  if r = 'tutor' and old_name <> '' and nm <> old_name then
    update public.students s set updated_at = now(), data = jsonb_set(s.data, '{tutors}',
        (select coalesce(jsonb_agg(case when x.v = old_name then nm else x.v end), '[]')
           from jsonb_array_elements_text(s.data -> 'tutors') as x(v)))
      where s.data -> 'tutors' ? old_name;
    update public.app_settings set data = to_jsonb(nm), updated_at = now() where key = 'tutor' and data = to_jsonb(old_name);
  end if;
  if r = 'parent' and sid is not null then
    update public.students set data = jsonb_set(data, '{parent}', to_jsonb(nm)), updated_at = now() where id = sid;
    if p_phone is not null then
      insert into public.student_profiles (student_id, data) values (sid, jsonb_build_object('parentPhone', btrim(p_phone)))
        on conflict (student_id) do update
        set data = public.student_profiles.data || jsonb_build_object('parentPhone', btrim(p_phone)), updated_at = now();
    end if;
  end if;
  perform set_config('agc.trusted', '', true);
  return jsonb_build_object('name', nm);
end $$;
revoke all on function public.update_my_profile(text, text) from public, anon;
grant execute on function public.update_my_profile(text, text) to authenticated;

-- ---------- Accounts page: add a user straight away (no invitation email) ----------
-- Super Admin / Developer only. Creates a confirmed login with a temporary password; the portal asks
-- the person to choose their own password the first time they log in (user_metadata.temp_password).
create or replace function public.admin_create_user(p_email text, p_password text, p_name text,
  p_role text default null, p_student text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  em text := lower(btrim(coalesce(p_email, ''))); nm text := btrim(coalesce(p_name, ''));
  uid uuid := gen_random_uuid();
begin
  if not public.is_full_staff() then raise exception 'Only the Super Admin can add users'; end if;
  if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email address'; end if;
  if length(coalesce(p_password, '')) < 8 then raise exception 'The temporary password needs at least 8 characters'; end if;
  if nm = '' then raise exception 'Enter the person''s name'; end if;
  if p_role is not null and p_role not in ('student','parent','tutor','admin','superadmin','developer') then
    raise exception 'Unknown role: %', p_role;
  end if;
  if p_role in ('student','parent') and (p_student is null or not exists (select 1 from public.students where id = p_student)) then
    raise exception 'Choose the student for this % account', p_role;
  end if;
  if exists (select 1 from auth.users where lower(email) = em) then
    raise exception 'There is already an account for %', em;
  end if;
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', em,
      extensions.crypt(p_password, extensions.gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', nm, 'temp_password', true),
      now(), now(), '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), uid, uid::text,
      jsonb_build_object('sub', uid::text, 'email', em, 'email_verified', true), 'email', now(), now(), now());
  -- the new-user trigger made the profile; now give it its name, role and student
  update public.profiles set full_name = nm, role = p_role,
      student_id = case when p_role in ('student','parent') then p_student else null end
    where id = uid;
  return uid;
end $$;
revoke all on function public.admin_create_user(text, text, text, text, text) from public, anon;
grant execute on function public.admin_create_user(text, text, text, text, text) to authenticated;

-- When someone confirms a new email address, show it on the Accounts page too.
create or replace function public.sync_profile_email() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.email is distinct from old.email then
    update public.profiles set email = coalesce(new.email, '') where id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists on_auth_user_email on auth.users;
create trigger on_auth_user_email after update of email on auth.users
  for each row execute function public.sync_profile_email();

-- ---------- table access for signed-in users (rows are still filtered by the policies above) ----------
grant select, insert, update, delete on public.profiles, public.students, public.student_profiles,
  public.student_billing, public.student_items, public.app_settings to authenticated;
revoke all on public.profiles, public.students, public.student_profiles,
  public.student_billing, public.student_items, public.app_settings from anon;
