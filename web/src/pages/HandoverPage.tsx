import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { NotebookPen, Printer } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { Field } from '../components/Field';
import { useToast } from '../components/Toasts';
import { Button, CodePlate, Empty, ErrorState, PageHead, PriorityTag, Skeleton } from '../components/ui';
import { api, SHIFTS, type Handover, type HandoverOrder, type Shift } from '../lib/api';
import { formatDateTime, formatDuration, formatTime, orderRef } from '../lib/format';
import { formValues, isFormLevelError, useFieldErrors } from '../lib/forms';
import { useDocumentTitle } from '../lib/hooks';
import { useI18n } from '../lib/i18n';

export function HandoverPage() {
  const { t } = useI18n();
  // `null` means "whatever shift is running now" — the server decides.
  const [picked, setPicked] = useState<{ date: string; shift: Shift } | null>(null);
  const handover = useQuery({
    queryKey: ['handover', picked?.date ?? 'now', picked?.shift ?? 'now'],
    queryFn: () => api.handover(picked?.date, picked?.shift),
    placeholderData: keepPreviousData,
    refetchInterval: picked ? false : 60_000,
  });
  useDocumentTitle(t('handover.title'));
  const data = handover.data;

  return (
    <>
      <PageHead
        title={t('handover.title')}
        lead={t('handover.lead')}
        actions={
          <Button onClick={() => window.print()} icon={<Printer size={18} aria-hidden="true" />}>
            {t('handover.print')}
          </Button>
        }
      />

      {data && (
        <div className="shift-pick no-print">
          <div className="field">
            <label className="field__label" htmlFor="shift-date">
              {t('handover.date')}
            </label>
            <input
              id="shift-date"
              className="input input--ltr"
              type="date"
              value={data.shiftDate}
              onChange={(event) =>
                event.target.value && setPicked({ date: event.target.value, shift: data.shift })
              }
            />
          </div>
          <div className="field">
            <label className="field__label" htmlFor="shift-name">
              {t('handover.shift')}
            </label>
            <select
              id="shift-name"
              className="select"
              value={data.shift}
              onChange={(event) => setPicked({ date: data.shiftDate, shift: event.target.value as Shift })}
            >
              {SHIFTS.map((shift) => (
                <option key={shift} value={shift}>
                  {t(`enums.shift.${shift}`)}
                </option>
              ))}
            </select>
          </div>
          {!data.isCurrent && (
            <Button variant="quiet" onClick={() => setPicked(null)}>
              {t('handover.goCurrent')}
            </Button>
          )}
        </div>
      )}

      {handover.isPending && <Skeleton lines={4} height="6rem" />}
      {handover.isError && <ErrorState error={handover.error} onRetry={() => void handover.refetch()} />}
      {data && <Sheet data={data} dimmed={handover.isPlaceholderData} />}
    </>
  );
}

