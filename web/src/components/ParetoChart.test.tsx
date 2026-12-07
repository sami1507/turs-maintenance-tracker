import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Insights } from '../lib/api';
import { ParetoChart } from './ParetoChart';

const rows: Insights['byMachine'] = [
  {
    machineId: 1,
    code: 'FW-01',
    nameAr: 'آلة التغليف',
    nameEn: 'Flow wrapper',
    minutes: 847,
    stops: 13,
    cumulativePct: 47.5,
  },
  {
    machineId: 3,
    code: 'CT-03',
    nameAr: 'آلة الكراتين',
    nameEn: 'Cartoner',
    minutes: 346,
    stops: 10,
    cumulativePct: 66.9,
  },
  {
    machineId: 7,
    code: 'OV-11',
    nameAr: 'الفرن',
    nameEn: 'Oven',
    minutes: 250,
    stops: 4,
    cumulativePct: 80.9,
  },
  {
    machineId: 2,
    code: 'MW-02',
    nameAr: 'الميزان',
    nameEn: 'Weigher',
    minutes: 341,
    stops: 5,
    cumulativePct: 100,
  },
];

describe('ParetoChart', () => {
  it('draws one bar per machine and highlights the vital few', () => {
    const { container } = render(
      <ParetoChart
        rows={rows}
        title="Downtime by machine"
        description="3 of 4 machines cause 81%."
        barLabel={(row) => `bar ${row.code} ${row.stops}`}
      />,
    );
    expect(
      screen.getByRole('img', { name: /Downtime by machine\. 3 of 4 machines cause 81%\./ }),
    ).toBeInTheDocument();
    expect(container.querySelectorAll('.pareto__bar')).toHaveLength(4);
    // 47.5 → 66.9 → 80.9 crosses the 80% line at the third machine.
    expect(container.querySelectorAll('.pareto__bar--vital')).toHaveLength(3);
    expect(container.querySelectorAll('.pareto__dot')).toHaveLength(4);
    expect(screen.getByText('FW-01')).toBeInTheDocument();
    expect(screen.getByText('847')).toBeInTheDocument();
    // Each bar's hover text comes from the caller, so it is in the reader's language.
    expect([...container.querySelectorAll('.pareto__bar title')].map((n) => n.textContent)).toEqual([
      'bar FW-01 13',
      'bar CT-03 10',
      'bar OV-11 4',
      'bar MW-02 5',
    ]);
  });

  it('keeps every bar inside the plot area', () => {
    const { container } = render(<ParetoChart rows={rows} title="t" description="d" barLabel={() => ''} />);
    for (const bar of container.querySelectorAll('.pareto__bar')) {
      const y = Number(bar.getAttribute('y'));
      const height = Number(bar.getAttribute('height'));
      expect(y).toBeGreaterThanOrEqual(24);
      expect(y + height).toBeCloseTo(266, 0); // all bars stand on the same baseline
    }
  });
});
