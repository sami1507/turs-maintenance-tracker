import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { FormEvent } from 'react';
import { api, type Criticality, type Line, type Machine } from '../lib/api';
import { formValues, isFormLevelError, useFieldErrors } from '../lib/forms';
import { useI18n } from '../lib/i18n';
import { FLOOR_KEY } from './AppShell';
import { Dialog } from './Dialog';
import { Field } from './Field';
import { useToast } from './Toasts';
import { Button, ErrorState } from './ui';

const LEVELS: Criticality[] = ['low', 'medium', 'high'];

/** Supervisor form to add a machine, or to rename / re-rate / retire an existing one. */
export function MachineDialog({
  open,
  onClose,
  lines,
  machine,
}: {
  open: boolean;
  onClose: () => void;
  lines: Line[];
  machine?: Machine;
}) {
  const { t } = useI18n();
  const title = machine ? t('floor.editMachine', { code: machine.code }) : t('floor.addMachine');
  return (
    <Dialog open={open} onClose={onClose} title={title}>
      <MachineForm onClose={onClose} lines={lines} machine={machine} />
    </Dialog>
  );
}

function MachineForm({ onClose, lines, machine }: { onClose: () => void; lines: Line[]; machine?: Machine }) {
  const { t, name } = useI18n();
  const notify = useToast();
  const queryClient = useQueryClient();
  const fields = useFieldErrors(t);

  const save = useMutation({
    mutationFn: async (values: Record<string, string>) => {
      const shared = {
        nameAr: values.nameAr!,
        nameEn: values.nameEn!,
        criticality: values.criticality as Criticality,
      };
      if (machine) {
        await api.updateMachine(machine.id, { ...shared, isActive: values.isActive === 'on' });
        return machine.code;
      }
      const code = values.code!.toUpperCase();
      await api.createMachine({ ...shared, lineId: Number(values.lineId), code });
      return code;
    },
    onSuccess: (code) => {
      void queryClient.invalidateQueries({ queryKey: FLOOR_KEY });
      notify(t(machine ? 'machine.saved' : 'machine.created', { code }));
      onClose();
    },
    onError: fields.fromServer,
  });

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (fields.check(event.currentTarget)) save.mutate(formValues(event.currentTarget));
  };

  return (
    <form className="form" noValidate onSubmit={submit} onInput={fields.onInput}>
      {!machine && (
        <div className="form__row">
          <Field label={t('machine.line')} name="lineId" error={fields.errors.lineId}>
            {(control) => (
              <select className="select" required defaultValue={lines[0]?.id} {...control}>
                {lines.map((line) => (
                  <option key={line.id} value={line.id}>
                    {line.code} · {name(line)}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field
            label={t('machine.code')}
            name="code"
            hint={t('machine.codeHint')}
            error={fields.errors.code}
          >
            {(control) => (
              <input
                className="input input--ltr"
                required
                pattern="[A-Za-z0-9\-]{2,16}"
                autoComplete="off"
                autoCapitalize="characters"
                autoFocus
                {...control}
              />
            )}
          </Field>
        </div>
      )}
      <div className="form__row">
        <Field label={t('machine.nameAr')} name="nameAr" error={fields.errors.nameAr}>
          {(control) => (
            <input
              className="input"
              required
              minLength={2}
              maxLength={80}
              dir="rtl"
              lang="ar"
              defaultValue={machine?.nameAr}
              {...control}
            />
          )}
        </Field>
        <Field label={t('machine.nameEn')} name="nameEn" error={fields.errors.nameEn}>
          {(control) => (
            <input
              className="input"
              required
              minLength={2}
              maxLength={80}
              dir="ltr"
              lang="en"
              defaultValue={machine?.nameEn}
              {...control}
            />
          )}
        </Field>
      </div>
      <Field label={t('machine.criticality')} name="criticality">
        {(control) => (
          <select className="select" defaultValue={machine?.criticality ?? 'medium'} {...control}>
            {LEVELS.map((level) => (
              <option key={level} value={level}>
                {t(`enums.criticality.${level}`)}
              </option>
            ))}
          </select>
        )}
      </Field>
      {machine && (
        <label className="check">
          <input type="checkbox" name="isActive" defaultChecked={machine.isActive} />
          {t('machine.active')}
        </label>
      )}
      {isFormLevelError(save.error) && <ErrorState error={save.error} />}
      <div className="form__actions">
        <Button variant="quiet" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" variant="primary" busy={save.isPending}>
          {t('common.save')}
        </Button>
      </div>
    </form>
  );
}
