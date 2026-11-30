import { describe, expect, it } from 'vitest';
import { niceCeiling } from '../components/ParetoChart';
import {
  formatClock,
  formatDateTime,
  formatDay,
  formatDuration,
  formatTime,
  orderRef,
  timeAgo,
  vitalFew,
} from './format';
import { translate, type Translate } from './i18n';

const en: Translate = (key, vars) => translate('en', key, vars);
const ar: Translate = (key, vars) => translate('ar', key, vars);

describe('formatDuration', () => {
  it('uses minutes below an hour and hours above', () => {
    expect(formatDuration(0, en)).toBe('0 min');
    expect(formatDuration(59.4, en)).toBe('59 min');
    expect(formatDuration(60, en)).toBe('1 h');
    expect(formatDuration(95, en)).toBe('1 h 35 min');
  });

  it('switches to days from 48 hours', () => {
    expect(formatDuration(47 * 60 + 59, en)).toBe('47 h 59 min');
    expect(formatDuration(48 * 60, en)).toBe('2 d');
    expect(formatDuration(51 * 60 + 20, en)).toBe('2 d 3 h');
  });

  it('speaks Arabic units and never goes negative', () => {
    expect(formatDuration(95, ar)).toBe('1 س 35 د');
    expect(formatDuration(-5, ar)).toBe('0 د');
  });
});

describe('clock and dates', () => {
  it('formats elapsed time like an hour meter', () => {
    const since = '2026-11-30T10:00:00Z';
    expect(formatClock(since, Date.parse('2026-11-30T10:00:00Z'))).toBe('00:00:00');
    expect(formatClock(since, Date.parse('2026-11-30T11:02:03Z'))).toBe('01:02:03');
    expect(formatClock(since, Date.parse('2026-12-05T14:00:00Z'))).toBe('124:00:00');
    expect(formatClock(since, Date.parse('2026-11-30T09:00:00Z'))).toBe('00:00:00'); // clock skew
  });

  it('renders timestamps in the plant time zone with plain digits', () => {
    const iso = '2026-11-30T17:35:00Z';
    expect(formatDateTime(iso, 'Asia/Jerusalem')).toBe('30/11 · 19:35');
    expect(formatTime(iso, 'Asia/Jerusalem')).toBe('19:35');
    expect(formatTime('2026-11-30T22:05:00Z', 'Asia/Jerusalem')).toBe('00:05'); // 24-hour, not "24:05"
    // No bidi control characters, which would scramble the order inside RTL text.
    expect(formatDateTime(iso, 'Asia/Jerusalem')).not.toMatch(/[‎‏؜]/);
    expect(formatDay('2026-11-01')).toBe('01/11');
  });

  it('describes how long ago something happened', () => {
    const now = Date.parse('2026-11-30T12:00:00Z');
    expect(timeAgo('2026-11-30T11:59:40Z', en, now)).toBe('just now');
    expect(timeAgo('2026-11-30T11:15:00Z', en, now)).toBe('45 min ago');
    expect(timeAgo('2026-11-30T09:00:00Z', ar, now)).toBe('منذ 3 س');
  });

  it('prints work-order references with at least four digits', () => {
    expect(orderRef(7)).toBe('WO-0007');
    expect(orderRef(12345)).toBe('WO-12345');
  });
});

describe('Pareto helpers', () => {
  const rows = (...pcts: number[]) => pcts.map((cumulativePct) => ({ cumulativePct }));

  it('counts the machines needed to reach 80% of the downtime', () => {
    expect(vitalFew(rows(48, 67.6, 78, 87.3, 95, 100))).toBe(4);
    expect(vitalFew(rows(92, 100))).toBe(1);
    expect(vitalFew(rows(80, 100))).toBe(1); // exactly on the line counts
    expect(vitalFew(rows(40, 70))).toBe(2); // rounding left the total short of 80
    expect(vitalFew([])).toBe(0);
  });

  it('rounds the axis up to a tidy value', () => {
    expect(niceCeiling(847)).toBe(1000);
    expect(niceCeiling(430)).toBe(500);
    expect(niceCeiling(1240)).toBe(1500);
    expect(niceCeiling(100)).toBe(100);
    expect(niceCeiling(7)).toBe(7.5);
    expect(niceCeiling(0)).toBe(10);
  });
});
