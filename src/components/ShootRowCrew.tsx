import type { ShootResolved } from '../lib/shootFormatters';
import { Icon } from './Icons';

/** Только имя (первое слово): в строке списка мало места, полное ФИО — внутри карточки. */
function firstNames(people: { full_name: string }[]): string {
  return people
    .map((p) => (p.full_name || '').trim().split(/\s+/)[0])
    .filter(Boolean)
    .join(', ');
}

/** Строка «камера Имя · микрофон Имя» для компактных списков съёмок. */
export function ShootRowCrew({ resolved }: { resolved: ShootResolved }) {
  const ops = firstNames(resolved.operators);
  const hosts = firstNames(resolved.hosts);
  if (!ops && !hosts) return null;
  return (
    <div class="shoot-row-crew">
      {ops && (
        <span class="shoot-row-person" title="Оператор">
          <Icon name="camera" size={13} />
          <span>{ops}</span>
        </span>
      )}
      {hosts && (
        <span class="shoot-row-person" title="Автор">
          <Icon name="mic" size={13} />
          <span>{hosts}</span>
        </span>
      )}
    </div>
  );
}
