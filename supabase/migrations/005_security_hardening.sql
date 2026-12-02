-- Anjom Migration 005: Security hardening (аудит 2 декабря 2026)
-- Standard Postgres 15+ / Supabase. Безопасно запускать повторно.
--
-- Что исправляет:
--  1. КРИТИЧНО: роль больше не берётся из raw_user_meta_data (её задаёт сам регистрирующийся —
--     через публичный anon-ключ можно было зарегистрироваться сразу админом).
--     Роль из метаданных принимается только из raw_app_meta_data (её может задать лишь сервер/админ).
--  2. Пользователь, который зарегистрировался сам (не приглашён и не создан админом), получает роль
--     'pending' и НЕ видит никаких данных, пока админ не выдаст роль в приложении.
--  3. Чтение данных разрешено только участникам команды (раньше — любому вошедшему).
--  4. Участник (member) может менять у своих съёмок только статус, чек-лист и примечания.
--     Рекламный менеджер создаёт заявки только как черновик и не может сам их принять.
--  5. Пользователь не может сам поменять себе роль/email; привязать себя к имени сотрудника
--     можно только один раз (дальше — через админа). Нельзя снять роль с последнего админа.
--  6. Удалять записи справочников могут только admin/manager.
--  7. created_by / changed_by больше нельзя подделать.

-- 1. Новая роль 'pending'
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check
  check (role in ('admin', 'ad_manager', 'manager', 'member', 'pending'));

alter table public.notifications drop constraint if exists notifications_target_role_check;
alter table public.notifications
  add constraint notifications_target_role_check
  check (target_role is null or target_role in ('admin', 'ad_manager', 'manager', 'member'));

-- 2. Безопасный триггер создания профиля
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
  elsif app_role in ('admin', 'ad_manager', 'manager', 'member') then
    assigned_role := app_role;
  elsif new.invited_at is not null then
    assigned_role := 'member';
  else
    -- Самостоятельная регистрация (и пользователь, созданный вручную в Dashboard) ждёт,
    -- пока админ выдаст роль в приложении. Приглашённые получают 'member' триггером ниже.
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

-- 2b. Приглашение (Invite user) проставляет invited_at уже после создания пользователя —
--     в этот момент повышаем 'pending' до 'member'. Публичная регистрация invited_at не ставит.
create or replace function public.handle_user_invited()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.invited_at is null and new.invited_at is not null then
    update public.profiles set role = 'member' where id = new.id and role = 'pending';
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_invited on auth.users;
create trigger on_auth_user_invited
  after update of invited_at on auth.users
  for each row execute function public.handle_user_invited();

-- 3. Хелпер: является ли текущий пользователь участником команды
create or replace function public.is_team_member()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role in ('admin', 'ad_manager', 'manager', 'member')
  );
$$;

-- 4. Чтение — только участникам команды
drop policy if exists "profiles_select_authenticated" on public.profiles;
drop policy if exists "profiles_select_team" on public.profiles;
create policy "profiles_select_team" on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_team_member());

drop policy if exists "formats_select" on public.formats;
create policy "formats_select" on public.formats for select to authenticated using (public.is_team_member());
drop policy if exists "clients_select" on public.clients;
create policy "clients_select" on public.clients for select to authenticated using (public.is_team_member());
drop policy if exists "people_select" on public.people;
create policy "people_select" on public.people for select to authenticated using (public.is_team_member());
drop policy if exists "contacts_select" on public.contacts;
create policy "contacts_select" on public.contacts for select to authenticated using (public.is_team_member());
drop policy if exists "shoots_select" on public.shoots;
create policy "shoots_select" on public.shoots for select to authenticated using (public.is_team_member());
drop policy if exists "history_select" on public.shoot_history;
create policy "history_select" on public.shoot_history for select to authenticated using (public.is_team_member());
drop policy if exists "app_settings_select" on public.app_settings;
create policy "app_settings_select" on public.app_settings for select to authenticated using (public.is_team_member());

