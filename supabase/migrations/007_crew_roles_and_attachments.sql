-- Anjom Migration 007: отдельные роли «Оператор» и «Автор» + хранилище файлов от заказчиков
-- Безопасно запускать повторно.

-- 1. Роли operator / author (старая общая роль member продолжает работать так же)
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check
  check (role in ('admin', 'ad_manager', 'manager', 'operator', 'author', 'member', 'pending'));

alter table public.notifications drop constraint if exists notifications_target_role_check;
alter table public.notifications
  add constraint notifications_target_role_check
  check (target_role is null or target_role in ('admin', 'ad_manager', 'manager', 'operator', 'author', 'member'));

create or replace function public.is_team_member()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role in ('admin', 'ad_manager', 'manager', 'operator', 'author', 'member')
  );
$$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  user_count integer;
  app_role text;
  assigned_role text;
begin
  select count(*) into user_count from public.profiles;
  app_role := new.raw_app_meta_data ->> 'role';

  if user_count = 0 then
    assigned_role := 'admin';
  elsif app_role in ('admin', 'ad_manager', 'manager', 'operator', 'author', 'member') then
    assigned_role := app_role;
  elsif new.invited_at is not null then
    assigned_role := 'member';
  else
    assigned_role := 'pending';
  end if;

  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(coalesce(new.email, ''), '@', 1)),
    assigned_role
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

create or replace function public.guard_shoot_write()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r text := public.current_user_role();
  s text;
  ck jsonb;
  n text;
begin
  if auth.uid() is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.updated_by := auth.uid();
    if r = 'ad_manager' then
      new.status := 'draft';
    end if;
    return new;
  end if;

  new.id := old.id;
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  new.updated_by := auth.uid();

  if r in ('member', 'operator', 'author') then
    s := new.status;
    ck := new.checklist;
    n := new.notes;
    if s is distinct from old.status and s in ('draft', 'cancelled') then
      raise exception 'Оператор/автор не может переводить съёмку в «%»', s using errcode = '42501';
    end if;
    new := old;
    new.status := s;
    new.checklist := ck;
    new.notes := n;
    new.updated_by := auth.uid();
    new.updated_at := now();
  elsif r = 'ad_manager' then
    if new.status is distinct from old.status and new.status not in ('draft', 'cancelled') then
      raise exception 'Заявку принимает админ' using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop policy if exists "shoots_update_team" on public.shoots;
create policy "shoots_update_team" on public.shoots for update to authenticated
  using (
    public.current_user_role() in ('admin', 'manager')
    or (public.current_user_role() = 'ad_manager' and created_by = auth.uid())
    or (
      public.current_user_role() in ('member', 'operator', 'author')
      and (
        (select person_id from public.profiles where id = auth.uid()) = any(host_ids)
        or (select person_id from public.profiles where id = auth.uid()) = any(operator_ids)
        or exists (
          select 1 from jsonb_array_elements(crew) as c
          where c ->> 'person_id' = (select person_id::text from public.profiles where id = auth.uid())
        )
      )
    )
  )
  with check (public.is_team_member());

-- Права на функции сохраняются при create or replace; на всякий случай повторяем (как в 006)
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.guard_shoot_write() from public, anon, authenticated;
revoke execute on function public.is_team_member() from public, anon;
grant execute on function public.is_team_member() to authenticated;

-- 2. Хранилище файлов от заказчиков (пресс-релизы, инфо): приватный бакет attachments, до 25 МБ на файл
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit)
    values ('attachments', 'attachments', false, 26214400)
    on conflict (id) do update set public = false, file_size_limit = 26214400;

    drop policy if exists "attachments_read_team" on storage.objects;
    create policy "attachments_read_team" on storage.objects for select to authenticated
      using (bucket_id = 'attachments' and public.is_team_member());

    drop policy if exists "attachments_upload" on storage.objects;
    create policy "attachments_upload" on storage.objects for insert to authenticated
      with check (bucket_id = 'attachments' and public.current_user_role() in ('admin', 'ad_manager', 'manager'));

    drop policy if exists "attachments_delete" on storage.objects;
    create policy "attachments_delete" on storage.objects for delete to authenticated
      using (
        bucket_id = 'attachments'
        and (public.current_user_role() in ('admin', 'manager') or owner_id = auth.uid()::text)
      );
  end if;
end $$;
