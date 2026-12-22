import type { ComponentChildren } from 'preact';
import type { PersonEntity, Shoot } from '../types/domain';
import { buildMapUrl } from '../lib/maps';
import { buildTelHref } from '../lib/phone';
import { getStatusMeta, resolveShootEntities } from '../lib/shootFormatters';
import { useApp } from '../lib/store';
import { isAttendStatus } from '../lib/upcoming';
import { countdownLabel, formatDayDate, shootLanguageLabel, statusLabel, useI18n } from '../lib/i18n';
import { AttachmentList } from './Attachments';
import { PersonAvatar } from './PersonAvatar';
import { CameraIcon, ClipIcon, Icon, MicIcon, type IconName } from './Icons';

interface TaskCardProps {
  shoot: Shoot;
  /** Чья это карточка: у оператора первой идёт плашка оператора, у автора — автора */
  kind: 'operator' | 'author' | 'admin';
  /** Нажатие на карточку. Без него это уже открытая съёмка: ниже адреса видны ещё язык, группа и примечание */
  onOpen?: (shoot: Shoot) => void;
  /** Нажатие на оператора или автора (его телефон и съёмки) */
  onOpenPerson?: (personId: string) => void;
  /** Перевод содержимого (тема, формат, ориентир) — по умолчанию без перевода */
  tr?: (text: string) => string;
  /** Нижняя часть: кнопка «Получил» у сотрудника, отметки у админа */
  children?: ComponentChildren;
}

function timeRange(s: Shoot, fallback: string): string {
  if (!s.time_start) return fallback;
  return s.time_end ? `${s.time_start}–${s.time_end}` : s.time_start;
}

/** Этап съёмки плашкой — только показать: меняет его админ. */
export function StagePill({ status }: { status: Shoot['status'] }) {
  const { lang } = useI18n();
  return (
    <span class={`countdown-pill stage-pill ${status === 'cancelled' ? 'is-cancelled' : ''}`}>
      <span class="status-dot" style={{ backgroundColor: getStatusMeta(status).color }} />
      {statusLabel(status, lang)}
    </span>
  );
}

/** Строка «иконка + текст» под темой: адрес, язык, группа, примечание. */
function Fact({ icon, children }: { icon: IconName; children: ComponentChildren }) {
  return (
    <span class="crew-address">
      <span class="crew-address-icon">
        <Icon name={icon} size={20} />
      </span>
      <span>{children}</span>
    </span>
  );
}

