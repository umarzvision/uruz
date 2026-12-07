import { useEffect, useState } from 'preact/hooks';
import QRCode from 'qrcode';
import type { PersonEntity, Profile, UserRole } from '../types/domain';
import { useApp } from '../lib/store';
import { getSupabaseClient } from '../lib/supabase';
import { appUrl, suggestLogin, teamAdmin, type TeamAccount } from '../lib/teamAdmin';
import { Icon } from './Icons';
import { useI18n } from '../lib/i18n';

type Credential =
  | { kind: 'link'; name: string; link: string }
  | { kind: 'password'; name: string; login: string; password: string };

const ROLE_OPTIONS: Array<{ id: UserRole; label: string }> = [
  { id: 'operator', label: 'Оператор' },
  { id: 'author', label: 'Автор' },
  { id: 'ad_manager', label: 'Рекламный менеджер' },
  { id: 'admin', label: 'Админ' },
];

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Телефон/планшет: есть системное меню «Поделиться» с установленными мессенджерами. */
function hasMobileShare(): boolean {
  return typeof navigator.share === 'function' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

async function nativeShare(title: string, text: string): Promise<void> {
  try {
    await navigator.share({ title, text });
  } catch {
    // отменили — ничего страшного
  }
}

function telegramShareUrl(url: string, text: string): string {
  return `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
}

function whatsappShareUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

/** Результат: QR-код со ссылкой для входа или логин с паролем. Показывается один раз. */
export function CredentialCard({ cred, onClose }: { cred: Credential; onClose: () => void }) {
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (cred.kind !== 'link') return;
    QRCode.toDataURL(cred.link, { width: 560, margin: 1, errorCorrectionLevel: 'M' })
      .then(setQr)
      .catch(() => setQr(''));
  }, [cred]);

  const shareText =
    cred.kind === 'link'
      ? `uRuz — вход для ${cred.name}. Откройте ссылку на своём телефоне (действует 1 час, один раз):\n${cred.link}`
      : `uRuz — вход для ${cred.name}\nСайт: ${appUrl()}\nЛогин: ${cred.login}\nПароль: ${cred.password}`;
  // Telegram сам добавляет ссылку первой строкой, поэтому текст — без неё
  const tgUrl = cred.kind === 'link' ? cred.link : appUrl();
  const tgText =
    cred.kind === 'link'
      ? `uRuz — вход для ${cred.name}. Откройте ссылку на своём телефоне (действует 1 час, один раз).`
      : `uRuz — вход для ${cred.name}\nЛогин: ${cred.login}\nПароль: ${cred.password}`;

  return (
    <div class="cred-card" role="dialog" aria-label={`Вход для ${cred.name}`}>
      <div class="cred-head">
        <strong>Вход для {cred.name}</strong>
        <button type="button" class="attach-remove" onClick={onClose} aria-label="Закрыть">
          <Icon name="close" />
        </button>
      </div>

      {cred.kind === 'link' ? (
        <>
          {qr ? <img class="cred-qr" src={qr} alt="QR-код для входа" /> : <p class="meta-muted">Готовим QR-код…</p>}
          <p class="meta-muted cred-note">
            Пусть сотрудник наведёт камеру своего телефона на код и откроет ссылку — он сразу войдёт. Код
            одноразовый и действует 1 час. Телефон запомнит вход.
          </p>
        </>
      ) : (
        <>
          <div class="cred-pass">
            <div>
              <span class="meta-muted">Логин</span>
              <strong>{cred.login}</strong>
            </div>
            <div>
              <span class="meta-muted">Пароль</span>
              <strong>{cred.password}</strong>
            </div>
          </div>
          <p class="meta-muted cred-note">
            Пароль показывается только сейчас — передайте его сотруднику. Если забудет, нажмите «Новый пароль».
          </p>
        </>
      )}

      <div class="settings-row-actions">
        <a class="btn btn-sm btn-tg" href={telegramShareUrl(tgUrl, tgText)} target="_blank" rel="noopener noreferrer">
          <Icon name="telegram" /> Telegram
        </a>
        <a class="btn btn-sm btn-wa" href={whatsappShareUrl(shareText)} target="_blank" rel="noopener noreferrer">
          <Icon name="chat" /> WhatsApp
        </a>
        {hasMobileShare() && (
          <button type="button" class="btn btn-sm btn-secondary" onClick={() => nativeShare('Вход в uRuz', shareText)}>
            <Icon name="share" /> Ещё…
          </button>
        )}
        <button
          type="button"
          class="btn btn-sm btn-secondary"
          onClick={async () => {
            if (await copy(cred.kind === 'link' ? cred.link : shareText)) {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1600);
            }
          }}
        >
          {copied ? (
            <>
              <Icon name="check" /> Скопировано
            </>
          ) : (
            <>
              <Icon name="clipboard" /> Копировать
            </>
          )}
        </button>
      </div>
    </div>
  );
}

/** Добавить сотрудника в приложение без почты: по QR-коду или по логину и паролю. */
function isCrewRole(role: UserRole): boolean {
  return role === 'operator' || role === 'author' || role === 'member';
}

function personDraft(fullName: string, role: UserRole) {
  const operator = role === 'operator';
  return {
    full_name: fullName,
    role_label: operator ? 'Оператор' : 'Автор',
    phone: '',
    is_operator: operator,
    is_host: !operator,
  };
}

/** Есть аккаунт оператора/автора, но нет карточки в «Команде»: предложить привязать или создать. */
export function MissingPersonFix({ profile }: { profile: Profile }) {
  const { data, upsertPerson, updateMemberProfile } = useApp();
  const [busy, setBusy] = useState(false);
  if (profile.person_id || !isCrewRole(profile.role)) return null;
  const name = (profile.full_name || '').trim();
  if (!name) return null;

  const linked = new Set(data.profiles.map((p) => p.person_id).filter(Boolean));
  const first = name.split(/\s+/)[0].toLowerCase();
  const similar = data.people.find(
    (p) => !linked.has(p.id) && (p.full_name.toLowerCase() === name.toLowerCase() || p.full_name.split(/\s+/)[0].toLowerCase() === first)
  );

  const linkTo = async (personId: string, rename: boolean) => {
    setBusy(true);
    try {
      if (rename && similar) await upsertPerson({ ...similar, full_name: name });
      await updateMemberProfile(profile.id, { person_id: personId });
    } finally {
      setBusy(false);
    }
  };

  const create = async () => {
    setBusy(true);
    try {
      const created = await upsertPerson(personDraft(name, profile.role));
      await updateMemberProfile(profile.id, { person_id: created.id });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="missing-person">
      <span><Icon name="warning" /> Нет карточки в «Команде» — его нельзя поставить на задание.</span>
      <div class="settings-row-actions">
        {similar && (
          <button type="button" class="btn btn-sm btn-primary" disabled={busy} onClick={() => linkTo(similar.id, true)}>
            Это «{similar.full_name}» — объединить
          </button>
        )}
        <button type="button" class={`btn btn-sm ${similar ? 'btn-secondary' : 'btn-primary'}`} disabled={busy} onClick={create}>
          <Icon name="plus" /> Создать карточку
        </button>
      </div>
    </div>
  );
}

export function AddMemberCard({ onCreated }: { onCreated: () => void }) {
  const { data, refreshFromRemote, upsertPerson, deletePerson } = useApp();
  const linkedPersonIds = new Set(data.profiles.map((p) => p.person_id).filter(Boolean));
  const freePeople = data.people.filter((p) => !linkedPersonIds.has(p.id));

  const [personId, setPersonId] = useState<string>('');
  const [newName, setNewName] = useState('');
  const [role, setRole] = useState<UserRole>('operator');
  const [method, setMethod] = useState<'qr' | 'password'>('qr');
  const [login, setLogin] = useState('');
  const [loginTouched, setLoginTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [cred, setCred] = useState<Credential | null>(null);

  const person = data.people.find((p) => p.id === personId) ?? null;
  const fullName = person?.full_name ?? newName.trim();

  useEffect(() => {
    if (!loginTouched) setLogin(suggestLogin(fullName));
    if (person) setRole(person.is_operator && !person.is_host ? 'operator' : person.is_host && !person.is_operator ? 'author' : role);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullName]);

  const submit = async (e: Event) => {
    e.preventDefault();
    setError('');
    if (!fullName) {
      setError('Выберите сотрудника или впишите имя');
      return;
    }
    setBusy(true);
    // Оператору и автору сразу заводим карточку в «Команде» — чтобы его можно было ставить на задания
    let createdPerson: PersonEntity | null = null;
    try {
      if (!person && isCrewRole(role)) {
        createdPerson = await upsertPerson(personDraft(fullName, role));
      }
      const res = await teamAdmin.createMember({
        full_name: fullName,
        role,
        person_id: person?.id ?? createdPerson?.id ?? null,
        login,
        method,
      });
      setCred(
        method === 'qr' && res.link
          ? { kind: 'link', name: fullName, link: res.link }
          : { kind: 'password', name: fullName, login: res.login, password: res.password ?? '' }
      );
      setPersonId('');
      setNewName('');
      setLoginTouched(false);
      await refreshFromRemote();
      onCreated();
    } catch (err) {
      if (createdPerson) await deletePerson(createdPerson.id).catch(() => undefined);
      setError(err instanceof Error ? err.message : 'Не удалось добавить');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="settings-card team-add-card">
      <h3 class="entity-section-title"><Icon name="plus" /> Добавить сотрудника в приложение</h3>
      <p class="meta-muted">Без почты: сотрудник входит по QR-коду или по простому логину и паролю.</p>

      {cred && <CredentialCard cred={cred} onClose={() => setCred(null)} />}

      <form class="team-add-form" onSubmit={submit}>
        <div class="field-box">
          <label for="ta-person">Сотрудник</label>
          <select
            id="ta-person"
            value={personId}
            onChange={(e) => setPersonId((e.target as HTMLSelectElement).value)}
          >
            <option value="">— Новый человек (впишите имя ниже) —</option>
            {freePeople.length > 0 && (
              <optgroup label="Из справочника «Команда» — ещё без входа">
                {freePeople.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name} ({p.role_label})
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          {freePeople.length > 0 && (
            <span class="meta-muted field-hint">
              В списке — имена из «Справочники → Команда», у которых ещё нет входа. Лишние тестовые имена удалите там.
            </span>
          )}
        </div>
        {!personId && (
          <div class="field-box">
            <label for="ta-name">Имя и фамилия</label>
            <input
              id="ta-name"
              type="text"
              value={newName}
              onInput={(e) => setNewName((e.target as HTMLInputElement).value)}
              placeholder="Махмадназар Шарипов"
            />
          </div>
        )}
        <div class="form-grid-2">
          <div class="field-box">
            <label for="ta-role">Роль</label>
            <select id="ta-role" value={role} onChange={(e) => setRole((e.target as HTMLSelectElement).value as UserRole)}>
              {ROLE_OPTIONS.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>
          <div class="field-box">
            <label for="ta-login">Логин (латиницей)</label>
            <input
              id="ta-login"
              type="text"
              autoCapitalize="off"
              autoCorrect="off"
              spellcheck={false}
              value={login}
              onInput={(e) => {
                setLoginTouched(true);
                setLogin((e.target as HTMLInputElement).value.toLowerCase().replace(/[^a-z0-9._-]/g, ''));
              }}
              placeholder="mahmadnazar"
            />
          </div>
        </div>

        <div class="segmented" role="radiogroup" aria-label="Способ входа">
          <button
            type="button"
            class={`seg-btn ${method === 'qr' ? 'is-active' : ''}`}
            aria-pressed={method === 'qr'}
            onClick={() => setMethod('qr')}
          >
            <Icon name="smartphone" /> QR-код
          </button>
          <button
            type="button"
            class={`seg-btn ${method === 'password' ? 'is-active' : ''}`}
            aria-pressed={method === 'password'}
            onClick={() => setMethod('password')}
          >
            <Icon name="key" /> Логин и пароль
          </button>
        </div>

        {error && <p class="form-error"><Icon name="warning" /> {error}</p>}
        <button type="submit" class="btn btn-primary" disabled={busy || !fullName || login.length < 3}>
          {busy ? 'Создаём…' : method === 'qr' ? 'Создать и показать QR-код' : 'Создать и показать пароль'}
        </button>
      </form>
    </div>
  );
}

/** Кнопки доступа в строке сотрудника: QR-вход, новый пароль, отключить/включить. */
export function MemberAccessActions({
  profile,
  account,
  onChanged,
}: {
  profile: Profile;
  account: TeamAccount | undefined;
  onChanged: () => void;
}) {
  const { currentProfile } = useApp();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [cred, setCred] = useState<Credential | null>(null);
  const name = profile.full_name || profile.email;
  const isSelf = profile.id === currentProfile?.id;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="member-access">
      <div class="member-access-meta">
        {account?.method === 'email' && <span class="access-badge"><Icon name="mail" /> почта</span>}
        {account?.method === 'qr' && <span class="access-badge"><Icon name="smartphone" /> QR · {account.login}</span>}
        {account?.method === 'password' && <span class="access-badge"><Icon name="key" /> логин: {account.login}</span>}
        {account?.disabled && <span class="access-badge is-off"><Icon name="blocked" /> доступ отключён</span>}
        {account?.last_sign_in_at && (
          <span class="meta-muted">
            вход:{' '}
            {new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', timeZone: 'Asia/Dushanbe' }).format(
              new Date(account.last_sign_in_at)
            )}
          </span>
        )}
      </div>
      {!isSelf && (
        <div class="settings-row-actions">
          <button
            type="button"
            class="btn btn-sm btn-secondary"
            disabled={busy || account?.disabled}
            onClick={() =>
              run(async () => {
                const res = await teamAdmin.loginLink(profile.id);
                setCred({ kind: 'link', name, link: res.link });
              })
            }
          >
            <Icon name="smartphone" /> QR-вход
          </button>
          <button
            type="button"
            class="btn btn-sm btn-secondary"
            disabled={busy || account?.disabled}
            onClick={() =>
              run(async () => {
                if (!window.confirm(`Выдать новый пароль для «${name}»? Старый перестанет работать.`)) return;
                const res = await teamAdmin.resetPassword(profile.id);
                setCred({ kind: 'password', name, login: res.login, password: res.password });
              })
            }
          >
            <Icon name="key" /> Новый пароль
          </button>
          <button
            type="button"
            class={`btn btn-sm ${account?.disabled ? 'btn-secondary' : 'btn-danger-ghost'}`}
            disabled={busy || !account}
            onClick={() =>
              run(async () => {
                const off = !account?.disabled;
                if (off && !window.confirm(`Отключить доступ для «${name}»? Его можно будет вернуть.`)) return;
                await teamAdmin.setDisabled(profile.id, off);
                onChanged();
              })
            }
          >
            {account?.disabled ? 'Включить доступ' : 'Отключить'}
          </button>
        </div>
      )}
      {error && <p class="inline-warn">{error}</p>}
      {cred && <CredentialCard cred={cred} onClose={() => setCred(null)} />}
    </div>
  );
}

/** Загружает сведения о способах входа (только для админа). */
export function useTeamAccounts(enabled: boolean) {
  const [accounts, setAccounts] = useState<TeamAccount[]>([]);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    teamAdmin
      .list()
      .then((r) => {
        setAccounts(r.users);
        setError('');
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Не удалось загрузить'));
  }, [enabled, tick]);
  return { accounts, error, reload: () => setTick((n) => n + 1) };
}

/** Смена своего пароля. */
export function ChangePasswordCard() {
  const [open, setOpen] = useState(false);
  const [p1, setP1] = useState('');
  const [p2, setP2] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const { t } = useI18n();

  const submit = async (e: Event) => {
    e.preventDefault();
    setMsg(null);
    if (p1.length < 8 || !/[a-zа-яё]/i.test(p1) || !/\d/.test(p1)) {
      setMsg({ ok: false, text: 'Пароль — минимум 8 символов, буквы и цифры.' });
      return;
    }
    if (p1 !== p2) {
      setMsg({ ok: false, text: 'Пароли не совпадают.' });
      return;
    }
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: p1 });
    setBusy(false);
    if (error) {
      setMsg({
        ok: false,
        text: /same|different/i.test(error.message)
          ? 'Новый пароль совпадает со старым.'
          : /weak|characters|length/i.test(error.message)
          ? 'Пароль слишком простой: минимум 8 символов, буквы и цифры.'
          : error.message,
      });
      return;
    }
    setP1('');
    setP2('');
    setMsg({ ok: true, text: 'Пароль изменён. Входите с новым паролем.' });
  };

  if (!open) {
    return (
      <button type="button" class="btn btn-sm btn-secondary" onClick={() => setOpen(true)}>
        <Icon name="lock" /> {t('Сменить пароль')}
      </button>
    );
  }

  return (
    <form class="change-pass" onSubmit={submit}>
      <div class="form-grid-2">
        <div class="field-box">
          <label for="cp-1">{t('Новый пароль')}</label>
          <input
            id="cp-1"
            type={show ? 'text' : 'password'}
            autoComplete="new-password"
            value={p1}
            onInput={(e) => setP1((e.target as HTMLInputElement).value)}
          />
        </div>
        <div class="field-box">
          <label for="cp-2">{t('Повторите')}</label>
          <input
            id="cp-2"
            type={show ? 'text' : 'password'}
            autoComplete="new-password"
            value={p2}
            onInput={(e) => setP2((e.target as HTMLInputElement).value)}
          />
        </div>
      </div>
      <label class="checklist-item">
        <input type="checkbox" checked={show} onChange={(e) => setShow((e.target as HTMLInputElement).checked)} />
        <span>{t('Показать пароль')}</span>
      </label>
      {msg && <p class={msg.ok ? 'form-success' : 'form-error'}>{t(msg.text)}</p>}
      <div class="settings-row-actions">
        <button type="submit" class="btn btn-sm btn-primary" disabled={busy}>
          {t(busy ? 'Сохраняем…' : 'Сохранить пароль')}
        </button>
        <button type="button" class="btn btn-sm btn-ghost" onClick={() => setOpen(false)}>
          {t('Отмена')}
        </button>
      </div>
    </form>
  );
}
