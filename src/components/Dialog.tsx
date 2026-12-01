import type { ComponentChildren } from 'preact';
import { useEffect, useId, useRef } from 'preact/hooks';

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  variant?: 'modal' | 'sheet';
  children: ComponentChildren;
}

export function Dialog({ open, onClose, title, subtitle, variant = 'modal', children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Fallback light-dismiss for browsers without <dialog closedby="any"> (e.g. Safari)
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;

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
        dialog.close();
      }
    };

    dialog.addEventListener('click', handleBackdropClick);
    return () => dialog.removeEventListener('click', handleBackdropClick);
  }, []);

  if (!open) return null;

  return (
    <dialog
      ref={ref}
      class={`anjom-dialog ${variant === 'sheet' ? 'anjom-dialog--sheet' : ''}`}
      aria-labelledby={titleId}
      onClose={onClose}
      closedby="any"
    >
      <div class="dialog-surface">
        <header class="dialog-header">
          <div class="dialog-title-wrap">
            <h2 id={titleId} class="dialog-title">
              {title}
            </h2>
            {subtitle && <p class="dialog-subtitle">{subtitle}</p>}
          </div>
          <button
            type="button"
            class="icon-btn"
            onClick={() => ref.current?.close()}
            aria-label="Закрыть"
          >
            ✕
          </button>
        </header>
        <div class="dialog-body">{children}</div>
      </div>
    </dialog>
  );
}
