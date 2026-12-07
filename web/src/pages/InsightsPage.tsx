import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Target } from 'lucide-react';
import { useState } from 'react';
import { ParetoChart } from '../components/ParetoChart';
import { Empty, ErrorState, PageHead, Segmented, Skeleton } from '../components/ui';
import { api, type Insights } from '../lib/api';
import { formatDay, formatDuration, formatNumber, vitalFew } from '../lib/format';
import { useDocumentTitle } from '../lib/hooks';
import { useI18n } from '../lib/i18n';

const RANGES = [7, 30, 90];

export function InsightsPage() {
  const { t } = useI18n();
  const [days, setDays] = useState(30);
  const insights = useQuery({
    queryKey: ['insights', days],
    queryFn: () => api.insights(days),
    placeholderData: keepPreviousData,
  });
  useDocumentTitle(t('insights.title'));

  return (
    <>
      <PageHead
        title={t('insights.title')}
        lead={t('insights.lead')}
        actions={
          <Segmented
            label={t('insights.range')}
            value={days}
            onChange={setDays}
            options={RANGES.map((n) => ({ value: n, label: t('insights.days', { n }) }))}
          />
        }
      />
      {insights.isPending && <Skeleton lines={3} height="7rem" />}
      {insights.isError && <ErrorState error={insights.error} onRetry={() => void insights.refetch()} />}
      {insights.data && <Report data={insights.data} dimmed={insights.isPlaceholderData} />}
    </>
  );
}

function Report({ data, dimmed }: { data: Insights; dimmed: boolean }) {
  const { t, name, locale } = useI18n();
  const { kpis, byMachine, byCategory, daily } = data;
  const vital = vitalFew(byMachine);
  const vitalPct = byMachine[vital - 1]?.cumulativePct ?? 0;
  const worstCategory = Math.max(1, ...byCategory.map((c) => c.minutes));
  const peak = Math.max(1, ...daily.map((d) => d.minutes));
  const callout =
    vital === 1 && byMachine[0]
      ? t('insights.vitalFewOne', { code: byMachine[0].code, pct: Math.round(vitalPct) })
      : t('insights.vitalFew', { n: vital, total: byMachine.length, pct: Math.round(vitalPct) });

  return (
    <div style={{ opacity: dimmed ? 0.6 : 1, transition: 'opacity 0.15s' }}>
      <div className="kpis">
        <div className="kpi kpi--accent">
          <span className="kpi__label">{t('insights.downtime')}</span>
          <span className="kpi__value kpi__value--text">{formatDuration(kpis.downtimeMinutes, t)}</span>
        </div>
        <div className="kpi">
          <span className="kpi__label">{t('insights.stops')}</span>
          <span className="kpi__value">{formatNumber(kpis.stops, locale)}</span>
        </div>
        <div className="kpi">
          <span className="kpi__label">{t('insights.mttr')}</span>
          <span className="kpi__value kpi__value--text">
            {kpis.mttrMinutes === null ? t('common.none') : formatDuration(kpis.mttrMinutes, t)}
          </span>
          <span className="kpi__hint">{t('insights.mttrHint')}</span>
        </div>
        <div className={`kpi${kpis.machinesDown ? ' kpi--alert' : ''}`}>
          <span className="kpi__label">{t('insights.openNow')}</span>
          <span className="kpi__value">{kpis.openOrders}</span>
        </div>
        <div className={`kpi${kpis.lowStockParts ? ' kpi--alert' : ''}`}>
          <span className="kpi__label">{t('insights.lowStock')}</span>
          <span className="kpi__value">{kpis.lowStockParts}</span>
        </div>
      </div>

      {byMachine.length === 0 ? (
        <Empty>{t('insights.empty')}</Empty>
      ) : (
        <>
          <section className="chart-card" aria-labelledby="pareto-title">
            <h2 id="pareto-title">{t('insights.pareto')}</h2>
            <p className="chart-card__lead">{t('insights.paretoLead')}</p>
            <p className="callout">
              <Target size={20} aria-hidden="true" />
              {callout}
            </p>
            <ParetoChart
              rows={byMachine}
              title={t('insights.pareto')}
              description={callout}
              barLabel={(row) =>
                t('insights.barTitle', {
                  code: row.code,
                  duration: formatDuration(row.minutes, t),
                  stops: row.stops,
                  pct: row.cumulativePct,
                })
              }
            />
            <div className="legend" aria-hidden="true">
              <span>
                <i /> {t('insights.legendVital')}
              </span>
              <span>
                <i className="is-rest" /> {t('insights.legendRest')}
              </span>
              <span>
                <i className="is-line" /> {t('insights.cumulative')}
              </span>
              <span>
                <i className="is-threshold" /> {t('insights.threshold')}
              </span>
            </div>
            <details className="data-table">
              <summary>{t('insights.table')}</summary>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th scope="col">{t('insights.machineCol')}</th>
                      <th scope="col" className="t-end">
                        {t('insights.minutesCol')}
                      </th>
                      <th scope="col" className="t-end">
                        {t('insights.stopsCol')}
                      </th>
                      <th scope="col" className="t-end">
                        {t('insights.shareCol')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {byMachine.map((row) => (
                      <tr key={row.machineId}>
                        <th scope="row">
                          <span className="code t-strong">{row.code}</span> {name(row)}
                        </th>
                        <td className="t-end qty">{row.minutes}</td>
                        <td className="t-end qty">{row.stops}</td>
                        <td className="t-end qty">{row.cumulativePct}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </section>

          <div className="insight-grid">
            <section className="chart-card" aria-labelledby="cause-title">
              <h2 id="cause-title">{t('insights.byCategory')}</h2>
              <ul className="bars">
                {byCategory.map((row) => (
                  <li key={row.category} className="bars__row">
                    <span>{t(`enums.category.${row.category}`)}</span>
                    <span className="bars__track">
                      <span
                        className="bars__fill"
                        style={{ inlineSize: `${(row.minutes / worstCategory) * 100}%` }}
                      />
                    </span>
                    <span className="dur">{formatDuration(row.minutes, t)}</span>
                  </li>
                ))}
              </ul>
            </section>

            <section className="chart-card" aria-labelledby="daily-title">
              <h2 id="daily-title">{t('insights.daily')}</h2>
              <p className="chart-card__lead">{t('insights.dailyLead', { tz: data.range.timeZone })}</p>
              <div
                className="spark"
                role="img"
                aria-label={`${t('insights.daily')}: ${daily.map((d) => `${d.day} ${d.minutes}`).join(', ')}`}
              >
                {daily.map((d) => (
                  <span
                    key={d.day}
                    className={`spark__bar${d.minutes === peak && d.minutes > 0 ? ' spark__bar--peak' : ''}`}
                    style={{ blockSize: `${(d.minutes / peak) * 100}%` }}
                    title={`${formatDay(d.day)} · ${formatDuration(d.minutes, t)}`}
                  />
                ))}
              </div>
              <div className="spark__axis num" aria-hidden="true">
                <span>{daily[0] && formatDay(daily[0].day)}</span>
                <span>{daily.at(-1) && formatDay(daily.at(-1)!.day)}</span>
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
