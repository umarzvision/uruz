import type { Shoot } from '../types/domain';
import { useI18n } from '../lib/i18n';
import { triggerHaptic, useApp } from '../lib/store';
import { isActualShoot, isAssignedTo } from '../lib/upcoming';
import { Icon } from './Icons';

const TIME = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Dushanbe', hour: '2-digit', minute: '2-digit' });

/**
 * «Получил, ознакомился» — на своей предстоящей съёмке.
 * Подтверждение даётся один раз, без возможности случайно «сбросить» задание.
 */
export function CrewAck({ shoot }: { shoot: Shoot }) {
  const { currentProfile, acknowledgeShoot, now } = useApp();
  const { t } = useI18n();
  const me = currentProfile?.person_id;
  if (!me || !isAssignedTo(shoot, me) || !isActualShoot(shoot, now)) return null;

  const at = shoot.acknowledgements?.[me];
  if (at) {
    return (
      <div class="crew-ack is-done" role="status">
        <Icon name="check" /> {t('Вы подтвердили')} · {TIME.format(new Date(at))}
      </div>
    );
  }
  return (
    <button
      type="button"
      class="btn btn-primary crew-ack"
      onClick={async (e) => {
        e.stopPropagation();
        triggerHaptic(12);
        await acknowledgeShoot(shoot.id);
      }}
    >
      <Icon name="check" /> {t('Получил, ознакомился')}
    </button>
  );
}
