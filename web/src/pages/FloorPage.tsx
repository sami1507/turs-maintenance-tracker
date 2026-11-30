import { Pencil, Plus, TriangleAlert, Wrench } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { useFloor } from '../components/AppShell';
import { DowntimeClock } from '../components/DowntimeClock';
import { MachineDialog } from '../components/MachineDialog';
import { ReportFaultDialog } from '../components/ReportFaultDialog';
import { Button, CodePlate, Empty, ErrorState, PageHead, Skeleton } from '../components/ui';
import type { Machine } from '../lib/api';
import { useUser } from '../lib/auth';
import { useDocumentTitle } from '../lib/hooks';
import { useI18n } from '../lib/i18n';

export function FloorPage() {
  const { t, name } = useI18n();
  const user = useUser();
  const isSupervisor = user.role === 'supervisor';
  const [showRetired, setShowRetired] = useState(false);
  const floor = useFloor(isSupervisor && showRetired);
  const [reportFor, setReportFor] = useState<number | 'any' | null>(null);
  const [editing, setEditing] = useState<Machine | 'new' | null>(null);
  useDocumentTitle(t('floor.title'));

  const machines = floor.data?.flatMap((line) => line.machines).filter((m) => m.isActive) ?? [];
  const down = machines.filter((m) => m.activeStop).length;
  const openJobs = machines.reduce((sum, m) => sum + m.openOrders, 0);

  return (
    <>
      <PageHead
        eyebrow={t('common.updated')}
        title={t('floor.title')}
        lead={t('floor.lead')}
        actions={
          <>
            {isSupervisor && (
              <Button onClick={() => setEditing('new')} icon={<Plus size={18} aria-hidden="true" />}>
                {t('floor.addMachine')}
              </Button>
            )}
            <Button
              variant="primary"
              onClick={() => setReportFor('any')}
              icon={<TriangleAlert size={18} aria-hidden="true" />}
            >
              {t('floor.report')}
            </Button>
          </>
        }
      />

      {floor.isPending && <Skeleton lines={3} height="9rem" />}
      {floor.isError && <ErrorState error={floor.error} onRetry={() => void floor.refetch()} />}

      {floor.data && (
        <>
          <div className="kpis kpis--compact">
            <div className={`kpi${down ? ' kpi--alert' : ''}`}>
              <span className="kpi__label">{t('floor.summaryDown')}</span>
              <span className="kpi__value">{down}</span>
            </div>
            <div className="kpi">
              <span className="kpi__label">{t('floor.summaryRunning')}</span>
              <span className="kpi__value">{machines.length - down}</span>
            </div>
            <div className="kpi">
              <span className="kpi__label">{t('floor.summaryOpen')}</span>
              <span className="kpi__value">{openJobs}</span>
            </div>
          </div>

          {isSupervisor && (
            <label className="check">
              <input
                type="checkbox"
                checked={showRetired}
                onChange={(event) => setShowRetired(event.target.checked)}
              />
              {t('floor.showRetired')}
            </label>
          )}

          {floor.data.length === 0 && <Empty>{t('floor.emptyAll')}</Empty>}

          {floor.data.map((line) => (
            <section key={line.id} aria-labelledby={`line-${line.id}`}>
              <div className="line-head">
                <CodePlate>{line.code}</CodePlate>
                <h2 id={`line-${line.id}`}>{name(line)}</h2>
                <span className="line-head__rule" aria-hidden="true" />
              </div>
              {line.machines.length === 0 ? (
                <Empty inline>{t('floor.empty')}</Empty>
              ) : (
                <ul className="plates">
                  {byUrgency(line.machines).map((machine, i) => (
                    <MachinePlate
                      key={machine.id}
                      machine={machine}
                      index={i}
                      onReport={() => setReportFor(machine.id)}
                      onEdit={isSupervisor ? () => setEditing(machine) : undefined}
                    />
                  ))}
                </ul>
              )}
            </section>
          ))}
        </>
      )}

      <ReportFaultDialog
        open={reportFor !== null}
        onClose={() => setReportFor(null)}
        machineId={typeof reportFor === 'number' ? reportFor : undefined}
      />
      <MachineDialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        lines={floor.data ?? []}
        machine={editing && editing !== 'new' ? editing : undefined}
      />
    </>
  );
}

/** Stopped machines first, then by code: the plate that needs attention leads its line. */
function byUrgency(machines: Machine[]): Machine[] {
  return [...machines].sort(
    (a, b) => Number(Boolean(b.activeStop)) - Number(Boolean(a.activeStop)) || a.code.localeCompare(b.code),
  );
}

function MachinePlate({
  machine,
  index,
  onReport,
  onEdit,
}: {
  machine: Machine;
  index: number;
  onReport: () => void;
  onEdit?: () => void;
}) {
  const { t, name } = useI18n();
  const stop = machine.activeStop;
  const state = !machine.isActive ? 'retired' : stop ? 'down' : 'running';

  return (
    <li className={`plate plate--${state}`} style={{ '--i': index } as React.CSSProperties}>
      {stop && <div className="plate__hazard" aria-hidden="true" />}
      <div className="plate__top">
        <CodePlate>{machine.code}</CodePlate>
        <span className="plate__state">
          <span
            className={`lamp${state === 'down' ? ' lamp--down' : state === 'retired' ? ' lamp--off' : ''}`}
            aria-hidden="true"
          />
          {state === 'retired' ? t('floor.retired') : state === 'down' ? t('floor.down') : t('floor.running')}
        </span>
      </div>
      <h3 className="plate__name">{name(machine)}</h3>

      {stop && (
        <Link className="plate__stop" to={`/orders/${stop.workOrderId}`}>
          <span className="plate__stop-label">{t('floor.downFor')}</span>
          <DowntimeClock since={stop.since} className="plate__clock" />
          <span className="plate__stop-title">{stop.title}</span>
          <span className="plate__stop-who">
            {stop.assigneeName ? t('floor.assignedTo', { name: stop.assigneeName }) : t('floor.unassigned')}
          </span>
        </Link>
      )}

      <div className="plate__foot">
        <span className="plate__jobs">
          {machine.openOrders > 0 ? (
            <Link to={`/orders?q=${encodeURIComponent(machine.code)}`}>
              {t('floor.openOrders', { n: machine.openOrders })}
            </Link>
          ) : (
            t('floor.noOpen')
          )}
        </span>
        <span className="plate__actions">
          {onEdit && (
            <Button
              size="small"
              variant="quiet"
              onClick={onEdit}
              aria-label={t('floor.editMachine', { code: machine.code })}
              icon={<Pencil size={15} aria-hidden="true" />}
            />
          )}
          {machine.isActive && (
            <Button
              size="small"
              variant="quiet"
              onClick={onReport}
              aria-label={t('floor.reportOn', { code: machine.code })}
              icon={<Wrench size={15} aria-hidden="true" />}
            >
              {t('floor.report')}
            </Button>
          )}
        </span>
      </div>
    </li>
  );
}
