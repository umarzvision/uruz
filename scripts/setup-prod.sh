#!/usr/bin/env bash
set -euo pipefail

# Автоматический деплой uRuz в продакшен:
# 1. Авторизация в GitHub (gh) и пуш в umarzvision/uruz
# 2. Включение GitHub Pages (GitHub Actions)
# 3. Применение миграций Supabase и деплой Edge Functions (parse-summary, ics-feed)
# 4. Установка секретов и запуск деплоя на GitHub Pages

REPO="umarzvision/uruz"

echo "=== 1. Проверка GitHub CLI ==="
if ! command -v gh >/dev/null 2>&1; then
  echo "Устанавливаю GitHub CLI (gh) через Homebrew..."
  brew install gh
fi

if ! gh auth status >/dev/null 2>&1; then
  echo "Нужно войти в GitHub (аккаунт umarzvision):"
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
SB_CMD="npx -y supabase"
if command -v supabase >/dev/null 2>&1; then
  SB_CMD="supabase"
fi

if ! $SB_CMD projects list >/dev/null 2>&1; then
  echo "Войдите в Supabase в открывшемся окне:"
  $SB_CMD login
fi

read -r -p "Введите Supabase Project Ref (из URL проекта, например abcdefghijklmno): " SB_REF
read -r -p "Введите Supabase Project URL (https://....supabase.co): " SB_URL
read -r -p "Введите Supabase anon public key: " SB_ANON
read -r -s -p "Введите Anthropic Claude API key (sk-ant-... , Enter чтобы пропустить): " CLAUDE_KEY
echo ""

echo "Связываю проект с $SB_REF и применяю миграции..."
$SB_CMD link --project-ref "$SB_REF"
$SB_CMD db push --remote --include-all

if [ -n "$CLAUDE_KEY" ]; then
  $SB_CMD secrets set "ANTHROPIC_API_KEY=$CLAUDE_KEY"
fi

ICS_TOKEN=$(openssl rand -hex 20)
$SB_CMD secrets set "ICS_FEED_TOKEN=$ICS_TOKEN"

echo "Деплою Edge Functions (parse-summary, ics-feed)..."
$SB_CMD functions deploy parse-summary
$SB_CMD functions deploy ics-feed --no-verify-jwt

echo "=== 4. Секреты GitHub Actions и запуск деплоя ==="
gh secret set VITE_SUPABASE_URL --repo "$REPO" --body "$SB_URL"
gh secret set VITE_SUPABASE_ANON_KEY --repo "$REPO" --body "$SB_ANON"

gh workflow run deploy.yml --repo "$REPO"

echo ""
echo "✅ Готово! Сборка запущена в GitHub Actions:"
echo "   https://github.com/$REPO/actions"
echo "   После завершения сайт откроется по адресу: https://umarzvision.github.io/uruz/"
echo "   Ссылка на .ics-календарь: $SB_URL/functions/v1/ics-feed?token=$ICS_TOKEN"
