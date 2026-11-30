import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { ApiError } from './api';
import { formValues, isFormLevelError, validateForm } from './forms';
import { translate, type Translate } from './i18n';

const t: Translate = (key, vars) => translate('en', key, vars);

function setup() {
  render(
    <form aria-label="demo">
      <input name="title" aria-label="title" required minLength={3} maxLength={10} />
      <input name="email" aria-label="email" type="email" />
      <input name="qty" aria-label="qty" type="number" min={1} max={5} step={1} required defaultValue={1} />
      <input name="sku" aria-label="sku" pattern="[A-Z0-9\-]{3,}" />
      <input aria-label="nameless" required />
      <button type="submit">go</button>
    </form>,
  );
  return screen.getByRole('form', { name: 'demo' }) as HTMLFormElement;
}

describe('validateForm', () => {
  it('reports each broken rule in the app language', async () => {
    const form = setup();
    await userEvent.type(screen.getByLabelText('title'), 'ab');
    await userEvent.type(screen.getByLabelText('email'), 'not-an-email');
    await userEvent.clear(screen.getByLabelText('qty'));
    await userEvent.type(screen.getByLabelText('qty'), '9');
    await userEvent.type(screen.getByLabelText('sku'), 'a b');

    expect(validateForm(form, t)).toEqual({
      title: 'Too short — at least 3 characters.',
      email: 'Enter an email address like name@example.com.',
      qty: 'Must be 5 or less.',
      sku: 'The format is not valid.',
    });
  });

  it('treats whitespace as empty and ignores controls without a name', async () => {
    const form = setup();
    await userEvent.type(screen.getByLabelText('title'), '     ');
    expect(validateForm(form, t)).toEqual({ title: 'This field is required.' });
  });

  it('passes a correctly filled form and returns trimmed values', async () => {
    const form = setup();
    await userEvent.type(screen.getByLabelText('title'), ' Belt slip');
    await userEvent.type(screen.getByLabelText('sku'), 'BLT-T10');
    expect(validateForm(form, t)).toEqual({});
    expect(formValues(form)).toEqual({ title: 'Belt slip', email: '', qty: '1', sku: 'BLT-T10' });
  });
});

describe('isFormLevelError', () => {
  it('keeps field validation out of the form-level alert', () => {
    expect(isFormLevelError(null)).toBe(false);
    expect(isFormLevelError(new ApiError(400, 'validation', 'Some fields are invalid.'))).toBe(false);
    expect(isFormLevelError(new ApiError(409, 'insufficient_stock', 'Not enough.'))).toBe(true);
    expect(isFormLevelError(new Error('network down'))).toBe(true);
  });
});
