-- uRuz Migration 009: push-уведомления при закрытом приложении
-- Новая строка в notifications → триггер → Edge Function send-push → телефон.
-- Напоминания о съёмках раз в минуту проверяет pg_cron.
--
-- Адрес функции задаётся один раз отдельно (не хранится в репозитории):
--   select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/send-push', 'push_function_url');

create extension if not exists pg_net;
create extension if not exists pg_cron;

alter table public.push_subscriptions
  add column if not exists lang text not null default 'ru' check (lang in ('ru', 'tg'));

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'push_hook_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'push_hook_secret');
  end if;
end $$;

-- 1. Настройки для Edge Function. Доступны только service_role.
create or replace function public.push_config(p_new_jwk text default null)
returns json language plpgsql security definer set search_path = '' as $$
begin
  if p_new_jwk is not null then
    perform pg_advisory_xact_lock(hashtext('push_vapid_jwk'));
    if not exists (select 1 from vault.secrets where name = 'push_vapid_jwk') then
      perform vault.create_secret(p_new_jwk, 'push_vapid_jwk');
    end if;
  end if;
  return json_build_object(
    'hook_secret', (select decrypted_secret from vault.decrypted_secrets where name = 'push_hook_secret'),
    'vapid_jwk', (select decrypted_secret from vault.decrypted_secrets where name = 'push_vapid_jwk')
  );
end $$;
revoke execute on function public.push_config(text) from public, anon, authenticated;
grant execute on function public.push_config(text) to service_role;

-- 2. Регистрация устройства. Адрес принадлежит телефону: если вошёл другой сотрудник, подписка переходит к нему.
create or replace function public.register_push_subscription(
  p_endpoint text, p_p256dh text, p_auth text, p_offsets jsonb, p_only_my_shoots boolean, p_lang text
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_team_member() then
    raise exception 'not a team member' using errcode = '42501';
  end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, remind_offsets, only_my_shoots, enabled, lang)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, p_offsets, p_only_my_shoots, true, p_lang)
  on conflict (endpoint) do update set
    user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
    remind_offsets = excluded.remind_offsets, only_my_shoots = excluded.only_my_shoots,
    enabled = true, lang = excluded.lang;
end $$;
revoke execute on function public.register_push_subscription(text, text, text, jsonb, boolean, text) from public, anon;
grant execute on function public.register_push_subscription(text, text, text, jsonb, boolean, text) to authenticated;

-- 3. Вызов Edge Function. pg_net отправляет запрос в фоне, запись в базу не ждёт.
create or replace function public.call_send_push(p_body jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_url text := (select decrypted_secret from vault.decrypted_secrets where name = 'push_function_url');
  v_secret text := (select decrypted_secret from vault.decrypted_secrets where name = 'push_hook_secret');
begin
  if v_url is null then return; end if;
  perform net.http_post(
    url := v_url,
    body := p_body,
    headers := jsonb_build_object('content-type', 'application/json', 'x-push-secret', v_secret),
    timeout_milliseconds := 30000
  );
end $$;
revoke execute on function public.call_send_push(jsonb) from public, anon, authenticated;

create or replace function public.push_on_notification()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  begin
    perform public.call_send_push(jsonb_build_object('notification_id', new.id));
  exception when others then
    raise warning 'push: %', sqlerrm; -- сбой push не должен мешать сохранить уведомление
  end;
  return new;
end $$;
revoke execute on function public.push_on_notification() from public, anon, authenticated;

drop trigger if exists trg_notifications_push on public.notifications;
create trigger trg_notifications_push
  after insert on public.notifications
  for each row execute function public.push_on_notification();

-- 4. Напоминания за 1 день / 2 часа / 30 минут
create table if not exists public.push_reminder_log (
  subscription_id uuid not null references public.push_subscriptions(id) on delete cascade,
  shoot_id uuid not null references public.shoots(id) on delete cascade,
  offset_min int not null,
  starts_at timestamptz not null, -- если съёмку перенесли, напомним заново
  sent_at timestamptz not null default now(),
  primary key (subscription_id, shoot_id, offset_min, starts_at)
);
alter table public.push_reminder_log enable row level security; -- без политик: только для сервера
revoke all on public.push_reminder_log from anon, authenticated;

create or replace function public.send_due_reminders()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_items jsonb;
begin
  with starts as (
    select s.id, s.host_ids, s.operator_ids, s.crew,
      (s.date + (case when s.time_start ~ '^([01]?\d|2[0-3]):[0-5]\d$' then s.time_start else '09:00' end)::time)
        at time zone 'Asia/Dushanbe' as starts_at
    from public.shoots s
    where s.deleted_at is null and s.status in ('confirmed', 'today')
      and s.date between current_date - 1 and current_date + 3
  ), due as (
    insert into public.push_reminder_log (subscription_id, shoot_id, offset_min, starts_at)
    select ps.id, st.id, o.value::int, st.starts_at
    from public.push_subscriptions ps
    join public.profiles p on p.id = ps.user_id and p.role <> 'pending'
    cross join lateral jsonb_array_elements_text(ps.remind_offsets) o(value)
    join starts st
      on now() >= st.starts_at - make_interval(mins => o.value::int)
      and now() < st.starts_at - make_interval(mins => o.value::int) + interval '5 minutes'
    where ps.enabled
      and (
        not ps.only_my_shoots
        or (p.person_id is not null and (
          p.person_id = any(st.host_ids)
          or p.person_id = any(st.operator_ids)
          or st.crew @> jsonb_build_array(jsonb_build_object('person_id', p.person_id))
        ))
      )
    on conflict do nothing
    returning subscription_id, shoot_id, offset_min
  )
  select jsonb_agg(jsonb_build_object('subscription_id', subscription_id, 'shoot_id', shoot_id, 'offset', offset_min))
  into v_items from due;

  if v_items is not null then
    perform public.call_send_push(jsonb_build_object('reminders', v_items));
  end if;
  delete from public.push_reminder_log where sent_at < now() - interval '14 days';
end $$;
revoke execute on function public.send_due_reminders() from public, anon, authenticated;

select cron.schedule('uruz-reminders', '* * * * *', 'select public.send_due_reminders()');
