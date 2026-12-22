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
  contentStyle: { background: 'var(--surface)', border: '1px solid var(--rule-strong)', borderRadius: 10, boxShadow: 'var(--shadow-card)', fontSize: 12, color: 'var(--ink)' },
  labelStyle: { color: 'var(--muted)' },
  itemStyle: { color: 'var(--ink)' },
  cursor: { fill: 'var(--surface-2)' },
} as const;

type Fmt = (v: number) => string;

function Frame({ label, height = 240, children }: { label: string; height?: number; children: ReactNode }) {
  return (
    // A group, not an image: the chart inside is keyboard operable (arrow keys move the tooltip).
    <div role="group" aria-label={label} style={{ height }} className="w-full min-w-0">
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

export function IncomeExpenseBars({
  data,
  money,
  compact,
  label,
  onSelect,
}: {
  data: { label: string; income: number; spending: number }[];
  money: Fmt;
  compact: Fmt;
  label: string;
  /** Pointer drill-down. Callers also offer the same action as a button. */
  onSelect?: (index: number) => void;
}) {
  const bar = { onClick: onSelect ? (_: unknown, i: number) => onSelect(i) : undefined, cursor: onSelect ? 'pointer' : undefined, maxBarSize: 28 };
  return (
    <Frame label={label}>
      <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barGap={2}>
        <CartesianGrid stroke="var(--rule)" strokeDasharray="2 4" vertical={false} />
        <XAxis dataKey="label" {...axis} minTickGap={12} />
        <YAxis {...axis} tickFormatter={compact} width={64} />
        <Tooltip {...tooltipStyle} formatter={(v, n) => [money(Number(v)), n === 'income' ? 'Income' : 'Spending']} />
        <Legend formatter={(v) => (v === 'income' ? 'Income' : 'Spending')} wrapperStyle={{ fontSize: 12 }} />
        <Bar dataKey="income" fill="var(--chart-5)" radius={[4, 4, 0, 0]} isAnimationActive={false} {...bar} />
        <Bar dataKey="spending" fill="var(--chart-2)" radius={[4, 4, 0, 0]} isAnimationActive={false} {...bar} />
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
  return DONUT_COLORS[i]!;
}

export function Donut({ data, money, label, onSelect }: { data: { key: string; label: string; value: number }[]; money: Fmt; label: string; onSelect?: (key: string) => void }) {
  // A category can net negative (more refunded than spent): it has no share of a ring.
  const positive = data.filter((d) => d.value > 0);
  const total = positive.reduce((s, d) => s + d.value, 0);
  // Five named slices plus a muted remainder: chart-6 sits too close to chart-2 to tell apart in a ring.
  const top = positive.slice(0, 5);
  const rest = positive.slice(top.length).reduce((s, d) => s + d.value, 0);
  const slices = rest > 0 ? [...top, { key: '', label: 'Everything else', value: rest }] : top;
  const pick = (key: string | undefined) => key && onSelect?.(key);
  return (
    // Ring and legend sit side by side only when the card itself is wide enough.
    <div className="@container">
    <div className="flex flex-col items-center gap-4 @xl:flex-row">
      <div className="w-full @xl:w-[45%]">
        <Frame label={label} height={200}>
          <PieChart>
            <Pie
              data={slices}
              dataKey="value"
              nameKey="label"
              innerRadius="62%"
              outerRadius="92%"
              paddingAngle={1.5}
              stroke="var(--surface)"
              isAnimationActive={false}
              cursor={onSelect ? 'pointer' : undefined}
              onClick={(_: unknown, i: number) => pick(slices[i]?.key)}
            >
              {slices.map((s, i) => (
                <Cell key={s.key} fill={sliceColor(s.label, i, top.length)} />
              ))}
            </Pie>
            <Tooltip {...tooltipStyle} formatter={(v, n) => [money(Number(v)), String(n)]} />
          </PieChart>
        </Frame>
      </div>
      <ul className="w-full min-w-0 text-sm @xl:flex-1">
        {slices.map((s, i) => {
          const row = (
            <>
              <span className="size-2.5 shrink-0 rounded-full" style={{ background: sliceColor(s.label, i, top.length) }} aria-hidden />
              <span className="min-w-0 flex-1 truncate text-left">{s.label}</span>
              <span className="tnum text-muted">{total ? Math.round((s.value / total) * 100) : 0}%</span>
              <span className="tnum min-w-20 text-right">{money(s.value)}</span>
            </>
          );
          return (
            <li key={s.key}>
              {onSelect && s.key ? (
                <button type="button" onClick={() => pick(s.key)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-surface-2">
                  {row}
                  <span className="sr-only">, view transactions</span>
                </button>
              ) : (
                <span className="flex items-center gap-2 px-2 py-1.5">{row}</span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
    </div>
  );
}

export function HBarList({ data, money, max, onSelect }: { data: { key: string; label: string; value: number; sub?: string }[]; money: Fmt; max?: number; onSelect?: (key: string) => void }) {
  const top = max ?? Math.max(1, ...data.map((d) => d.value));
  return (
    <ul className="space-y-1">
      {data.map((d) => {
        const body = (
          <>
            <span className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 truncate">{d.label}</span>
              <span className="tnum shrink-0 font-medium">{money(d.value)}</span>
            </span>
            <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-surface-2">
              <span className="block h-full rounded-full bg-orange" style={{ width: `${Math.max(0, Math.min(100, (d.value / top) * 100))}%` }} />
            </span>
            {d.sub && <span className="mt-1 block text-xs text-muted">{d.sub}</span>}
          </>
        );
        return (
          <li key={d.key}>
            {onSelect ? (
              <button type="button" onClick={() => onSelect(d.key)} className="block w-full rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-surface-2">
                {body}
                <span className="sr-only">View transactions</span>
              </button>
            ) : (
              <div className="px-2 py-1.5">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
