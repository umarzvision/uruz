-- Anjom Migration 006: права на функции (по замечаниям Supabase Security Advisor)
-- Триггерные функции не должны вызываться через /rest/v1/rpc; хелперы RLS — недоступны анониму.

-- Триггерные функции: никому напрямую (триггеры работают и без права EXECUTE)
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.handle_user_invited() from public, anon, authenticated;
revoke execute on function public.guard_profile_update() from public, anon, authenticated;
revoke execute on function public.guard_shoot_write() from public, anon, authenticated;
revoke execute on function public.touch_updated_at() from public, anon, authenticated;

-- Хелперы для RLS: нужны вошедшим пользователям (политики вызываются от их имени), но не анониму
revoke execute on function public.current_user_role() from public, anon;
revoke execute on function public.is_team_member() from public, anon;
grant execute on function public.current_user_role() to authenticated;
grant execute on function public.is_team_member() to authenticated;

-- Фиксированный search_path
alter function public.touch_updated_at() set search_path = public;
