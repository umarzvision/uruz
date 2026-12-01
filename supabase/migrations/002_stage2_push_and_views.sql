-- Anjom Stage 2 Migration: Push subscriptions, Saved Views, Team Settings
-- Standard Postgres 15+ (portable to self-hosted Postgres/Supabase)

-- 1. Web Push Subscriptions per user/device
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null default '',
  auth text not null default '',
  remind_offsets jsonb not null default '[1440, 120, 30]'::jsonb, -- minutes before shoot
  only_my_shoots boolean not null default false,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_push_subs_user on public.push_subscriptions (user_id);

drop trigger if exists trg_push_subs_updated_at on public.push_subscriptions;
create trigger trg_push_subs_updated_at
  before update on public.push_subscriptions
  for each row execute function public.touch_updated_at();

alter table public.push_subscriptions enable row level security;

create policy "push_subs_manage_own"
  on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- 2. Saved Filter Views per user
create table if not exists public.saved_views (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  filters jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.saved_views enable row level security;

create policy "saved_views_manage_own"
  on public.saved_views for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- 3. Team-wide Settings (e.g. conflict buffer threshold)
create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.app_settings enable row level security;

create policy "app_settings_select"
  on public.app_settings for select to authenticated using (true);

create policy "app_settings_write_admin"
  on public.app_settings for all to authenticated
  using (public.current_user_role() in ('admin', 'manager'))
  with check (public.current_user_role() in ('admin', 'manager'));

insert into public.app_settings (key, value)
values ('conflict_threshold_minutes', '45'::jsonb)
on conflict (key) do nothing;
