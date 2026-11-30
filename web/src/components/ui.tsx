import { CircleAlert, Inbox, RefreshCw } from 'lucide-react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import type { Priority, Status } from '../lib/api';
import { useI18n } from '../lib/i18n';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'default' | 'primary' | 'dark' | 'quiet';
  size?: 'default' | 'small';
  block?: boolean;
  busy?: boolean;
  icon?: ReactNode;
};

export function Button({
  variant = 'default',
  size = 'default',
  block,
  busy,
  icon,
  children,
  className,
  ...rest
}: ButtonProps) {
  const classes = [
    'btn',
    variant !== 'default' && `btn--${variant}`,
    size === 'small' && 'btn--small',
    block && 'btn--block',
    !children && 'btn--icon',
    className,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <button
      type="button"
      className={classes}
      aria-busy={busy || undefined}
      disabled={busy || rest.disabled}
      {...rest}
    >
      {busy ? <span className="spinner" aria-hidden="true" /> : icon}
      {children}
    </button>
  );
}

export function PriorityTag({ priority }: { priority: Priority }) {
  const { t } = useI18n();
  return <span className={`tag tag--${priority}`}>{t(`enums.priority.${priority}`)}</span>;
}

export function StatusTag({ status }: { status: Status }) {
  const { t } = useI18n();
  return <span className={`tag tag--${status}`}>{t(`enums.status.${status}`)}</span>;
}

export function CodePlate({ children, ghost }: { children: ReactNode; ghost?: boolean }) {
  return <span className={`code-plate${ghost ? ' code-plate--ghost' : ''}`}>{children}</span>;
}

export function Empty({
  children,
  inline,
  action,
}: {
  children: ReactNode;
  inline?: boolean;
  action?: ReactNode;
}) {
  return (
    <div className={`empty${inline ? ' empty--inline' : ''}`}>
      {!inline && <Inbox size={28} aria-hidden="true" />}
      <p>{children}</p>
      {action}
    </div>
  );
}

/** Shown when a query fails; always offers a way out. */
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t, errorText } = useI18n();
  return (
    <div className="alert" role="alert">
      <CircleAlert size={18} aria-hidden="true" />
      <div>
        <p>{errorText(error)}</p>
        {onRetry && (
          <Button
            size="small"
            variant="quiet"
            onClick={onRetry}
            icon={<RefreshCw size={14} aria-hidden="true" />}
            style={{ marginBlockStart: '0.5rem' }}
          >
            {t('common.retry')}
          </Button>
        )}
      </div>
    </div>
  );
}

export function Skeleton({ lines = 3, height = '3.5rem' }: { lines?: number; height?: string }) {
  const { t } = useI18n();
  return (
    <div role="status" aria-label={t('common.loading')} style={{ display: 'grid', gap: '0.75rem' }}>
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} className="skeleton" style={{ blockSize: height }} />
      ))}
    </div>
  );
}

export function PageHead({
  title,
  lead,
  actions,
  eyebrow,
}: {
  title: ReactNode;
  lead?: ReactNode;
  actions?: ReactNode;
  eyebrow?: ReactNode;
}) {
  return (
    <header className="page-head">
      <div>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {lead && <p className="page-head__lead">{lead}</p>}
      </div>
      {actions && <div className="page-head__actions no-print">{actions}</div>}
    </header>
  );
}

export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className="seg__btn"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
