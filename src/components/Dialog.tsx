import type { ComponentChildren } from 'preact';
import { useCallback, useEffect, useId, useRef } from 'preact/hooks';
import { Icon } from './Icons';
import { useI18n } from '../lib/i18n';

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  /** card — только сама карточка и крестик над ней; заголовок остаётся для программ чтения с экрана */
  variant?: 'modal' | 'sheet' | 'card';
  children: ComponentChildren;
}

let supportsDisplayTransition: boolean | undefined;
function canTransitionDisplay(): boolean {
  if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
  if (typeof window === 'undefined' || !window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = 'none';
  supportsDisplayTransition = getComputedStyle(probe).display === 'block';
  probe.remove();
  return supportsDisplayTransition;
}

function supportsTopLayerExit(): boolean {
  return typeof window !== 'undefined' && Boolean(window.CSS?.supports?.('overlay', 'auto')) && canTransitionDisplay();
}

export function Dialog({ open, onClose, title, subtitle, variant = 'modal', children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const { t } = useI18n();

  const closeAnimated = useCallback(async () => {
    const dialog = ref.current;
    if (!dialog || !dialog.open) return;
    if (!supportsTopLayerExit()) {
      dialog.setAttribute('data-closing', '');
      const animations = dialog.getAnimations?.({ subtree: true }) ?? [];
      if (animations.length > 0) {
        await Promise.race([
          Promise.allSettled(animations.map((a) => a.finished)),
          new Promise((r) => setTimeout(r, 260)),
        ]);
      }
      if (!dialog.hasAttribute('data-closing')) return;
      dialog.removeAttribute('data-closing');
    }
    if (dialog.open) dialog.close();
  }, []);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.removeAttribute('data-closing');
      dialog.showModal();
      // Иначе iPhone сразу обводит крестик синей рамкой
      if (variant === 'card') dialog.focus();
    } else if (!open && dialog.open) {
      closeAnimated();
    }
  }, [open, closeAnimated, variant]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;

    const handleCancel = (event: Event) => {
      event.preventDefault();
      closeAnimated();
    };

    const handleBackdropClick = (event: MouseEvent) => {
      if ('closedBy' in HTMLDialogElement.prototype) return;
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) {
        closeAnimated();
      }
    };

    dialog.addEventListener('cancel', handleCancel);
    dialog.addEventListener('click', handleBackdropClick);
    return () => {
      dialog.removeEventListener('cancel', handleCancel);
      dialog.removeEventListener('click', handleBackdropClick);
    };
  }, [closeAnimated]);

  if (!open) return null;

  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      class={`anjom-dialog ${variant === 'modal' ? '' : `anjom-dialog--${variant}`}`}
      aria-labelledby={titleId}
      onClose={onClose}
      closedby="any"
    >
      <div class="dialog-surface">
        <header class="dialog-header">
          <div class="dialog-title-wrap">
            <h2 id={titleId} class={variant === 'card' ? 'visually-hidden' : 'dialog-title'}>
              {title}
            </h2>
            {subtitle && <p class="dialog-subtitle">{subtitle}</p>}
          </div>
          <button
            type="button"
            class="icon-btn"
            onClick={closeAnimated}
            aria-label={t('Закрыть')}
          >
            <Icon name="close" />
          </button>
        </header>
        <div class="dialog-body">{children}</div>
      </div>
    </dialog>
  );
}
