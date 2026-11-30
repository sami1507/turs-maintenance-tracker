import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Clock, Search, TriangleAlert, UserRound } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { DowntimeClock } from '../components/DowntimeClock';
import { ReportFaultDialog } from '../components/ReportFaultDialog';
import {
  Button,
  CodePlate,
  Empty,
  ErrorState,
  PageHead,
  PriorityTag,
  Segmented,
  Skeleton,
  StatusTag,
} from '../components/ui';
import { api, type OrderFilters, type WorkOrder } from '../lib/api';
import { formatDuration, orderRef, timeAgo } from '../lib/format';
import { useDebounced, useDocumentTitle, useNow } from '../lib/hooks';
import { useI18n } from '../lib/i18n';

export function OrdersPage() {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState<OrderFilters['status']>('active');
  const [mine, setMine] = useState(false);
  const [search, setSearch] = useState(params.get('q') ?? '');
  const [reporting, setReporting] = useState(false);
  const q = useDebounced(search.trim());
  useDocumentTitle(t('orders.title'));

  const orders = useQuery({
    queryKey: ['workOrders', { status, mine, q }],
    queryFn: () => api.workOrders({ status, mine, q }),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });

  const onSearch = (value: string) => {
    setSearch(value);
    setParams(value.trim() ? { q: value.trim() } : {}, { replace: true });
  };

  return (
    <>
      <PageHead
        title={t('orders.title')}
        lead={t('orders.lead')}
        actions={
          <Button
            variant="primary"
            onClick={() => setReporting(true)}
            icon={<TriangleAlert size={18} aria-hidden="true" />}
          >
            {t('floor.report')}
          </Button>
        }
      />

      <div className="toolbar">
        <Segmented
          label={t('orders.title')}
          value={status}
          onChange={setStatus}
          options={[
            { value: 'active', label: t('orders.active') },
            { value: 'done', label: t('orders.done') },
            { value: 'all', label: t('orders.all') },
          ]}
        />
        <label className="check">
          <input type="checkbox" checked={mine} onChange={(event) => setMine(event.target.checked)} />
          {t('orders.mine')}
        </label>
        <div className="search toolbar__grow">
          <Search size={18} aria-hidden="true" />
          <input
            className="input"
            type="search"
            value={search}
            onChange={(event) => onSearch(event.target.value)}
            placeholder={t('orders.searchLabel')}
            aria-label={t('orders.searchLabel')}
          />
        </div>
      </div>

      {orders.isPending && <Skeleton lines={5} />}
      {orders.isError && <ErrorState error={orders.error} onRetry={() => void orders.refetch()} />}
      {orders.data &&
        (orders.data.length === 0 ? (
          <Empty>
            {q
              ? t('orders.emptySearch', { q })
              : status === 'active' && !mine
                ? t('orders.emptyActive')
                : t('orders.empty')}
          </Empty>
        ) : (
          <ul className="rows" style={{ opacity: orders.isPlaceholderData ? 0.6 : 1 }}>
            {orders.data.map((order) => (
              <li key={order.id}>
                <OrderRow order={order} />
              </li>
            ))}
          </ul>
        ))}

      <ReportFaultDialog open={reporting} onClose={() => setReporting(false)} />
    </>
  );
}

function OrderRow({ order }: { order: WorkOrder }) {
  const { t, name } = useI18n();
  const now = useNow(30_000);
  const live = order.stopsLine && order.status !== 'done';
  return (
    <Link className={`row${live ? ' row--stop' : ''}`} to={`/orders/${order.id}`}>
      <div>
        <div className="row__title">{order.title}</div>
        <div className="row__meta">
          <span>
            <CodePlate>{order.machine.code}</CodePlate> {name(order.machine)}
          </span>
          <span className="code">{orderRef(order.id)}</span>
          <span>
            <Clock size={14} aria-hidden="true" />
            {timeAgo(order.reportedAt, t, now)}
          </span>
          <span>
            <UserRound size={14} aria-hidden="true" />
            {order.assignee?.fullName ?? t('orders.unassigned')}
          </span>
        </div>
      </div>
      <div className="row__side">
        <span style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          {order.stopsLine && <span className="tag tag--stop">{t('orders.stop')}</span>}
          <PriorityTag priority={order.priority} />
          <StatusTag status={order.status} />
        </span>
        {live ? (
          <DowntimeClock since={order.reportedAt} className="row__clock row__clock--live" />
        ) : (
          order.downtimeMinutes !== null && (
            <span className="dur">{formatDuration(order.downtimeMinutes, t)}</span>
          )
        )}
      </div>
    </Link>
  );
}
