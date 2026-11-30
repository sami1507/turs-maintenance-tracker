import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  ChevronLeft,
  CircleAlert,
  Hand,
  MessageSquare,
  Package,
  TriangleAlert,
  UserCheck,
  Wrench,
} from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { Dialog } from '../components/Dialog';
import { DowntimeClock } from '../components/DowntimeClock';
import { Field } from '../components/Field';
import { useToast } from '../components/Toasts';
import { Button, CodePlate, Empty, ErrorState, PriorityTag, Skeleton, StatusTag } from '../components/ui';
import {
  api,
  ApiError,
  CATEGORIES,
  type Category,
  type TimelineEvent,
  type WorkOrderDetail,
} from '../lib/api';
import { useUser } from '../lib/auth';
import { formatDateTime, formatDuration, orderRef } from '../lib/format';
import { formValues, isFormLevelError, useFieldErrors } from '../lib/forms';
import { useDocumentTitle } from '../lib/hooks';
import { useI18n } from '../lib/i18n';

const EVENT_ICONS: Record<TimelineEvent['kind'], ReactNode> = {
  reported: <TriangleAlert size={14} aria-hidden="true" />,
  claimed: <Hand size={14} aria-hidden="true" />,
  assigned: <UserCheck size={14} aria-hidden="true" />,
  note: <MessageSquare size={14} aria-hidden="true" />,
  part_used: <Package size={14} aria-hidden="true" />,
  resolved: <Check size={14} aria-hidden="true" />,
};

export function OrderPage() {
  const id = Number(useParams().id);
  const { t } = useI18n();
  const detail = useQuery({
    queryKey: ['workOrder', id],
    queryFn: () => api.workOrder(id),
    enabled: Number.isInteger(id) && id > 0,
    retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < 2,
  });
  useDocumentTitle(detail.data ? `${orderRef(id)} · ${detail.data.workOrder.title}` : t('orders.title'));

  const back = (
    <Link className="crumb" to="/orders">
      <ChevronLeft size={16} className="flip-rtl" aria-hidden="true" />
      {t('order.backToList')}
    </Link>
  );

  if (
    !Number.isInteger(id) ||
    id <= 0 ||
    (detail.error instanceof ApiError && [400, 404].includes(detail.error.status))
  ) {
    return (
      <>
        {back}
        <Empty>{t('order.notFound')}</Empty>
      </>
    );
  }
  if (detail.isPending) {
    return (
      <>
        {back}
        <Skeleton lines={4} height="5rem" />
      </>
    );
  }
  if (detail.isError) {
    return (
      <>
        {back}
        <ErrorState error={detail.error} onRetry={() => void detail.refetch()} />
      </>
    );
  }
  return (
    <>
      {back}
      <OrderView detail={detail.data} />
    </>
  );
}

