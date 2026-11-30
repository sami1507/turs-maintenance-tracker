import { useCallback, useState, type FormEvent } from 'react';
import { ApiError } from './api';
import type { Translate } from './i18n';

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
export type FieldErrors = Record<string, string>;

/** Translate a control's native constraint-validation state into our own copy. */
function messageFor(control: Control, t: Translate): string {
  const v = control.validity;
  if (v.valueMissing) return t('validation.required');
  if (v.typeMismatch && control.type === 'email') return t('validation.email');
  if (v.tooShort) return t('validation.tooShort', { n: (control as HTMLInputElement).minLength });
  if (v.tooLong) return t('validation.tooLong', { n: (control as HTMLInputElement).maxLength });
  if (v.rangeUnderflow) return t('validation.min', { n: (control as HTMLInputElement).min });
  if (v.rangeOverflow) return t('validation.max', { n: (control as HTMLInputElement).max });
  if (v.badInput || v.stepMismatch) return t('validation.number');
  return t('validation.pattern');
}

/**
 * Check every named control with the browser's own constraint validation, but
 * report in the app's language instead of the browser's bubbles.
 */
export function validateForm(form: HTMLFormElement, t: Translate): FieldErrors {
  const errors: FieldErrors = {};
  for (const element of Array.from(form.elements)) {
    const control = element as Control;
    if (!control.name || !control.willValidate) continue;
    // Judge text the way the server will: trimmed. Whitespace alone is empty,
    // and a padded "ab" is still too short. (Browsers only raise `tooShort`
    // after real keystrokes, so it is checked here instead.)
    const value = typeof control.value === 'string' ? control.value.trim() : '';
    const minLength = 'minLength' in control ? control.minLength : -1;
    if (control.required && value === '') {
      errors[control.name] ??= t('validation.required');
    } else if (value !== '' && minLength > 0 && value.length < minLength) {
      errors[control.name] ??= t('validation.tooShort', { n: minLength });
    } else if (!control.validity.valid) {
      errors[control.name] ??= messageFor(control, t);
    }
  }
  return errors;
}

/**
 * Field-error state for a form: validate on submit, clear a field's error as
 * soon as the user edits it, and absorb per-field errors sent by the server.
 */
export function useFieldErrors(t: Translate) {
  const [errors, setErrors] = useState<FieldErrors>({});

  const onInput = useCallback((event: FormEvent<HTMLFormElement>) => {
    const name = (event.target as Control).name;
    if (name) setErrors((current) => (name in current ? { ...current, [name]: '' } : current));
  }, []);

  /** Returns true when the form may be submitted; otherwise focuses the first problem. */
  const check = useCallback(
    (form: HTMLFormElement): boolean => {
      const found = validateForm(form, t);
      setErrors(found);
      const first = Object.keys(found)[0];
      if (!first) return true;
      (form.elements.namedItem(first) as HTMLElement | null)?.focus();
      return false;
    },
    [t],
  );

  const fromServer = useCallback((error: unknown) => {
    if (error instanceof ApiError && error.code === 'validation') setErrors(error.fields);
  }, []);

  return { errors, onInput, check, fromServer };
}

/** Read a form's named controls as trimmed strings. */
export function formValues(form: HTMLFormElement): Record<string, string> {
  const values: Record<string, string> = {};
  new FormData(form).forEach((value, key) => {
    if (typeof value === 'string') values[key] = value.trim();
  });
  return values;
}

/** True for failures that belong in a form-level alert (field errors are shown inline). */
export function isFormLevelError(error: unknown): boolean {
  return error != null && !(error instanceof ApiError && error.code === 'validation');
}
