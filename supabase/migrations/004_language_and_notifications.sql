-- Anjom Stage 5 Migration: Shoot Language field + In-app / Realtime Notifications

-- 1. Add language column to shoots
alter table public.shoots
  add column if not exists language text not null default '';

-- 2. Notifications table for Ad Manager acceptance alerts and Admin incoming order alerts
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade,
  target_role text check (target_role in ('admin', 'ad_manager', 'manager', 'member')),
  shoot_id uuid references public.shoots(id) on delete cascade,
  title text not null,
  body text not null default '',
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_notifications_user on public.notifications (user_id, created_at desc);
create index if not exists idx_notifications_role on public.notifications (target_role, created_at desc);

alter table public.notifications enable row level security;

create policy "notifications_select_own_or_role"
  on public.notifications for select to authenticated
  using (
    user_id = auth.uid()
    or (target_role is not null and target_role = public.current_user_role())
  );

create policy "notifications_insert_authenticated"
  on public.notifications for insert to authenticated
  with check (auth.uid() is not null);

create policy "notifications_update_own_or_role"
  on public.notifications for update to authenticated
  using (
    user_id = auth.uid()
    or (target_role is not null and target_role = public.current_user_role())
  )
  with check (
    user_id = auth.uid()
    or (target_role is not null and target_role = public.current_user_role())
  );

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;