function OrderView({ detail }: { detail: WorkOrderDetail }) {
  const { workOrder: order, events, partsUsed } = detail;
  const { t, name, errorText } = useI18n();
  const user = useUser();
  const notify = useToast();
  const queryClient = useQueryClient();
  const meta = useQuery({ queryKey: ['meta'], queryFn: api.meta, staleTime: Infinity });
  const tz = meta.data?.timeZone;
  const [dialog, setDialog] = useState<'resolve' | 'assign' | null>(null);

  const isSupervisor = user.role === 'supervisor';
  const canWork = order.status === 'in_progress' && (isSupervisor || order.assignee?.id === user.id);
  const ref = orderRef(order.id);

  /** Every action returns the fresh order: put it in the cache and refresh the lists around it. */
  const applied = (fresh: WorkOrderDetail) => {
    queryClient.setQueryData(['workOrder', order.id], fresh);
    for (const key of ['floor', 'workOrders', 'parts', 'insights', 'handover']) {
      void queryClient.invalidateQueries({ queryKey: [key] });
    }
  };

  const claim = useMutation({
    mutationFn: () => api.claim(order.id),
    onSuccess: (fresh) => {
      applied(fresh);
      notify(t('order.claimed'));
    },
    onError: (error) => {
      notify(errorText(error), 'error');
      void queryClient.invalidateQueries({ queryKey: ['workOrder', order.id] });
    },
  });

  const when = (iso: string | null) =>
    iso ? <span className="num">{formatDateTime(iso, tz)}</span> : t('common.none');

  return (
    <>
      <header className="order-head page-head">
        <div>
          <div className="order-title">
            <CodePlate ghost>{ref}</CodePlate>
            <StatusTag status={order.status} />
            <PriorityTag priority={order.priority} />
            {order.stopsLine && <span className="tag tag--stop">{t('orders.stop')}</span>}
          </div>
          <h1>{order.title}</h1>
          <p className="page-head__lead">
            <CodePlate>{order.machine.code}</CodePlate> {name(order.machine)} ·{' '}
            <span className="code">{order.machine.lineCode}</span>
          </p>
        </div>
        <div className="page-head__actions">
          {order.status === 'open' && (
            <Button
              variant="primary"
              busy={claim.isPending}
              onClick={() => claim.mutate()}
              icon={<Hand size={18} aria-hidden="true" />}
            >
              {t('order.claim')}
            </Button>
          )}
          {isSupervisor && order.status !== 'done' && (
            <Button onClick={() => setDialog('assign')} icon={<UserCheck size={18} aria-hidden="true" />}>
              {t('order.assign')}
            </Button>
          )}
          {canWork && (
            <Button
              variant="dark"
              onClick={() => setDialog('resolve')}
              icon={<Check size={18} aria-hidden="true" />}
            >
              {t('order.resolve')}
            </Button>
          )}
        </div>
      </header>

      <div className="order-grid">
        <div>
          {order.stopsLine &&
            (order.status === 'done' ? (
              <div className="meter meter--done">
                <span className="meter__label">{t('order.wasDown')}</span>
                <span className="meter__value">{formatDuration(order.downtimeMinutes ?? 0, t)}</span>
              </div>
            ) : (
              <div className="meter meter--live">
                <span className="meter__label">
                  <span className="lamp lamp--down" aria-hidden="true" />
                  {t('order.machineDown')}
                </span>
                <DowntimeClock since={order.reportedAt} className="meter__value" />
              </div>
            ))}

          {order.description && (
            <section className="panel">
              <div className="panel__body" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                {order.description}
              </div>
            </section>
          )}

          {order.status === 'done' && (
            <section className="panel" aria-labelledby="outcome-title">
              <div className="panel__head">
                <h2 id="outcome-title">{t('order.resolve')}</h2>
                {order.category && (
                  <span className="tag tag--open">{t(`enums.category.${order.category}`)}</span>
                )}
              </div>
              <dl className="panel__body outcome">
                <div>
                  <dt>{t('order.cause')}</dt>
                  <dd>{order.rootCause}</dd>
                </div>
                <div>
                  <dt>{t('order.fix')}</dt>
                  <dd>{order.resolution}</dd>
                </div>
              </dl>
            </section>
          )}

          <section className="panel" aria-labelledby="timeline-title">
            <div className="panel__head">
              <h2 id="timeline-title">{t('order.timeline')}</h2>
              <span className="panel__count">{events.length}</span>
            </div>
            <div className="panel__body">
              <ol className="timeline">
                {events.map((event) => (
                  <li key={event.id} className="timeline__item">
                    <span className={`timeline__dot timeline__dot--${event.kind}`}>
                      {EVENT_ICONS[event.kind]}
                    </span>
                    <div>
                      <p>
                        <span className="timeline__who">{event.userName}</span>{' '}
                        {t(`order.events.${event.kind}`, {
                          name: event.meta.assigneeName ?? '',
                          qty: event.meta.qty ?? '',
                          sku: event.meta.sku ?? '',
                        })}
                      </p>
                      <p className="timeline__when">
                        <span className="num">{formatDateTime(event.createdAt, tz)}</span>
                      </p>
                      {event.note && <p className="timeline__note">{event.note}</p>}
                    </div>
                  </li>
                ))}
              </ol>
              <NoteForm orderId={order.id} onDone={applied} />
            </div>
          </section>
        </div>

        <div>
          <section className="panel" aria-label={ref}>
            <dl className="panel__body facts">
              <div>
                <dt>{t('order.reportedBy')}</dt>
                <dd>{order.reporter.fullName}</dd>
              </div>
              <div>
                <dt>{t('order.assignee')}</dt>
                <dd>{order.assignee?.fullName ?? t('orders.unassigned')}</dd>
              </div>
              <div>
                <dt>{t('order.reportedAt')}</dt>
                <dd>{when(order.reportedAt)}</dd>
              </div>
              <div>
                <dt>{t('order.startedAt')}</dt>
                <dd>{when(order.startedAt)}</dd>
              </div>
              <div>
                <dt>{t('order.resolvedAt')}</dt>
                <dd>{when(order.resolvedAt)}</dd>
              </div>
            </dl>
          </section>

          <section className="panel" aria-labelledby="parts-title">
            <div className="panel__head">
              <h2 id="parts-title">{t('order.parts')}</h2>
              <Wrench size={18} aria-hidden="true" />
            </div>
            <div className="panel__body">
              {partsUsed.length === 0 ? (
                <p style={{ color: 'var(--ink-2)' }}>{t('order.noParts')}</p>
              ) : (
                <ul className="used-list">
                  {partsUsed.map((part) => (
                    <li key={part.partId}>
                      <span>
                        <CodePlate ghost>{part.sku}</CodePlate> {name(part)}
                      </span>
                      <span>
                        <span className="qty">{part.qty}</span> {t(`enums.unit.${part.unit}`)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {canWork && <UsePartForm orderId={order.id} onDone={applied} />}
              {order.status === 'in_progress' && !canWork && order.assignee && (
                <p className="alert alert--info" style={{ marginBlockStart: '1rem' }}>
                  <CircleAlert size={18} aria-hidden="true" />
                  {t('order.onlyAssignee', { name: order.assignee.fullName })}
                </p>
              )}
            </div>
          </section>
        </div>
      </div>

      <Dialog
        open={dialog === 'resolve'}
        onClose={() => setDialog(null)}
        title={t('order.resolveTitle', { ref })}
      >
        <ResolveForm
          orderId={order.id}
          onClose={() => setDialog(null)}
          onDone={applied}
          stops={order.stopsLine}
        />
      </Dialog>
      <Dialog
        open={dialog === 'assign'}
        onClose={() => setDialog(null)}
        title={t('order.assignTitle', { ref })}
      >
        <AssignForm
          orderId={order.id}
          current={order.assignee?.id}
          onClose={() => setDialog(null)}
          onDone={applied}
        />
      </Dialog>
    </>
  );
}

type Done = (fresh: WorkOrderDetail) => void;

function NoteForm({ orderId, onDone }: { orderId: number; onDone: Done }) {
  const { t } = useI18n();
  const notify = useToast();
  const fields = useFieldErrors(t);
  const add = useMutation({
    mutationFn: (note: string) => api.addNote(orderId, note),
    onSuccess: (fresh) => {
      onDone(fresh);
      notify(t('order.noteAdded'));
    },
    onError: fields.fromServer,
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!fields.check(form)) return;
    add.mutate(formValues(form).note!, { onSuccess: () => form.reset() });
  };
  return (
    <form
      className="form"
      noValidate
      onSubmit={submit}
      onInput={fields.onInput}
      style={{ marginBlockStart: '1.25rem' }}
    >
      <Field label={t('order.addNote')} name="note" error={fields.errors.note}>
        {(control) => (
          <textarea
            className="textarea"
            required
            maxLength={1000}
            placeholder={t('order.notePlaceholder')}
            {...control}
          />
        )}
      </Field>
      {isFormLevelError(add.error) && <ErrorState error={add.error} />}
      <div className="form__actions">
        <Button type="submit" busy={add.isPending} icon={<MessageSquare size={16} aria-hidden="true" />}>
          {t('order.postNote')}
        </Button>
      </div>
    </form>
  );
}

function UsePartForm({ orderId, onDone }: { orderId: number; onDone: Done }) {
  const { t, name, errorText } = useI18n();
  const notify = useToast();
  const fields = useFieldErrors(t);
  const parts = useQuery({ queryKey: ['parts', {}], queryFn: () => api.parts() });
  const take = useMutation({
    mutationFn: ({ partId, qty }: { partId: number; qty: number }) => api.consumePart(orderId, partId, qty),
    onSuccess: (fresh, { partId, qty }) => {
      onDone(fresh);
      const sku = parts.data?.find((part) => part.id === partId)?.sku ?? '';
      notify(t('order.partUsed', { qty, sku }));
    },
    onError: fields.fromServer,
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!fields.check(form)) return;
    const values = formValues(form);
    take.mutate(
      { partId: Number(values.partId), qty: Number(values.qty) },
      { onSuccess: () => form.reset() },
    );
  };
  return (
    <form
      className="inline-form"
      noValidate
      onSubmit={submit}
      onInput={fields.onInput}
      style={{ marginBlockStart: '1.25rem' }}
    >
      <Field label={t('order.part')} name="partId" error={fields.errors.partId}>
        {(control) => (
          <select className="select" required defaultValue="" {...control}>
            <option value="" disabled>
              {t('order.pickPart')}
            </option>
            {parts.data?.map((part) => (
              <option key={part.id} value={part.id} disabled={part.stockQty === 0}>
                {part.sku} · {name(part)} ({t('order.inStock', { n: part.stockQty })})
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label={t('order.qty')} name="qty" error={fields.errors.qty}>
        {(control) => (
          <input
            className="input input--ltr"
            type="number"
            inputMode="numeric"
            required
            min={1}
            max={10000}
            step={1}
            defaultValue={1}
            {...control}
          />
        )}
      </Field>
      {isFormLevelError(take.error) && (
        <p className="alert" role="alert">
          <CircleAlert size={18} aria-hidden="true" />
          {errorText(take.error)}
        </p>
      )}
      <Button type="submit" busy={take.isPending} icon={<Package size={16} aria-hidden="true" />}>
        {t('order.take')}
      </Button>
    </form>
  );
}

function ResolveForm({
  orderId,
  onClose,
  onDone,
  stops,
}: {
  orderId: number;
  onClose: () => void;
  onDone: Done;
  stops: boolean;
}) {
  const { t } = useI18n();
  const notify = useToast();
  const fields = useFieldErrors(t);
  const resolve = useMutation({
    mutationFn: (body: { category: Category; rootCause: string; resolution: string }) =>
      api.resolve(orderId, body),
    onSuccess: (fresh) => {
      onDone(fresh);
      const minutes = fresh.workOrder.downtimeMinutes;
      notify(
        stops && minutes !== null
          ? t('order.resolved', { duration: formatDuration(minutes, t) })
          : t('order.resolvedPlain'),
      );
      onClose();
    },
    onError: fields.fromServer,
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!fields.check(event.currentTarget)) return;
    const values = formValues(event.currentTarget);
    resolve.mutate({
      category: values.category as Category,
      rootCause: values.rootCause!,
      resolution: values.resolution!,
    });
  };
  return (
    <form className="form" noValidate onSubmit={submit} onInput={fields.onInput}>
      <Field label={t('order.category')} name="category" error={fields.errors.category}>
        {(control) => (
          <select className="select" required defaultValue="" autoFocus {...control}>
            <option value="" disabled>
              {t('order.pickCategory')}
            </option>
            {CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {t(`enums.category.${category}`)}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field
        label={t('order.rootCause')}
        name="rootCause"
        hint={t('order.rootCauseHint')}
        error={fields.errors.rootCause}
      >
        {(control) => <textarea className="textarea" required minLength={3} maxLength={1000} {...control} />}
      </Field>
      <Field label={t('order.resolution')} name="resolution" error={fields.errors.resolution}>
        {(control) => <textarea className="textarea" required minLength={3} maxLength={1000} {...control} />}
      </Field>
      {isFormLevelError(resolve.error) && <ErrorState error={resolve.error} />}
      <div className="form__actions">
        <Button variant="quiet" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" variant="primary" busy={resolve.isPending}>
          {t('order.confirmResolve')}
        </Button>
      </div>
    </form>
  );
}

function AssignForm({
  orderId,
  current,
  onClose,
  onDone,
}: {
  orderId: number;
  current?: number;
  onClose: () => void;
  onDone: Done;
}) {
  const { t } = useI18n();
  const notify = useToast();
  const fields = useFieldErrors(t);
  const users = useQuery({ queryKey: ['users'], queryFn: api.users, staleTime: 60_000 });
  const assign = useMutation({
    mutationFn: (userId: number) => api.assign(orderId, userId),
    onSuccess: (fresh) => {
      onDone(fresh);
      notify(t('order.assigned', { name: fresh.workOrder.assignee?.fullName ?? '' }));
      onClose();
    },
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (fields.check(event.currentTarget)) assign.mutate(Number(formValues(event.currentTarget).userId));
  };
  if (users.isPending) return <Skeleton lines={2} />;
  if (users.isError) return <ErrorState error={users.error} onRetry={() => void users.refetch()} />;
  return (
    <form className="form" noValidate onSubmit={submit} onInput={fields.onInput}>
      <Field label={t('order.assignTo')} name="userId" error={fields.errors.userId}>
        {(control) => (
          <select className="select" required defaultValue={current ?? ''} autoFocus {...control}>
            <option value="" disabled>
              {t('common.none')}
            </option>
            {users.data.map((person) => (
              <option key={person.id} value={person.id}>
                {person.fullName} · {t(`enums.role.${person.role}`)}
              </option>
            ))}
          </select>
        )}
      </Field>
      {assign.error && <ErrorState error={assign.error} />}
      <div className="form__actions">
        <Button variant="quiet" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" variant="primary" busy={assign.isPending}>
          {t('order.assign')}
        </Button>
      </div>
    </form>
  );
}
