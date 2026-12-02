-- Anjom Migration 008: подтверждение «получил задание» + фото сотрудников
-- Безопасно запускать повторно.

-- 1. Подтверждения: { "<person_id>": "<время>" }
alter table public.shoots add column if not exists acknowledgements jsonb not null default '{}'::jsonb;

-- 2. Фото сотрудника (путь в бакете avatars)
alter table public.people add column if not exists photo_path text not null default '';

-- 3. Оператор/автор больше не меняет этап съёмки (чтобы случайным нажатием не «потерять» задание).
--    Он может только подтвердить получение (свою отметку, один раз), отметить чек-лист и написать примечание.
create or replace function public.guard_shoot_write()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r text := public.current_user_role();
  ck jsonb;
  n text;
  ack jsonb;
  my_pid text;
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
    if new.status is distinct from old.status then
      raise exception 'Этап съёмки меняет админ' using errcode = '42501';
    end if;
    ck := new.checklist;
    n := new.notes;
    ack := coalesce(old.acknowledgements, '{}'::jsonb);
    select person_id::text into my_pid from public.profiles where id = auth.uid();
    if my_pid is not null
       and coalesce(new.acknowledgements, '{}'::jsonb) ? my_pid
       and not ack ? my_pid then
      ack := ack || jsonb_build_object(my_pid, to_jsonb(now()));
    end if;
    new := old;
    new.checklist := ck;
    new.notes := n;
    new.acknowledgements := ack;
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

revoke execute on function public.guard_shoot_write() from public, anon, authenticated;

-- 4. Бакет фото сотрудников (приватный, до 5 МБ, только картинки)
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('avatars', 'avatars', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do update set public = false, file_size_limit = 5242880,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

    drop policy if exists "avatars_read_team" on storage.objects;
    create policy "avatars_read_team" on storage.objects for select to authenticated
      using (bucket_id = 'avatars' and public.is_team_member());

    drop policy if exists "avatars_write" on storage.objects;
    create policy "avatars_write" on storage.objects for insert to authenticated
      with check (bucket_id = 'avatars' and public.current_user_role() in ('admin', 'ad_manager', 'manager'));

    drop policy if exists "avatars_delete" on storage.objects;
    create policy "avatars_delete" on storage.objects for delete to authenticated
      using (bucket_id = 'avatars' and public.current_user_role() in ('admin', 'ad_manager', 'manager'));
  end if;
end $$;
