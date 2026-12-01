-- Anjom (Navbat) — Portable PostgreSQL / Supabase Schema
-- Standard Postgres 15+ (no proprietary lock-in; portable to self-hosted Postgres/Supabase)

create extension if not exists pgcrypto;

-- 1. Team Profiles (linked to auth.users in Supabase)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text unique not null,
  full_name text not null default '',
  role text not null default 'member' check (role in ('admin', 'manager', 'member')),
  person_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Formats (форматы съёмок + шаблон чек-листа)
create table if not exists public.formats (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  color text not null default '#F97316',
  default_checklist jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

-- 3. Clients (заказчики)
create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  normalized_name text not null,
  notes text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists idx_clients_normalized on public.clients (normalized_name);

-- 4. People (ведущие и сотрудники съёмочной группы)
create table if not exists public.people (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  role_label text not null default 'Ведущий',
  phone text not null default '',
  is_host boolean not null default true,
  created_at timestamptz not null default now()
);

-- 5. Contacts (контактные лица заказчиков)
create table if not exists public.contacts (
  id uuid primary key default gen_random_uuid(),
  client_id uuid references public.clients(id) on delete set null,
  name text not null,
  role text not null default '',
  phone text not null default '',
  created_at timestamptz not null default now()
);

-- 6. Shoots (съёмки)
create table if not exists public.shoots (
  id uuid primary key default gen_random_uuid(),
  format_id uuid references public.formats(id) on delete set null,
  client_id uuid references public.clients(id) on delete set null,
  topic text not null default '',
  host_ids uuid[] not null default '{}',
  crew jsonb not null default '[]'::jsonb,
  address text not null default '',
  landmark text not null default '',
  geo jsonb,
  date date,
  time_start text not null default '',
  time_end text not null default '',
  contact_id uuid references public.contacts(id) on delete set null,
  status text not null default 'confirmed'
    check (status in ('draft', 'confirmed', 'today', 'shot', 'editing', 'delivered', 'cancelled', 'postponed')),
  priority text not null default 'normal'
    check (priority in ('high', 'normal', 'low')),
  importance text not null default 'normal'
    check (importance in ('normal', 'important', 'vip')),
  deadline_edit date,
  checklist jsonb not null default '[]'::jsonb,
  notes text not null default '',
  attachments jsonb not null default '[]'::jsonb,
  raw_text text not null default '',
  deleted_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_shoots_date on public.shoots (date) where deleted_at is null;
create index if not exists idx_shoots_status on public.shoots (status) where deleted_at is null;

-- 7. Shoot History (история изменений)
create table if not exists public.shoot_history (
  id uuid primary key default gen_random_uuid(),
  shoot_id uuid not null references public.shoots(id) on delete cascade,
  changed_by uuid references public.profiles(id) on delete set null,
  changed_by_name text not null default '',
  action text not null default 'updated',
  changes jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_shoot_history_shoot on public.shoot_history (shoot_id, created_at desc);

-- Updated_at trigger
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.touch_updated_at();

drop trigger if exists trg_shoots_updated_at on public.shoots;
create trigger trg_shoots_updated_at
  before update on public.shoots
  for each row execute function public.touch_updated_at();

-- Auto-create profile on Supabase user invite/create
-- First user automatically becomes 'admin', subsequent users start as 'member'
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
    if assigned_role not in ('admin', 'manager', 'member') then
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

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Role helper for RLS
create or replace function public.current_user_role()
returns text language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid();
$$;

-- Enable RLS
alter table public.profiles enable row level security;
alter table public.formats enable row level security;
alter table public.clients enable row level security;
alter table public.people enable row level security;
alter table public.contacts enable row level security;
alter table public.shoots enable row level security;
alter table public.shoot_history enable row level security;

-- Profiles policies
create policy "profiles_select_authenticated"
  on public.profiles for select to authenticated using (true);

create policy "profiles_update_self_or_admin"
  on public.profiles for update to authenticated
  using (id = auth.uid() or public.current_user_role() = 'admin')
  with check (
    public.current_user_role() = 'admin'
    or (id = auth.uid() and role = (select role from public.profiles where id = auth.uid()))
  );

-- Dictionaries read by all authenticated team members, managed by admin/manager
create policy "formats_select" on public.formats for select to authenticated using (true);
create policy "formats_write" on public.formats for all to authenticated
  using (public.current_user_role() in ('admin', 'manager'))
  with check (public.current_user_role() in ('admin', 'manager'));

create policy "clients_select" on public.clients for select to authenticated using (true);
create policy "clients_write" on public.clients for all to authenticated
  using (public.current_user_role() in ('admin', 'manager'))
  with check (public.current_user_role() in ('admin', 'manager'));

create policy "people_select" on public.people for select to authenticated using (true);
create policy "people_write" on public.people for all to authenticated
  using (public.current_user_role() in ('admin', 'manager'))
  with check (public.current_user_role() in ('admin', 'manager'));

create policy "contacts_select" on public.contacts for select to authenticated using (true);
create policy "contacts_write" on public.contacts for all to authenticated
  using (public.current_user_role() in ('admin', 'manager'))
  with check (public.current_user_role() in ('admin', 'manager'));

-- Shoots policies
create policy "shoots_select" on public.shoots for select to authenticated using (true);

create policy "shoots_insert_manager" on public.shoots for insert to authenticated
  with check (public.current_user_role() in ('admin', 'manager'));

create policy "shoots_update_team" on public.shoots for update to authenticated
  using (
    public.current_user_role() in ('admin', 'manager')
    or (
      public.current_user_role() = 'member'
      and (
        (select person_id from public.profiles where id = auth.uid()) = any(host_ids)
        or exists (
          select 1 from jsonb_array_elements(crew) as c
          where (c ->> 'person_id')::uuid = (select person_id from public.profiles where id = auth.uid())
        )
      )
    )
  )
  with check (
    public.current_user_role() in ('admin', 'manager', 'member')
  );

create policy "shoots_delete_admin" on public.shoots for delete to authenticated
  using (public.current_user_role() in ('admin', 'manager'));

-- History policies
create policy "history_select" on public.shoot_history for select to authenticated using (true);
create policy "history_insert" on public.shoot_history for insert to authenticated
  with check (auth.uid() is not null);

-- Seed default formats
insert into public.formats (name, color, default_checklist)
values
  ('Дежурный по городу', '#F97316', '["Петлички и рекордер","Стендап-план","Сценарий / вопросы","Запасные батарейки"]'::jsonb),
  ('Рекламный ролик', '#EAB308', '["Сценарий и раскадровка","Реквизит","Свет и стабилизатор","Согласование с заказчиком"]'::jsonb),
  ('Интервью', '#3B82F6', '["Две камеры","Петлички + пушка","Фон и свет","Список вопросов"]'::jsonb),
  ('Репортаж', '#8B5CF6', '["Широкий и телеобъектив","Накамерный свет","Аккредитация / контакты"]'::jsonb)
on conflict (name) do nothing;

-- Enable Realtime (ignore errors if publication doesn't exist in plain Postgres)
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.shoots, public.formats, public.clients, public.people, public.contacts, public.shoot_history;
  end if;
end $$;
