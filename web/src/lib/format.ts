import type { Locale, Translate } from './i18n';

/** Western digits in both languages: part numbers, clocks and counts stay comparable. */
const intlLocale = (locale: Locale) => (locale === 'ar' ? 'ar-u-nu-latn' : 'en-GB');

/** `95` → "1 h 35 min" / "1 س 35 د". Rounds to whole minutes; days appear from 48 h. */
export function formatDuration(totalMinutes: number, t: Translate): string {
  const minutes = Math.max(0, Math.round(totalMinutes));
  if (minutes < 60) return `${minutes} ${t('time.m')}`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours >= 48) {
    const days = Math.floor(hours / 24);
    const h = hours % 24;
    return h ? `${days} ${t('time.d')} ${h} ${t('time.h')}` : `${days} ${t('time.d')}`;
  }
  return rest ? `${hours} ${t('time.h')} ${rest} ${t('time.m')}` : `${hours} ${t('time.h')}`;
}

/** Elapsed time as an hour-meter reading: `HH:MM:SS` (hours keep growing past 99). */
export function formatClock(since: string | Date, now: number = Date.now()): string {
  const seconds = Math.max(0, Math.floor((now - new Date(since).getTime()) / 1000));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor((seconds % 3600) / 60))}:${pad(seconds % 60)}`;
}

export function minutesSince(since: string | Date, now: number = Date.now()): number {
  return Math.max(0, (now - new Date(since).getTime()) / 60_000);
}

/**
 * Numeric date parts for `iso` in a time zone. Composed by hand on purpose:
 * Intl's Arabic patterns embed bidi control marks, which scramble the order of
 * "30/11" once the text sits inside a left-to-right run.
 */
function parts(iso: string | Date, timeZone?: string) {
  const out: Record<string, string> = {};
  const format = new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
  });
  for (const part of format.formatToParts(new Date(iso))) out[part.type] = part.value;
  return out as { day: string; month: string; hour: string; minute: string };
}

/** "30/11 · 14:05" in the plant's time zone. Render inside `.num` (left-to-right). */
export function formatDateTime(iso: string, timeZone?: string): string {
  const p = parts(iso, timeZone);
  return `${p.day}/${p.month} · ${p.hour}:${p.minute}`;
}

/** "14:05" in the plant's time zone. */
export function formatTime(iso: string, timeZone?: string): string {
  const p = parts(iso, timeZone);
  return `${p.hour}:${p.minute}`;
}

/** "30/11" for a `YYYY-MM-DD` day. */
export function formatDay(day: string): string {
  const [, month, date] = day.split('-');
  return `${date}/${month}`;
}

export function formatNumber(value: number, locale: Locale): string {
  return new Intl.NumberFormat(intlLocale(locale)).format(value);
}

/** "5 min ago" / "منذ 5 د". */
export function timeAgo(iso: string, t: Translate, now: number = Date.now()): string {
  const minutes = minutesSince(iso, now);
  return minutes < 1 ? t('time.now') : t('time.ago', { t: formatDuration(minutes, t) });
}

/** Work-order reference as printed on the floor: `WO-0042`. */
export const orderRef = (id: number) => `WO-${String(id).padStart(4, '0')}`;

/**
 * How many leading machines of a Pareto-ordered list it takes to reach
 * `threshold` percent of the total: the "vital few".
 */
export function vitalFew(rows: { cumulativePct: number }[], threshold = 80): number {
  const index = rows.findIndex((row) => row.cumulativePct >= threshold);
  return index === -1 ? rows.length : index + 1;
}
