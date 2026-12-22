import { useState } from 'preact/hooks';
import type { Shoot } from '../types/domain';
import { useI18n } from './i18n';
import { buildShootIcs, downloadTextFile, formatShareSummary, resolveShootEntities } from './shootFormatters';
import { triggerHaptic, useApp } from './store';

/** Действия с открытой съёмкой — общие для карточки админа и карточки оператора/автора. */
export function useShootActions(shoot: Shoot | null) {
  const { data, updateShoot } = useApp();
  const { t } = useI18n();
  const [toast, setToast] = useState('');

  const flashToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2200);
  };

  const copyText = async (text: string, msg: string) => {
    try {
      await navigator.clipboard.writeText(text);
      triggerHaptic(8);
      flashToast(msg);
    } catch {
      flashToast(t('Не удалось скопировать'));
    }
  };

  const shareSummary = async () => {
    if (!shoot) return;
    const summaryText = formatShareSummary(resolveShootEntities(shoot, data));
    if (navigator.share) {
      try {
        await navigator.share({ title: shoot.topic, text: summaryText });
        return;
      } catch {
        // fallback to clipboard
      }
    }
    await copyText(summaryText, t('Саммари скопировано'));
  };

  const exportIcs = () => {
    if (!shoot) return;
    downloadTextFile(`shoot-${shoot.date || 'uruz'}.ics`, buildShootIcs(resolveShootEntities(shoot, data)));
    flashToast(t('Файл .ics скачан'));
  };

  const toggleCheckItem = async (itemId: string) => {
    if (!shoot) return;
    const checklist = shoot.checklist.map((item) => (item.id === itemId ? { ...item, done: !item.done } : item));
    await updateShoot(shoot.id, { checklist }, 'checklist_updated');
  };

  const addCheckItem = async (text: string) => {
    if (!shoot || !text.trim()) return;
    const checklist = [...shoot.checklist, { id: `chk-${Date.now()}`, text: text.trim(), done: false }];
    await updateShoot(shoot.id, { checklist }, 'checklist_updated');
  };

  const saveNotes = async (notes: string) => {
    if (!shoot || notes === shoot.notes) return;
    await updateShoot(shoot.id, { notes }, 'notes_updated');
  };

  return { toast, flashToast, copyText, shareSummary, exportIcs, toggleCheckItem, addCheckItem, saveNotes };
}
