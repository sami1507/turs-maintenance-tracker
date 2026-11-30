import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { History, PackagePlus, Plus, Search } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { Dialog } from '../components/Dialog';
import { Field } from '../components/Field';
import { useToast } from '../components/Toasts';
import { Button, CodePlate, Empty, ErrorState, PageHead, Segmented, Skeleton } from '../components/ui';
import { api, UNITS, type Part, type Unit } from '../lib/api';
import { useUser } from '../lib/auth';
import { formatDateTime, orderRef } from '../lib/format';
import { formValues, isFormLevelError, useFieldErrors } from '../lib/forms';
import { useDebounced, useDocumentTitle } from '../lib/hooks';
import { useI18n } from '../lib/i18n';

type Open = { kind: 'add' } | { kind: 'move'; part: Part } | { kind: 'history'; part: Part } | null;

export function PartsPage() {
  const { t, name } = useI18n();
  const isSupervisor = useUser().role === 'supervisor';
  const [search, setSearch] = useState('');
  const [low, setLow] = useState(false);
  const [open, setOpen] = useState<Open>(null);
  const q = useDebounced(search.trim());
  useDocumentTitle(t('parts.title'));

  const parts = useQuery({
    queryKey: ['parts', { q, low }],
    queryFn: () => api.parts({ q, low }),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHead
        title={t('parts.title')}
        lead={t('parts.lead')}
        actions={
          isSupervisor && (
            <Button
              variant="primary"
              onClick={() => setOpen({ kind: 'add' })}
              icon={<Plus size={18} aria-hidden="true" />}
            >
              {t('parts.add')}
            </Button>
          )
        }
      />

      <div className="toolbar">
        <div className="search toolbar__grow">
          <Search size={18} aria-hidden="true" />
          <input
            className="input"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t('parts.searchLabel')}
            aria-label={t('parts.searchLabel')}
          />
        </div>
        <label className="check">
          <input type="checkbox" checked={low} onChange={(event) => setLow(event.target.checked)} />
          {t('parts.lowOnly')}
        </label>
      </div>

      {parts.isPending && <Skeleton lines={6} />}
      {parts.isError && <ErrorState error={parts.error} onRetry={() => void parts.refetch()} />}
      {parts.data &&
        (parts.data.length === 0 ? (
          <Empty>{q ? t('parts.emptySearch') : low ? t('parts.emptyLow') : t('parts.empty')}</Empty>
        ) : (
          <div className="table-wrap" style={{ opacity: parts.isPlaceholderData ? 0.6 : 1 }}>
            <table className="table table--stack">
              <thead>
                <tr>
                  <th scope="col">{t('parts.sku')}</th>
                  <th scope="col">{t('parts.location')}</th>
                  <th scope="col" className="t-end">
                    {t('parts.stock')}
                  </th>
                  <th scope="col" className="t-end">
                    {t('parts.min')}
                  </th>
                  <th scope="col">
                    <span className="sr-only">{t('parts.history')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {parts.data.map((part) => (
                  <tr key={part.id}>
                    <th scope="row" className="t-wide">
                      <CodePlate>{part.sku}</CodePlate>
                      <span
                        className="t-sub"
                        style={{ color: 'var(--ink)', fontSize: 'inherit', marginBlockStart: '0.2rem' }}
                      >
                        {name(part)}
                      </span>
                    </th>
                    <td data-label={t('parts.location')}>
                      <span className="code">{part.location ?? t('common.none')}</span>
                    </td>
                    <td className="t-end" data-label={t('parts.stock')}>
                      <span className={`qty${part.isLow ? ' qty--minus' : ''}`}>{part.stockQty}</span>{' '}
                      {t(`enums.unit.${part.unit}`)}
                      {part.isLow && (
                        <span className="tag tag--lowstock" style={{ marginInlineStart: '0.5rem' }}>
                          {t('parts.low')}
                        </span>
                      )}
                    </td>
                    <td className="t-end" data-label={t('parts.min')}>
                      <span className="qty" style={{ fontWeight: 400 }}>
                        {part.minQty}
                      </span>
                    </td>
                    <td className="t-actions">
                      <div>
                        <Button
                          size="small"
                          variant="quiet"
                          onClick={() => setOpen({ kind: 'history', part })}
                          icon={<History size={15} aria-hidden="true" />}
                        >
                          {t('parts.history')}
                        </Button>
                        {isSupervisor && (
                          <Button
                            size="small"
                            onClick={() => setOpen({ kind: 'move', part })}
                            icon={<PackagePlus size={15} aria-hidden="true" />}
                          >
                            {t('parts.move')}
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}

      <Dialog open={open?.kind === 'add'} onClose={() => setOpen(null)} title={t('parts.addTitle')}>
        <AddPartForm onClose={() => setOpen(null)} />
      </Dialog>
      <Dialog
        open={open?.kind === 'move'}
        onClose={() => setOpen(null)}
        title={open?.kind === 'move' ? t('parts.moveTitle', { sku: open.part.sku }) : ''}
      >
        {open?.kind === 'move' && <MoveStockForm part={open.part} onClose={() => setOpen(null)} />}
      </Dialog>
      <Dialog
        wide
        open={open?.kind === 'history'}
        onClose={() => setOpen(null)}
        title={open?.kind === 'history' ? t('parts.historyTitle', { sku: open.part.sku }) : ''}
      >
        {open?.kind === 'history' && <Ledger part={open.part} onNavigate={() => setOpen(null)} />}
      </Dialog>
    </>
  );
}

function AddPartForm({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const notify = useToast();
  const queryClient = useQueryClient();
  const fields = useFieldErrors(t);
  const create = useMutation({
    mutationFn: api.createPart,
    onSuccess: ({ part }) => {
      void queryClient.invalidateQueries({ queryKey: ['parts'] });
      notify(t('parts.created', { sku: part.sku }));
      onClose();
    },
    onError: fields.fromServer,
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!fields.check(event.currentTarget)) return;
    const v = formValues(event.currentTarget);
    create.mutate({
      sku: v.sku!.toUpperCase(),
      nameAr: v.nameAr!,
      nameEn: v.nameEn!,
      unit: v.unit as Unit,
      minQty: Number(v.minQty),
      initialQty: Number(v.initialQty),
      location: v.location ?? '',
    });
  };
  return (
    <form className="form" noValidate onSubmit={submit} onInput={fields.onInput}>
      <Field label={t('parts.sku')} name="sku" hint={t('parts.skuHint')} error={fields.errors.sku}>
        {(control) => (
          <input
            className="input input--ltr"
            required
            pattern="[A-Za-z0-9\-]{3,24}"
            autoComplete="off"
            autoCapitalize="characters"
            autoFocus
            {...control}
          />
        )}
      </Field>
      <div className="form__row">
        <Field label={t('parts.nameAr')} name="nameAr" error={fields.errors.nameAr}>
          {(control) => (
            <input className="input" required minLength={2} maxLength={80} dir="rtl" lang="ar" {...control} />
          )}
        </Field>
        <Field label={t('parts.nameEn')} name="nameEn" error={fields.errors.nameEn}>
          {(control) => (
            <input className="input" required minLength={2} maxLength={80} dir="ltr" lang="en" {...control} />
          )}
        </Field>
      </div>
      <div className="form__row">
        <Field label={t('parts.unit')} name="unit">
          {(control) => (
            <select className="select" defaultValue="pcs" {...control}>
              {UNITS.map((unit) => (
                <option key={unit} value={unit}>
                  {t(`enums.unit.${unit}`)}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label={t('parts.initialQty')} name="initialQty" error={fields.errors.initialQty}>
          {(control) => (
            <input
              className="input input--ltr"
              type="number"
              inputMode="numeric"
              required
              min={0}
              max={100000}
              step={1}
              defaultValue={0}
              {...control}
            />
          )}
        </Field>
        <Field label={t('parts.min')} name="minQty" error={fields.errors.minQty}>
          {(control) => (
            <input
              className="input input--ltr"
              type="number"
              inputMode="numeric"
              required
              min={0}
              max={100000}
              step={1}
              defaultValue={0}
              {...control}
            />
          )}
        </Field>
      </div>
      <Field label={t('parts.location')} name="location" optional error={fields.errors.location}>
        {(control) => <input className="input input--ltr" maxLength={40} autoComplete="off" {...control} />}
      </Field>
      {isFormLevelError(create.error) && <ErrorState error={create.error} />}
      <div className="form__actions">
        <Button variant="quiet" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" variant="primary" busy={create.isPending}>
          {t('common.save')}
        </Button>
      </div>
    </form>
  );
}

function MoveStockForm({ part, onClose }: { part: Part; onClose: () => void }) {
  const { t, name } = useI18n();
  const notify = useToast();
  const queryClient = useQueryClient();
  const fields = useFieldErrors(t);
  const [reason, setReason] = useState<'restock' | 'adjust'>('restock');
  const [zero, setZero] = useState(false);
  const move = useMutation({
    mutationFn: (body: { delta: number; note: string }) => api.moveStock(part.id, { reason, ...body }),
    onSuccess: ({ part: fresh }) => {
      for (const key of ['parts', 'insights']) void queryClient.invalidateQueries({ queryKey: [key] });
      notify(t('parts.moved', { sku: fresh.sku, n: fresh.stockQty }));
      onClose();
    },
    onError: fields.fromServer,
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!fields.check(event.currentTarget)) return;
    const v = formValues(event.currentTarget);
    const delta = Number(v.delta);
    setZero(delta === 0);
    if (delta !== 0) move.mutate({ delta, note: v.note ?? '' });
  };
  return (
    <form
      className="form"
      noValidate
      onSubmit={submit}
      onInput={(event) => {
        setZero(false);
        fields.onInput(event);
      }}
    >
      <p>
        <strong>{name(part)}</strong> · {t('parts.stock')}: <span className="qty">{part.stockQty}</span>{' '}
        {t(`enums.unit.${part.unit}`)}
      </p>
      <Segmented
        label={t('parts.move')}
        value={reason}
        onChange={setReason}
        options={[
          { value: 'restock', label: t('parts.restock') },
          { value: 'adjust', label: t('parts.adjust') },
        ]}
      />
      <Field
        label={reason === 'restock' ? t('parts.moveQty') : t('parts.adjustQty')}
        name="delta"
        error={fields.errors.delta || (zero ? t('validation.notZero') : undefined)}
      >
        {(control) => (
          <input
            key={reason}
            className="input input--ltr"
            type="number"
            inputMode={reason === 'restock' ? 'numeric' : 'text'}
            required
            min={reason === 'restock' ? 1 : -part.stockQty}
            max={100000}
            step={1}
            autoFocus
            {...control}
          />
        )}
      </Field>
      <Field label={t('parts.note')} name="note" optional error={fields.errors.note}>
        {(control) => (
          <input
            className="input"
            maxLength={300}
            placeholder={t('parts.notePlaceholder')}
            autoComplete="off"
            {...control}
          />
        )}
      </Field>
      {isFormLevelError(move.error) && <ErrorState error={move.error} />}
      <div className="form__actions">
        <Button variant="quiet" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" variant="primary" busy={move.isPending}>
          {t('common.save')}
        </Button>
      </div>
    </form>
  );
}

function Ledger({ part, onNavigate }: { part: Part; onNavigate: () => void }) {
  const { t } = useI18n();
  const history = useQuery({
    queryKey: ['parts', 'movements', part.id],
    queryFn: () => api.movements(part.id),
  });
  if (history.isPending) return <Skeleton lines={4} height="2.5rem" />;
  if (history.isError) return <ErrorState error={history.error} onRetry={() => void history.refetch()} />;
  if (history.data.movements.length === 0) return <Empty inline>{t('parts.historyEmpty')}</Empty>;
  return (
    <div className="table-wrap">
      <table className="table">
        <tbody>
          {history.data.movements.map((m) => (
            <tr key={m.id}>
              <th scope="row">
                <span className="t-strong">{t(`parts.reasons.${m.reason}`)}</span>
                <span className="t-sub">
                  {m.workOrder ? (
                    <Link to={`/orders/${m.workOrder.id}`} onClick={onNavigate}>
                      {orderRef(m.workOrder.id)} · {m.workOrder.title}
                    </Link>
                  ) : (
                    m.note
                  )}
                </span>
                <span className="t-sub">
                  {m.userName} · <span className="num">{formatDateTime(m.createdAt)}</span>
                </span>
              </th>
              <td className="t-end">
                <span className={`qty ${m.delta > 0 ? 'qty--plus' : 'qty--minus'}`}>
                  {m.delta > 0 ? `+${m.delta}` : `−${Math.abs(m.delta)}`}
                </span>
              </td>
              <td className="t-end">
                <span className="t-sub">{t('parts.balance')}</span>
                <span className="qty">{m.balanceAfter}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
