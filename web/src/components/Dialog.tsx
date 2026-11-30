import { X } from 'lucide-react';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { useI18n } from '../lib/i18n';

/**
 * Modal built on the native <dialog>: the browser supplies the focus trap,
 * inert page, Esc handling and focus return. Children mount only while open,
 * so every form starts clean.
 */
export function Dialog({
  open,
  onClose,
  title,
  wide,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  wide?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const { t } = useI18n();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={`dialog${wide ? ' dialog--wide' : ''}`}
      aria-labelledby={titleId}
      onClose={onClose}
      // Click-outside dismissal where supported; Esc works everywhere.
      {...{ closedby: 'any' }}
    >
      {open && (
        <>
          <header className="dialog__head">
            <h1 id={titleId}>{title}</h1>
            <button type="button" className="dialog__close" onClick={onClose} aria-label={t('common.close')}>
              <X size={18} aria-hidden="true" />
            </button>
          </header>
          <div className="dialog__body">{children}</div>
        </>
      )}
    </dialog>
  );
}
