-- Anjom Stage 4 Migration: 3 Role Interfaces (admin, ad_manager, member) + Operator field
-- Standard Postgres 15+

-- 1. Add operator_ids to shoots
alter table public.shoots
  add column if not exists operator_ids uuid[] not null default '{}';

-- 2. Add is_operator flag to people (host/is_host represents Автор)
alter table public.people
  add column if not exists is_operator boolean not null default false;

update public.people
set is_operator = true
where lower(role_label) like '%оператор%';

-- 3. Expand profiles.role check to include ad_manager
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check
  check (role in ('admin', 'ad_manager', 'manager', 'member'));

-- Update handle_new_user to allow ad_manager metadata
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  user_count integer;
  assigned_role text;
begin
  select count(*) into user_count from public.profiles;
  if user_count = 0 then
    assigned_role := 'admin';
  else
    assigned_role := coalesce(new.raw_user_meta_data ->> 'role', 'member');
    if assigned_role not in ('admin', 'ad_manager', 'manager', 'member') then
      assigned_role := 'member';
    end if;
  end if;

  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(coalesce(new.email, ''), '@', 1)),
    assigned_role
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

-- 4. Update RLS policies for ad_manager and operator_ids
drop policy if exists "formats_write" on public.formats;
create policy "formats_write" on public.formats for all to authenticated
  using (public.current_user_role() in ('admin', 'ad_manager', 'manager'))
  with check (public.current_user_role() in ('admin', 'ad_manager', 'manager'));

drop policy if exists "clients_write" on public.clients;
create policy "clients_write" on public.clients for all to authenticated
  using (public.current_user_role() in ('admin', 'ad_manager', 'manager'))
  with check (public.current_user_role() in ('admin', 'ad_manager', 'manager'));

drop policy if exists "people_write" on public.people;
create policy "people_write" on public.people for all to authenticated
  using (public.current_user_role() in ('admin', 'ad_manager', 'manager'))
  with check (public.current_user_role() in ('admin', 'ad_manager', 'manager'));

drop policy if exists "contacts_write" on public.contacts;
create policy "contacts_write" on public.contacts for all to authenticated
  using (public.current_user_role() in ('admin', 'ad_manager', 'manager'))
  with check (public.current_user_role() in ('admin', 'ad_manager', 'manager'));

drop policy if exists "shoots_insert_manager" on public.shoots;
create policy "shoots_insert_manager" on public.shoots for insert to authenticated
  with check (public.current_user_role() in ('admin', 'ad_manager', 'manager'));

drop policy if exists "shoots_update_team" on public.shoots;
create policy "shoots_update_team" on public.shoots for update to authenticated
  using (
    public.current_user_role() in ('admin', 'manager')
    or (
      public.current_user_role() = 'ad_manager'
      and created_by = auth.uid()
    )
    or (
      public.current_user_role() = 'member'
      and (
        (select person_id from public.profiles where id = auth.uid()) = any(host_ids)
        or (select person_id from public.profiles where id = auth.uid()) = any(operator_ids)
        or exists (
          select 1 from jsonb_array_elements(crew) as c
          where (c ->> 'person_id')::uuid = (select person_id from public.profiles where id = auth.uid())
        )
      )
    )
  )
  with check (
    public.current_user_role() in ('admin', 'ad_manager', 'manager', 'member')
  );
