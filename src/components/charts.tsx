/** Recharts wrappers themed with the DevFoundy chart tokens (light and dark). */
import type { ReactNode } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

export const CHART_COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)', 'var(--chart-6)', 'var(--muted)'];

const axis = { stroke: 'var(--rule)', tick: { fill: 'var(--muted)', fontSize: 11 }, tickLine: false } as const;
const tooltipStyle = {
  contentStyle: { background: 'var(--surface)', border: '1px solid var(--rule-strong)', borderRadius: 3, fontSize: 12, color: 'var(--ink)' },
  labelStyle: { color: 'var(--muted)' },
  cursor: { fill: 'var(--surface-2)' },
} as const;

type Fmt = (v: number) => string;

function Frame({ label, height = 240, children }: { label: string; height?: number; children: ReactNode }) {
  return (
    <div role="img" aria-label={label} style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        {children as React.ReactElement}
      </ResponsiveContainer>
    </div>
  );
}

export function BalanceLine({ data, money, compact, label }: { data: { label: string; value: number }[]; money: Fmt; compact: Fmt; label: string }) {
  return (
    <Frame label={label}>
      <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid stroke="var(--rule)" strokeDasharray="2 4" vertical={false} />
        <XAxis dataKey="label" {...axis} minTickGap={24} />
        <YAxis {...axis} tickFormatter={compact} width={64} />
        <Tooltip {...tooltipStyle} formatter={(v) => [money(Number(v)), 'Balance']} />
        <ReferenceLine y={0} stroke="var(--rule-strong)" />
        <Line type="monotone" dataKey="value" stroke="var(--chart-1)" strokeWidth={2} dot={false} isAnimationActive={false} />
      </LineChart>
    </Frame>
  );
}

export function IncomeExpenseBars({ data, money, compact, label }: { data: { label: string; income: number; spending: number }[]; money: Fmt; compact: Fmt; label: string }) {
  return (
    <Frame label={label}>
      <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barGap={2}>
        <CartesianGrid stroke="var(--rule)" strokeDasharray="2 4" vertical={false} />
        <XAxis dataKey="label" {...axis} minTickGap={12} />
        <YAxis {...axis} tickFormatter={compact} width={64} />
        <Tooltip {...tooltipStyle} formatter={(v, n) => [money(Number(v)), n === 'income' ? 'Income' : 'Spending']} />
        <Legend formatter={(v) => (v === 'income' ? 'Income' : 'Spending')} wrapperStyle={{ fontSize: 12 }} />
        <Bar dataKey="income" fill="var(--chart-5)" radius={[2, 2, 0, 0]} isAnimationActive={false} />
        <Bar dataKey="spending" fill="var(--chart-2)" radius={[2, 2, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </Frame>
  );
}

export function CashFlowArea({ data, money, compact, label }: { data: { label: string; net: number }[]; money: Fmt; compact: Fmt; label: string }) {
  return (
    <Frame label={label}>
      <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid stroke="var(--rule)" strokeDasharray="2 4" vertical={false} />
        <XAxis dataKey="label" {...axis} minTickGap={12} />
        <YAxis {...axis} tickFormatter={compact} width={64} />
        <Tooltip {...tooltipStyle} formatter={(v) => [money(Number(v)), 'Net cash flow']} />
        <ReferenceLine y={0} stroke="var(--rule-strong)" />
        <Area type="monotone" dataKey="net" stroke="var(--chart-1)" fill="var(--wash)" strokeWidth={2} isAnimationActive={false} />
      </AreaChart>
    </Frame>
  );
}

const DONUT_COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)'];
function sliceColor(label: string, i: number, named: number): string {
  if (i >= named || label === 'Uncategorised') return 'var(--muted)';
  return i < DONUT_COLORS.length ? DONUT_COLORS[i]! : 'var(--chart-6)';
}

export function Donut({ data, money, label }: { data: { label: string; value: number }[]; money: Fmt; label: string }) {
  const total = data.reduce((s, d) => s + d.value, 0);
  // Five named slices plus a muted remainder: chart-6 sits too close to chart-1 to tell apart in a ring.
  const top = data.length > 6 ? data.slice(0, 5) : data.slice(0, 6);
  const rest = data.slice(top.length).reduce((s, d) => s + d.value, 0);
  const slices = rest > 0 ? [...top, { label: 'Everything else', value: rest }] : top;
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row">
      <Frame label={label} height={200}>
        <PieChart>
          <Pie data={slices} dataKey="value" nameKey="label" innerRadius="58%" outerRadius="92%" paddingAngle={1} stroke="var(--surface)" isAnimationActive={false}>
            {slices.map((s, i) => (
              <Cell key={i} fill={sliceColor(s.label, i, top.length)} />
            ))}
          </Pie>
          <Tooltip {...tooltipStyle} formatter={(v, n) => [money(Number(v)), String(n)]} />
        </PieChart>
      </Frame>
      <ul className="w-full min-w-0 space-y-1.5 text-sm sm:max-w-[55%]">
        {slices.map((s, i) => (
          <li key={s.label} className="flex items-center gap-2">
            <span className="size-2.5 shrink-0 rounded-[1px]" style={{ background: sliceColor(s.label, i, top.length) }} aria-hidden />
            <span className="min-w-0 flex-1 truncate">{s.label}</span>
            <span className="tnum text-muted">{total ? Math.round((s.value / total) * 100) : 0}%</span>
            <span className="tnum w-24 text-right">{money(s.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function HBarList({ data, money, max }: { data: { label: string; value: number; sub?: string }[]; money: Fmt; max?: number }) {
  const top = max ?? Math.max(1, ...data.map((d) => d.value));
  return (
    <ul className="space-y-2.5">
      {data.map((d) => (
        <li key={d.label}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate">{d.label}</span>
            <span className="tnum shrink-0">{money(d.value)}</span>
          </div>
          <div className="mt-1 h-1.5 rounded-[1px] bg-surface-2">
            <div className="h-full rounded-[1px] bg-blue" style={{ width: `${Math.max(2, (d.value / top) * 100)}%` }} />
          </div>
          {d.sub && <p className="mt-0.5 text-xs text-muted">{d.sub}</p>}
        </li>
      ))}
    </ul>
  );
}
