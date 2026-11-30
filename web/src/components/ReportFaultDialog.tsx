import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CircleAlert } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { api, ApiError, PRIORITIES, type Priority } from '../lib/api';
import { orderRef } from '../lib/format';
import { formValues, isFormLevelError, useFieldErrors } from '../lib/forms';
import { useI18n } from '../lib/i18n';
import { useFloor } from './AppShell';
import { Dialog } from './Dialog';
import { Field } from './Field';
import { useToast } from './Toasts';
import { Button } from './ui';

/** The one form every person on the floor uses: "something is wrong with this machine". */
export function ReportFaultDialog({
  open,
  onClose,
  machineId,
}: {
  open: boolean;
  onClose: () => void;
  machineId?: number;
}) {
  const { t } = useI18n();
  return (
    <Dialog open={open} onClose={onClose} title={t('report.title')}>
      <ReportForm onClose={onClose} machineId={machineId} />
    </Dialog>
  );
}

function ReportForm({ onClose, machineId }: { onClose: () => void; machineId?: number }) {
  const { t, name, errorText } = useI18n();
  const floor = useFloor();
  const navigate = useNavigate();
  const notify = useToast();
  const queryClient = useQueryClient();
  const fields = useFieldErrors(t);
  const [stops, setStops] = useState(false);

  const report = useMutation({
    mutationFn: api.reportFault,
    onSuccess: ({ workOrder }) => {
      void queryClient.invalidateQueries();
      notify(t('report.done', { ref: orderRef(workOrder.id) }));
      onClose();
      void navigate(`/orders/${workOrder.id}`);
    },
    onError: fields.fromServer,
  });

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!fields.check(event.currentTarget)) return;
    const values = formValues(event.currentTarget);
    report.mutate({
      machineId: Number(values.machineId),
      title: values.title!,
      description: values.description ?? '',
      priority: values.priority as Priority,
      stopsLine: stops,
    });
  };

  const existing =
    report.error instanceof ApiError && report.error.code === 'machine_already_down'
      ? (report.error.details.workOrderId as number | undefined)
      : undefined;

  return (
    <form className="form" noValidate onSubmit={submit} onInput={fields.onInput}>
      <Field label={t('report.machine')} name="machineId" error={fields.errors.machineId}>
        {(control) => (
          <select
            className="select"
            required
            defaultValue={machineId ?? ''}
            autoFocus={!machineId}
            {...control}
          >
            <option value="" disabled>
              {t('report.pickMachine')}
            </option>
            {floor.data?.map((line) => (
              <optgroup key={line.id} label={`${line.code} · ${name(line)}`}>
                {line.machines
                  .filter((machine) => machine.isActive)
                  .map((machine) => (
                    <option key={machine.id} value={machine.id}>
                      {machine.code} · {name(machine)}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        )}
      </Field>

      <Field label={t('report.what')} name="title" hint={t('report.whatHint')} error={fields.errors.title}>
        {(control) => (
          <input
            className="input"
            required
            minLength={3}
            maxLength={140}
            autoComplete="off"
            autoFocus={Boolean(machineId)}
            {...control}
          />
        )}
      </Field>

      <Field label={t('report.details')} name="description" optional error={fields.errors.description}>
        {(control) => <textarea className="textarea" maxLength={2000} {...control} />}
      </Field>

      <label className="switch-card">
        <input type="checkbox" checked={stops} onChange={(event) => setStops(event.target.checked)} />
        <strong>{t('report.stops')}</strong>
        <span>{t('report.stopsHint')}</span>
      </label>

      <Field label={t('report.priority')} name="priority" error={fields.errors.priority}>
        {(control) => (
          // Remount on toggle so a stoppage starts at "high" without overriding a later manual choice.
          <select
            className="select"
            key={String(stops)}
            defaultValue={stops ? 'high' : 'medium'}
            {...control}
          >
            {PRIORITIES.map((priority) => (
              <option key={priority} value={priority}>
                {t(`enums.priority.${priority}`)}
              </option>
            ))}
          </select>
        )}
      </Field>

      {isFormLevelError(report.error) && (
        <div className="alert" role="alert">
          <CircleAlert size={18} aria-hidden="true" />
          <div>
            <p>{errorText(report.error)}</p>
            {existing && (
              <p>
                <Link to={`/orders/${existing}`} onClick={onClose}>
                  {t('report.openExisting')} ({orderRef(existing)})
                </Link>
              </p>
            )}
          </div>
        </div>
      )}

      <div className="form__actions">
        <Button variant="quiet" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" variant="primary" busy={report.isPending}>
          {t('report.submit')}
        </Button>
      </div>
    </form>
  );
}