/** Карточка задания — одна для админа, оператора и автора, на главной и в открытой съёмке. */
export function TaskCard({ shoot, kind, onOpen, onOpenPerson, tr = (x) => x, children }: TaskCardProps) {
  const { data, now, mapProvider, currentProfile } = useApp();
  const { lang, t } = useI18n();
  const myPersonId = currentProfile?.person_id ?? null;
  const r = resolveShootEntities(shoot, data);
  const cd = countdownLabel(shoot.date, shoot.time_start, now, lang);
  // Черновик, отменённая, отснятая: вместо обратного отсчёта — этап
  const attend = isAttendStatus(shoot.status);
  const live = cd.isLive && attend;
  const telHref = r.contact?.phone ? buildTelHref(r.contact.phone) : '';
  const mapHref = shoot.address ? buildMapUrl(shoot.address, shoot.landmark, mapProvider) : '';
  const order: Array<'operator' | 'author'> = kind === 'author' ? ['author', 'operator'] : ['operator', 'author'];

  const people = (ids: string[]) =>
    ids.map((id) => data.people.find((p) => p.id === id)).filter((p): p is PersonEntity => Boolean(p));

  const renderTile = (role: 'operator' | 'author', ids: string[]) => {
    const list = people(ids);
    return (
      <div key={role} class="bento bento--person">
        <span class="bento-label">
          {role === 'operator' ? <CameraIcon /> : <MicIcon />}
          {t(role === 'operator' ? 'Оператор' : 'Автор')}
        </span>
        {list.length === 0 ? (
          <span class="crew-name-missing">{t('не назначен')}</span>
        ) : (
          list.map((p) => {
            const inner = (
              <>
                <PersonAvatar person={p} size={list.length > 1 ? 34 : 40} />
                <span class="bento-person-text">
                  <span class="bento-person-name">{p.full_name}</span>
                  {p.id === myPersonId && <span class="crew-me-badge">{t('Вы')}</span>}
                </span>
              </>
            );
            return onOpenPerson ? (
              <button key={p.id} type="button" class="bento-person bento-person--btn" onClick={() => onOpenPerson(p.id)}>
                {inner}
              </button>
            ) : (
              <div key={p.id} class="bento-person">
                {inner}
              </div>
            );
          })
        )}
      </div>
    );
  };

  return (
            <article
              class={`crew-card ${live ? 'is-soon' : ''} ${onOpen ? '' : 'is-open'} ${
                shoot.status === 'cancelled' ? 'is-cancelled' : ''
              }`}
              aria-label={tr(shoot.topic)}
              {...(onOpen && {
                role: 'button',
                tabIndex: 0,
                onClick: () => onOpen(shoot),
                onKeyDown: (e: KeyboardEvent) => {
                  if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    onOpen(shoot);
                  }
                },
              })}
            >
              {/* 1. Когда — дата слева, отсчёт справа на одном уровне, ниже крупное время */}
              <div class="bento bento--when">
                <div class="bento-when-top">
                  <span class="crew-date">{formatDayDate(shoot.date, lang)}</span>
                  {attend ? (
                    <span class={`countdown-pill ${live ? 'is-live' : ''}`}>{cd.label}</span>
                  ) : (
                    <StagePill status={shoot.status} />
                  )}
                </div>
                <div class={`crew-time ${shoot.time_end ? 'is-range' : ''}`}>
                  {timeRange(shoot, t('Время уточняется'))}
                </div>
              </div>

              {/* 2. С кем — оператор и автор, две равные плитки */}
              <div class="bento-grid-2">
                {order.map((role) =>
                  renderTile(role, role === 'operator' ? shoot.operator_ids ?? [] : shoot.host_ids)
                )}
              </div>

              {/* 3. Формат, тема и адрес */}
              <div class="bento bento--topic">
                {r.format && <span class="bento-format">{tr(r.format.name)}</span>}
                <span class="bento-topic-text">{tr(shoot.topic)}</span>
                {r.client && <span class="crew-client">{r.client.name}</span>}
                {shoot.address && (
                  <Fact icon="pin">
                    <strong>{shoot.address}</strong>
                    {shoot.landmark && (
                      <span class="crew-landmark">
                        ({t('ориентир')}: {tr(shoot.landmark)})
                      </span>
                    )}
                  </Fact>
                )}
                {!onOpen && shoot.language && (
                  <Fact icon="speaker">
                    {t('Язык')}: <strong>{shootLanguageLabel(shoot.language, lang)}</strong>
                  </Fact>
                )}
                {!onOpen && shoot.crew.length > 0 && (
                  <Fact icon="users">{shoot.crew.map((c) => `${c.role}: ${c.name}`).join(' · ')}</Fact>
                )}
                {!onOpen && shoot.notes.trim() && (
                  <Fact icon="chat">
                    <span class="crew-note">{tr(shoot.notes.trim())}</span>
                  </Fact>
                )}
              </div>

              {/* 4. Действия: позвонить и адрес */}
              {(telHref || mapHref) && (
                <div
                  class={`bento-grid-2 ${telHref && mapHref ? '' : 'is-single'}`}
                  onClick={(e) => e.stopPropagation()}
                >
                  {telHref && (
                    <a href={telHref} class="bento bento--action">
                      <span class="bento-action-icon" aria-hidden="true">
                        <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" />
                        </svg>
                      </span>
                      <span class="bento-action-body">
                        <span class="bento-action-title">{r.contact?.name || t('Позвонить')}</span>
                      </span>
                    </a>
                  )}
                  {mapHref && (
                    <a href={mapHref} target="_blank" rel="noopener noreferrer" class="bento bento--action">
                      <span class="bento-action-icon" aria-hidden="true">
                        <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <path d="M9 4 3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5z" />
                          <path d="M9 4v13.5M15 6.5V20" />
                        </svg>
                      </span>
                      <span class="bento-action-body">
                        <span class="bento-action-title">{t('Адрес')}</span>
                      </span>
                    </a>
                  )}
                </div>
              )}

              {shoot.attachments.length > 0 && (
                <div class="bento bento--files" onClick={(e) => e.stopPropagation()}>
                  <span class="bento-label">
                    <ClipIcon />
                    {t('Материалы от заказчика')}
                  </span>
                  <AttachmentList attachments={shoot.attachments} compact />
                </div>
              )}

              {children}
            </article>
  );
}
