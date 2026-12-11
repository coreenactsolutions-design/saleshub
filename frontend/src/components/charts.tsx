import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart,
  Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { inrShort, titleCase } from '../lib/format';

const axis = {
  tick: { fill: 'var(--ink-muted)', fontSize: 11 },
  axisLine: { stroke: 'var(--line)' },
  tickLine: false as const,
};

const tooltipStyle = {
  background: 'var(--surface)',
  border: '1px solid var(--line)',
  borderRadius: 10,
  fontSize: 12,
  boxShadow: 'var(--shadow)',
  color: 'var(--ink)',
};

export const CHART_COLORS = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#14b8a6', '#f43f5e'];

export function PipelineChart({ data }: { data: { stage: string; count: number; value: number }[] }) {
  const order = ['qualification', 'discovery', 'proposal', 'negotiation', 'won', 'lost'];
  const rows = order
    .map((stage) => data.find((d) => d.stage === stage))
    .filter(Boolean)
    .map((d: any) => ({ stage: titleCase(d.stage), value: d.value, count: d.count }));
  return (
    <ResponsiveContainer width="100%" height={260}>
      <BarChart data={rows} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
        <XAxis dataKey="stage" {...axis} interval={0} angle={-18} textAnchor="end" height={48}
          tick={{ fill: 'var(--ink-muted)', fontSize: 10.5 }} />
        <YAxis {...axis} tickFormatter={(v) => inrShort(v)} width={64} />
        <Tooltip
          contentStyle={tooltipStyle}
          formatter={(v: any, _n, p: any) => [`${inrShort(v)} · ${p.payload.count} deals`, 'Pipeline']}
        />
        <Bar dataKey="value" radius={[6, 6, 0, 0]} isAnimationActive={false}>
          {rows.map((r, i) => (
            <Cell key={r.stage} fill={r.stage === 'Won' ? '#10b981' : r.stage === 'Lost' ? '#ef4444' : CHART_COLORS[i % CHART_COLORS.length]} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

export function RevenueChart({ data }: { data: { label: string; billed: number; collected: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={260}>
      <AreaChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
        <defs>
          <linearGradient id="billed" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#6366f1" stopOpacity={0.35} />
            <stop offset="100%" stopColor="#6366f1" stopOpacity={0.02} />
          </linearGradient>
          <linearGradient id="collected" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#10b981" stopOpacity={0.3} />
            <stop offset="100%" stopColor="#10b981" stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
        <XAxis dataKey="label" {...axis} />
        <YAxis {...axis} tickFormatter={(v) => inrShort(v)} width={64} />
        <Tooltip contentStyle={tooltipStyle} formatter={(v: any) => inrShort(v)} />
        <Legend wrapperStyle={{ fontSize: 11, color: 'var(--ink-muted)' }} />
        <Area type="monotone" dataKey="billed" name="Billed" stroke="#6366f1" strokeWidth={2} fill="url(#billed)" isAnimationActive={false} />
        <Area type="monotone" dataKey="collected" name="Collected" stroke="#10b981" strokeWidth={2} fill="url(#collected)" isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function DonutChart({ data, height = 220 }: { data: { name: string; value: number }[]; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <PieChart>
        <Pie data={data} dataKey="value" nameKey="name" innerRadius="58%" outerRadius="86%" paddingAngle={2} stroke="none" isAnimationActive={false}>
          {data.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
        </Pie>
        <Tooltip contentStyle={tooltipStyle} />
        <Legend wrapperStyle={{ fontSize: 11, color: 'var(--ink-muted)' }} />
      </PieChart>
    </ResponsiveContainer>
  );
}

export function ForecastChart({ data }: { data: { month: string; gross: number; weighted: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <LineChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
        <XAxis dataKey="month" {...axis} />
        <YAxis {...axis} tickFormatter={(v) => inrShort(v)} width={64} />
        <Tooltip contentStyle={tooltipStyle} formatter={(v: any) => inrShort(v)} />
        <Legend wrapperStyle={{ fontSize: 11, color: 'var(--ink-muted)' }} />
        <Line type="monotone" dataKey="gross" name="Pipeline" stroke="#6366f1" strokeWidth={2} dot={false} isAnimationActive={false} />
        <Line type="monotone" dataKey="weighted" name="Weighted" stroke="#f59e0b" strokeWidth={2} strokeDasharray="4 3" dot={false} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  );
}

export function HorizontalBars({ data, height = 240 }: { data: { label: string; value: number }[]; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" horizontal={false} />
        <XAxis type="number" {...axis} tickFormatter={(v) => inrShort(v)} />
        <YAxis type="category" dataKey="label" {...axis} width={120} />
        <Tooltip contentStyle={tooltipStyle} formatter={(v: any) => inrShort(v)} />
        <Bar dataKey="value" radius={[0, 6, 6, 0]} fill="#6366f1" isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}
