import { useState } from 'preact/hooks';
import { useApp } from '../lib/store';
import { BrandMark } from './BrandMark';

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
        const res = await signInWithPassword(email, password);
        if (res.error) setError(translateAuthError(res.error));
      } else {
        const res = await signInWithMagicLink(email);
        if (res.error) setError(translateAuthError(res.error));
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
            <h1 class="auth-title">Anjom</h1>
            <p class="auth-sub">Командный планировщик съёмок</p>
          </div>
        </div>

        <div class="segmented" role="tablist" aria-label="Способ входа">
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
            Логин и пароль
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
            Ссылка на почту
          </button>
        </div>

        <form class="auth-form" onSubmit={handleSubmit}>
          <div class="field-box">
            <label for="auth-email">Email</label>
            <input
              id="auth-email"
              name="email"
              type="email"
              autocomplete="username"
              spellcheck={false}
              enterKeyHint={mode === 'password' ? 'next' : 'done'}
              required
              value={email}
              onInput={(e) => setEmail((e.target as HTMLInputElement).value)}
              placeholder="name@ustokhona.tj"
            />
          </div>

          {mode === 'password' && (
            <div class="field-box">
              <label for="auth-password">Пароль</label>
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
                  aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
                >
                  {showPassword ? 'Скрыть' : 'Показать'}
                </button>
              </div>
            </div>
          )}

          {error && <p class="form-error" role="alert">❌ {error}</p>}
          {magicSent && (
            <p class="form-success" role="status">
              ✓ Ссылка для входа отправлена на {email}. Откройте письмо на этом устройстве.
            </p>
          )}

          <button type="submit" class="btn btn-primary btn-lg" disabled={loading}>
            {loading
              ? 'Входим…'
              : mode === 'password'
              ? 'Войти в команду'
              : 'Отправить ссылку'}
          </button>
        </form>

        <p class="auth-footnote">
          Публичная регистрация отключена — доступ выдаёт администратор команды.
        </p>
      </div>
    </main>
  );
}

export function PendingApprovalScreen() {
  const { currentProfile, signOut, refreshFromRemote } = useApp();
  return (
    <main class="auth-page">
      <div class="auth-card">
        <div class="auth-brand">
          <BrandMark size={44} />
          <div>
            <h1 class="auth-title">Ожидает доступа</h1>
            <p class="auth-sub">{currentProfile?.email}</p>
          </div>
        </div>
        <p class="meta-muted">
          Аккаунт создан, но администратор команды ещё не выдал вам роль. Как только это произойдёт,
          расписание откроется автоматически.
        </p>
        <div class="settings-row-actions">
          <button type="button" class="btn btn-primary" onClick={() => refreshFromRemote()}>
            Проверить снова
          </button>
          <button type="button" class="btn btn-ghost" onClick={signOut}>
            Выйти
          </button>
        </div>
      </div>
    </main>
  );
}