function Sheet({ data, dimmed }: { data: Handover; dimmed: boolean }) {
  const { t, name } = useI18n();
  const tz = data.window.timeZone;

  return (
    <div style={{ opacity: dimmed ? 0.6 : 1, transition: 'opacity 0.15s' }}>
      <div className="shift-banner">
        <div>
          <strong>
            {t(`enums.shift.${data.shift}`)} · <span className="num">{data.shiftDate}</span>
          </strong>
          <div className="num">
            {t('handover.window', {
              from: formatTime(data.window.from, tz),
              to: formatTime(data.window.to, tz),
              tz,
            })}
          </div>
        </div>
        {data.isCurrent && <span className="live-dot">{t('handover.current')}</span>}
      </div>

      {!data.hasStarted ? (
        <Empty>{t('handover.notStarted')}</Empty>
      ) : (
        <>
          <div className="kpis kpis--compact">
            <div className="kpi kpi--accent">
              <span className="kpi__label">{t('handover.downtime')}</span>
              <span className="kpi__value kpi__value--text">
                {formatDuration(data.summary.downtimeMinutes, t)}
              </span>
            </div>
            <div className="kpi">
              <span className="kpi__label">{t('handover.reported')}</span>
              <span className="kpi__value">{data.summary.reported}</span>
            </div>
            <div className="kpi">
              <span className="kpi__label">{t('handover.resolved')}</span>
              <span className="kpi__value">{data.summary.resolved}</span>
            </div>
            <div className={`kpi${data.summary.carriedOver ? ' kpi--alert' : ''}`}>
              <span className="kpi__label">{t('handover.carried')}</span>
              <span className="kpi__value">{data.summary.carriedOver}</span>
            </div>
          </div>

          <div className="handover-grid">
            <div>
              <OrderList
                id="carried"
                title={t('handover.carriedTitle')}
                empty={t('handover.carriedEmpty')}
                orders={data.carriedOver}
                tz={tz}
              />
              <OrderList
                id="reported"
                title={t('handover.reportedTitle')}
                empty={t('handover.reportedEmpty')}
                orders={data.reported}
                tz={tz}
              />
              <OrderList
                id="resolved"
                title={t('handover.resolvedTitle')}
                empty={t('handover.resolvedEmpty')}
                orders={data.resolved}
                tz={tz}
                closed
              />
            </div>
            <div>
              <section className="panel" aria-labelledby="notes-title">
                <div className="panel__head">
                  <h2 id="notes-title">{t('handover.notesTitle')}</h2>
                  <NotebookPen size={18} aria-hidden="true" />
                </div>
                {data.notes.length === 0 ? (
                  <Empty inline>{t('handover.notesEmpty')}</Empty>
                ) : (
                  <div>
                    {data.notes.map((note) => (
                      <article key={note.id} className="note-card">
                        <p>{note.note}</p>
                        <footer>
                          {note.userName} · <span className="num">{formatTime(note.createdAt, tz)}</span>
                        </footer>
                      </article>
                    ))}
                  </div>
                )}
                <div
                  className="panel__body no-print"
                  style={{ borderBlockStart: 'var(--rule) solid var(--line-soft)' }}
                >
                  {data.isCurrent ? (
                    <NoteForm date={data.shiftDate} shift={data.shift} />
                  ) : (
                    <p style={{ color: 'var(--ink-2)' }}>{t('handover.notesClosed')}</p>
                  )}
                </div>
              </section>

              <section className="panel" aria-labelledby="h-parts-title">
                <div className="panel__head">
                  <h2 id="h-parts-title">{t('handover.partsTitle')}</h2>
                  <span className="panel__count">{data.partsUsed.length}</span>
                </div>
                {data.partsUsed.length === 0 ? (
                  <Empty inline>{t('handover.partsEmpty')}</Empty>
                ) : (
                  <ul className="h-list">
                    {data.partsUsed.map((part) => (
                      <li key={part.sku} className="h-item">
                        <span>
                          <CodePlate ghost>{part.sku}</CodePlate> {name(part)}
                          {part.isLow && (
                            <span className="tag tag--lowstock" style={{ marginInlineStart: '0.5rem' }}>
                              {t('parts.low')}
                            </span>
                          )}
                        </span>
                        <span>
                          <span className="qty">{part.qty}</span> {t(`enums.unit.${part.unit}`)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function OrderList({
  id,
  title,
  empty,
  orders,
  tz,
  closed,
}: {
  id: string;
  title: string;
  empty: string;
  orders: HandoverOrder[];
  tz: string;
  closed?: boolean;
}) {
  const { t, name } = useI18n();
  return (
    <section className="panel" aria-labelledby={`h-${id}`}>
      <div className="panel__head">
        <h2 id={`h-${id}`}>{title}</h2>
        <span className="panel__count">{orders.length}</span>
      </div>
      {orders.length === 0 ? (
        <Empty inline>{empty}</Empty>
      ) : (
        <ul className="h-list">
          {orders.map((order) => (
            <li key={order.id}>
              <Link className="h-item" to={`/orders/${order.id}`}>
                <span>
                  <span className="h-item__title">{order.title}</span>
                  <span className="h-item__meta">
                    <CodePlate>{order.machine.code}</CodePlate>
                    <span>{name(order.machine)}</span>
                    <span className="code">{orderRef(order.id)}</span>
                    <span>
                      {closed && order.resolvedAt ? (
                        <span className="num">{formatTime(order.resolvedAt, tz)}</span>
                      ) : (
                        <>
                          {t('handover.since')}{' '}
                          <span className="num">{formatDateTime(order.reportedAt, tz)}</span>
                        </>
                      )}
                    </span>
                    {order.assigneeName && <span>· {order.assigneeName}</span>}
                  </span>
                </span>
                <span
                  style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}
                >
                  {order.stopsLine && <span className="tag tag--stop">{t('orders.stop')}</span>}
                  {closed && order.category ? (
                    <span className="tag tag--open">{t(`enums.category.${order.category}`)}</span>
                  ) : (
                    <PriorityTag priority={order.priority} />
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function NoteForm({ date, shift }: { date: string; shift: Shift }) {
  const { t } = useI18n();
  const notify = useToast();
  const queryClient = useQueryClient();
  const fields = useFieldErrors(t);
  const add = useMutation({
    mutationFn: (note: string) => api.addHandoverNote({ note, date, shift }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['handover'] });
      notify(t('handover.noteAdded'));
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
    <form className="form" noValidate onSubmit={submit} onInput={fields.onInput}>
      <Field label={t('handover.addNote')} name="note" error={fields.errors.note}>
        {(control) => (
          <textarea
            className="textarea"
            required
            minLength={3}
            maxLength={1000}
            placeholder={t('handover.notePlaceholder')}
            {...control}
          />
        )}
      </Field>
      {isFormLevelError(add.error) && <ErrorState error={add.error} />}
      <div className="form__actions">
        <Button type="submit" busy={add.isPending}>
          {t('handover.addNote')}
        </Button>
      </div>
    </form>
  );
}