-- 5. Справочники: создавать/править — admin, ad_manager, manager; удалять — только admin, manager
do $$
declare
  t text;
begin
  foreach t in array array['formats', 'clients', 'people', 'contacts'] loop
    execute format('drop policy if exists "%s_write" on public.%I', t, t);
    execute format('drop policy if exists "%s_insert" on public.%I', t, t);
    execute format('drop policy if exists "%s_update" on public.%I', t, t);
    execute format('drop policy if exists "%s_delete" on public.%I', t, t);
    execute format(
      'create policy "%s_insert" on public.%I for insert to authenticated with check (public.current_user_role() in (''admin'', ''ad_manager'', ''manager''))',
      t, t);
    execute format(
      'create policy "%s_update" on public.%I for update to authenticated using (public.current_user_role() in (''admin'', ''ad_manager'', ''manager'')) with check (public.current_user_role() in (''admin'', ''ad_manager'', ''manager''))',
      t, t);
    execute format(
      'create policy "%s_delete" on public.%I for delete to authenticated using (public.current_user_role() in (''admin'', ''manager''))',
      t, t);
  end loop;
end $$;

-- 6. История: changed_by нельзя подделать
drop policy if exists "history_insert" on public.shoot_history;
create policy "history_insert" on public.shoot_history for insert to authenticated
  with check (public.is_team_member() and (changed_by is null or changed_by = auth.uid()));

-- 7. Уведомления: создавать могут только участники команды
drop policy if exists "notifications_insert_authenticated" on public.notifications;
create policy "notifications_insert_authenticated" on public.notifications for insert to authenticated
  with check (public.is_team_member());

-- 8. Защита профилей: роль/email меняет только админ; себя к имени можно привязать один раз
create or replace function public.guard_profile_update()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r text := public.current_user_role();
  admin_count integer;
begin
  -- service_role / SQL Editor (нет auth.uid()) — без ограничений
  if auth.uid() is null then
    return new;
  end if;

  if r is distinct from 'admin' then
    new.role := old.role;
    new.email := old.email;
    if old.person_id is not null then
      new.person_id := old.person_id;
    end if;
  end if;

  if old.role = 'admin' and new.role <> 'admin' then
    select count(*) into admin_count from public.profiles where role = 'admin' and id <> old.id;
    if admin_count = 0 then
      raise exception 'Нельзя снять роль с последнего админа' using errcode = '42501';
    end if;
  end if;

  new.id := old.id;
  return new;
end;
$$;

drop trigger if exists trg_profiles_guard on public.profiles;
create trigger trg_profiles_guard
  before update on public.profiles
  for each row execute function public.guard_profile_update();

-- 9. Защита съёмок
create or replace function public.guard_shoot_write()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r text := public.current_user_role();
  s text;
  ck jsonb;
  n text;
begin
  if auth.uid() is null then
    return new; -- service_role (Telegram-бот, .ics-фид) и SQL Editor
  end if;

  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.updated_by := auth.uid();
    if r = 'ad_manager' then
      new.status := 'draft'; -- заявка рекламного менеджера всегда ждёт принятия админом
    end if;
    return new;
  end if;

  -- UPDATE
  new.id := old.id;
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  new.updated_by := auth.uid();

  if r = 'member' then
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

drop trigger if exists trg_shoots_guard on public.shoots;
create trigger trg_shoots_guard
  before insert or update on public.shoots
  for each row execute function public.guard_shoot_write();

-- Явная политика обновления (с проверкой членства в команде)
drop policy if exists "shoots_update_team" on public.shoots;
create policy "shoots_update_team" on public.shoots for update to authenticated
  using (
    public.current_user_role() in ('admin', 'manager')
    or (public.current_user_role() = 'ad_manager' and created_by = auth.uid())
    or (
      public.current_user_role() = 'member'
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
