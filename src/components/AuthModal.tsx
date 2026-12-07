import { useState } from 'preact/hooks';
import { useApp } from '../lib/store';
import { BrandMark } from './BrandMark';
import { loginToEmail } from '../lib/teamAdmin';
import { LanguageFooter, useI18n } from '../lib/i18n';
import { Icon } from './Icons';

/** Переводит частые ошибки Supabase Auth на русский. */
export function translateAuthError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('invalid login credentials')) return 'Неверный email или пароль.';
  if (m.includes('email not confirmed')) return 'Почта ещё не подтверждена — откройте письмо-приглашение.';
  if (m.includes('signups not allowed') || m.includes('user not found') || m.includes('otp_disabled')) {
    return 'Такого пользователя нет в команде. Попросите админа пригласить вас.';
  }
  if (m.includes('rate limit') || m.includes('too many') || m.includes('security purposes')) {
    return 'Слишком много попыток. Подождите минуту и попробуйте снова.';
  }
  if (m.includes('failed to fetch') || m.includes('network')) return 'Нет связи с сервером. Проверьте интернет.';
  return message;
}

export function AuthScreen() {
  const { signInWithPassword, signInWithMagicLink } = useApp();
  const { t } = useI18n();
  const [mode, setMode] = useState<'password' | 'magic'>('password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [magicSent, setMagicSent] = useState(false);

  const handleSubmit = async (e: Event) => {
    e.preventDefault();
    setError('');
    setMagicSent(false);
    setLoading(true);
    try {
      if (mode === 'password') {
        const res = await signInWithPassword(loginToEmail(email), password);
        if (res.error) setError(t(translateAuthError(res.error)));
      } else {
        const res = await signInWithMagicLink(email);
        if (res.error) setError(t(translateAuthError(res.error)));
        else setMagicSent(true);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <main class="auth-page">
      <div class="auth-card">
        <div class="auth-brand">
          <BrandMark size={44} />
          <div>
            <h1 class="auth-title">
              uRuz<span class="brand-tagline"> — {t('план работы')}</span>
            </h1>
            <p class="auth-sub">{t('Командный планировщик съёмок')}</p>
          </div>
        </div>

        <div class="segmented" role="tablist" aria-label={t('Способ входа')}>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'password'}
            class={`seg-btn ${mode === 'password' ? 'is-active' : ''}`}
            onClick={() => {
              setMode('password');
              setError('');
            }}
          >
            {t('Логин и пароль')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'magic'}
            class={`seg-btn ${mode === 'magic' ? 'is-active' : ''}`}
            onClick={() => {
              setMode('magic');
              setError('');
            }}
          >
            {t('Ссылка на почту')}
          </button>
        </div>

        <form class="auth-form" onSubmit={handleSubmit}>
          <div class="field-box">
            <label for="auth-email">{mode === 'password' ? t('Логин или email') : 'Email'}</label>
            <input
              id="auth-email"
              name="email"
              type={mode === 'password' ? 'text' : 'email'}
              autoCapitalize="off"
              autoCorrect="off"
              autocomplete="username"
              spellcheck={false}
              enterKeyHint={mode === 'password' ? 'next' : 'done'}
              required
              value={email}
              onInput={(e) => setEmail((e.target as HTMLInputElement).value)}
              placeholder={mode === 'password' ? 'mahmadnazar' : 'name@umarz.tj'}
            />
          </div>

          {mode === 'password' && (
            <div class="field-box">
              <label for="auth-password">{t('Пароль')}</label>
              <div class="password-wrap">
                <input
                  id="auth-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autocomplete="current-password"
                  enterKeyHint="done"
                  required
                  value={password}
                  onInput={(e) => setPassword((e.target as HTMLInputElement).value)}
                  placeholder="••••••••"
                />
                <button
                  type="button"
                  class="btn btn-sm btn-ghost"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={t(showPassword ? 'Скрыть пароль' : 'Показать пароль')}
                >
                  {showPassword ? t('Скрыть') : t('Показать')}
                </button>
              </div>
            </div>
          )}

          {error && <p class="form-error" role="alert"><Icon name="warning" /> {error}</p>}
          {magicSent && (
            <p class="form-success" role="status">
              <Icon name="check" /> {t('Ссылка для входа отправлена на {email}. Откройте письмо на этом устройстве.', { email })}
            </p>
          )}

          <button type="submit" class="btn btn-primary btn-lg" disabled={loading}>
            {loading
              ? t('Вход…')
              : mode === 'password'
              ? t('Войти в команду')
              : t('Отправить ссылку')}
          </button>
        </form>

        <p class="auth-footnote">
          {t('Публичная регистрация отключена — доступ выдаёт администратор команды.')}
        </p>
      </div>
      <LanguageFooter />
    </main>
  );
}

export function PendingApprovalScreen() {
  const { currentProfile, signOut, refreshFromRemote } = useApp();
  const { t } = useI18n();
  return (
    <main class="auth-page">
      <div class="auth-card">
        <div class="auth-brand">
          <BrandMark size={44} />
          <div>
            <h1 class="auth-title">{t('Ожидает доступа')}</h1>
            <p class="auth-sub">{currentProfile?.email}</p>
          </div>
        </div>
        <p class="meta-muted">
          {t(
            'Аккаунт создан, но администратор команды ещё не выдал вам роль. Как только это произойдёт, расписание откроется автоматически.'
          )}
        </p>
        <div class="settings-row-actions">
          <button type="button" class="btn btn-primary" onClick={() => refreshFromRemote()}>
            {t('Проверить снова')}
          </button>
          <button type="button" class="btn btn-ghost" onClick={signOut}>
            {t('Выйти')}
          </button>
        </div>
      </div>
      <LanguageFooter />
    </main>
  );
}
