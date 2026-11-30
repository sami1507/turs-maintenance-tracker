import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { ApiError } from './api';
import { ar, en } from './dictionary';
import { I18nProvider, translate, useI18n } from './i18n';

/** Flatten a nested dictionary into `path → text`. */
function flatten(node: object, prefix = ''): Record<string, string> {
  return Object.entries(node).reduce<Record<string, string>>((out, [key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === 'string'
      ? { ...out, [path]: value }
      : { ...out, ...flatten(value as object, path) };
  }, {});
}
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('dictionaries', () => {
  const english = flatten(en);
  const arabic = flatten(ar);

  it('have exactly the same keys in both languages', () => {
    expect(Object.keys(arabic).sort()).toEqual(Object.keys(english).sort());
  });

  it('use the same placeholders in both languages', () => {
    const mismatched = Object.keys(english).filter(
      (key) => placeholders(english[key]!).join() !== placeholders(arabic[key]!).join(),
    );
    expect(mismatched).toEqual([]);
  });

  it('leave no text empty or untranslated by accident', () => {
    const words = (text: string) => text.replace(/\{\w+\}/g, '');
    const same = Object.keys(english).filter(
      (key) =>
        !arabic[key]!.trim() || (arabic[key] === english[key] && /[a-z]{4,}/i.test(words(english[key]!))),
    );
    // Shared on purpose: the language names inside the switcher.
    expect(same.filter((key) => !key.startsWith('prefs.switchTo'))).toEqual([]);
  });
});

describe('translate', () => {
  it('fills placeholders and leaves unknown ones visible', () => {
    expect(translate('en', 'floor.openOrders', { n: 3 })).toBe('Open jobs: 3');
    expect(translate('ar', 'floor.openOrders', { n: 3 })).toBe('أعمال مفتوحة: 3');
    expect(translate('en', 'floor.openOrders')).toBe('Open jobs: {n}');
  });
});

function Probe() {
  const { t, locale, dir, setLocale, name, errorText } = useI18n();
  return (
    <div>
      <p data-testid="title">{t('floor.title')}</p>
      <p data-testid="machine">{name({ nameAr: 'فرن الويفر', nameEn: 'Wafer oven' })}</p>
      <p data-testid="stock">
        {errorText(new ApiError(409, 'insufficient_stock', 'Not enough.', { available: 2, requested: 6 }))}
      </p>
      <p data-testid="unknown">{errorText(new ApiError(418, 'teapot', 'Server said so.'))}</p>
      <p data-testid="crash">{errorText(new TypeError('boom'))}</p>
      <button onClick={() => setLocale(locale === 'ar' ? 'en' : 'ar')}>{dir}</button>
    </div>
  );
}

describe('I18nProvider', () => {
  it('switches language, direction and persistence together', async () => {
    render(
      <I18nProvider initial="ar">
        <Probe />
      </I18nProvider>,
    );
    expect(screen.getByTestId('title')).toHaveTextContent('الخطوط');
    expect(screen.getByTestId('machine')).toHaveTextContent('فرن الويفر');
    expect(document.documentElement).toHaveAttribute('dir', 'rtl');
    expect(document.documentElement).toHaveAttribute('lang', 'ar');

    await userEvent.click(screen.getByRole('button', { name: 'rtl' }));

    expect(screen.getByTestId('title')).toHaveTextContent('Floor');
    expect(screen.getByTestId('machine')).toHaveTextContent('Wafer oven');
    expect(document.documentElement).toHaveAttribute('dir', 'ltr');
    expect(localStorage.getItem('turs.locale')).toBe('en');
  });

  it('turns API error codes into translated, specific messages', () => {
    render(
      <I18nProvider initial="ar">
        <Probe />
      </I18nProvider>,
    );
    expect(screen.getByTestId('stock')).toHaveTextContent('الكمية غير كافية. المتوفر 2 فقط.');
    // Unknown codes fall back to the server's own message rather than hiding it.
    expect(screen.getByTestId('unknown')).toHaveTextContent('Server said so.');
    expect(screen.getByTestId('crash')).toHaveTextContent('حدث خطأ من جهتنا');
  });

  it('refuses to work outside its provider', () => {
    const quiet = () => undefined;
    window.addEventListener('error', quiet);
    expect(() => act(() => render(<Probe />))).toThrow(/I18nProvider/);
    window.removeEventListener('error', quiet);
  });
});
