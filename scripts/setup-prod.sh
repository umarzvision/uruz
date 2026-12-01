#!/usr/bin/env bash
set -euo pipefail

# Автоматический деплой Anjom в продакшен:
# 1. Авторизация в GitHub (gh) и пуш в ustokhona/anjom
# 2. Включение GitHub Pages (GitHub Actions)
# 3. Применение миграций Supabase и деплой Edge Functions (parse-summary, ics-feed)
# 4. Установка секретов и запуск деплоя на GitHub Pages

REPO="ustokhona/anjom"

echo "=== 1. Проверка GitHub CLI ==="
if ! command -v gh >/dev/null 2>&1; then
  echo "Устанавливаю GitHub CLI (gh) через Homebrew..."
  brew install gh
fi

if ! gh auth status >/dev/null 2>&1; then
  echo "Нужно войти в GitHub (аккаунт ustokhona):"
  gh auth login --web -p https
fi

echo "=== 2. Репозиторий $REPO и GitHub Pages ==="
if ! gh repo view "$REPO" >/dev/null 2>&1; then
  read -r -p "Репозиторий $REPO не найден. Сделать его публичным (бесплатный GitHub Pages) или приватным (нужен Pro)? [public/private, по умолчанию public]: " VIS
  VIS_FLAG="--public"
  if [ "${VIS:-public}" = "private" ]; then
    VIS_FLAG="--private"
  fi
  echo "Создаю репозиторий $REPO ($VIS_FLAG)..."
  gh repo create "$REPO" "$VIS_FLAG"
fi
git remote set-url origin "https://github.com/$REPO.git" 2>/dev/null || git remote add origin "https://github.com/$REPO.git"
git push -u origin main

echo "Включаю GitHub Pages (Source: GitHub Actions)..."
gh api -X POST "repos/$REPO/pages" -f build_type=workflow >/dev/null 2>&1 || \
  gh api -X PUT "repos/$REPO/pages" -f build_type=workflow >/dev/null 2>&1 || true

echo ""
echo "=== 3. Настройка Supabase ==="
if ! command -v supabase >/dev/null 2>&1; then
  echo "Устанавливаю Supabase CLI через Homebrew..."
  brew install supabase/tap/supabase
fi

if ! supabase projects list >/dev/null 2>&1; then
  echo "Войдите в Supabase в открывшемся окне:"
  supabase login
fi

read -r -p "Введите Supabase Project Ref (из URL проекта, например abcdefghijklmno): " SB_REF
read -r -p "Введите Supabase Project URL (https://....supabase.co): " SB_URL
read -r -p "Введите Supabase anon public key: " SB_ANON
read -r -s -p "Введите Anthropic Claude API key (sk-ant-... , Enter чтобы пропустить): " CLAUDE_KEY
echo ""

echo "Связываю проект с $SB_REF и применяю миграции..."
supabase link --project-ref "$SB_REF"
supabase db push

if [ -n "$CLAUDE_KEY" ]; then
  supabase secrets set "ANTHROPIC_API_KEY=$CLAUDE_KEY"
fi

ICS_TOKEN=$(openssl rand -hex 20)
supabase secrets set "ICS_FEED_TOKEN=$ICS_TOKEN"

echo "Деплою Edge Functions (parse-summary, ics-feed)..."
supabase functions deploy parse-summary
supabase functions deploy ics-feed

echo "=== 4. Секреты GitHub Actions и запуск деплоя ==="
gh secret set VITE_SUPABASE_URL --repo "$REPO" --body "$SB_URL"
gh secret set VITE_SUPABASE_ANON_KEY --repo "$REPO" --body "$SB_ANON"

gh workflow run deploy.yml --repo "$REPO"

echo ""
echo "✅ Готово! Сборка запущена в GitHub Actions:"
echo "   https://github.com/$REPO/actions"
echo "   После завершения сайт откроется по адресу: https://ustokhona.github.io/anjom/"
echo "   Ссылка на .ics-календарь: $SB_URL/functions/v1/ics-feed?token=$ICS_TOKEN"
