import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart,
  Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { inrShort, titleCase } from '@/lib/format';

const axis = {
  tick: { fill: 'var(--ink-muted)', fontSize: 11 },
  axisLine: { stroke: 'var(--line)' },
  tickLine: false as const,
};

const tooltipStyle = {
  background: '#212327',
  border: 'none',
  borderRadius: 12,
  fontSize: 12,
  boxShadow: 'var(--shadow-lg)',
  color: '#f8fafc',
  padding: '10px 12px',
};

export const CHART_COLORS = ['#6b9df2', '#b9e458', '#f6cc46', '#212327', '#8ab4f8', '#4e80e6', '#a3d63e', '#9ca3af'];

export function PipelineChart({ data }: { data: { stage: string; count: number; value: number }[] }) {
  const order = ['qualification', 'discovery', 'proposal', 'negotiation', 'won', 'lost'];
  const rows = order
    .map((stage) => data.find((d) => d.stage === stage))
    .filter(Boolean)
    .map((d: any) => ({ stage: titleCase(d.stage), value: d.value, count: d.count }));
  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={rows} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
        <XAxis dataKey="stage" {...axis} interval={0} tick={{ fill: 'var(--ink-muted)', fontSize: 10.5 }} />
        <YAxis {...axis} tickFormatter={(v) => inrShort(v)} width={64} />
        <Tooltip
          contentStyle={tooltipStyle}
          itemStyle={{ color: '#f8fafc' }}
          labelStyle={{ color: '#9ca3af', marginBottom: 4 }}
          formatter={(v: any, _n, p: any) => [`${inrShort(v)} · ${p.payload.count} deals`, 'Pipeline']}
        />
        <Bar dataKey="value" radius={[8, 8, 0, 0]} isAnimationActive={false}>
          {rows.map((r, i) => (
            <Cell
              key={r.stage}
              fill={r.stage === 'Won' ? '#b9e458' : r.stage === 'Lost' ? '#e57373' : i % 2 === 0 ? '#6b9df2' : '#8ab4f8'}
            />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

export function RevenueChart({ data }: { data: { label: string; billed: number; collected: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <AreaChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
        <defs>
          <linearGradient id="billed" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#8ab4f8" stopOpacity={0.65} />
            <stop offset="100%" stopColor="#8ab4f8" stopOpacity={0.08} />
          </linearGradient>
          <linearGradient id="collected" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#b9e458" stopOpacity={0.85} />
            <stop offset="100%" stopColor="#b9e458" stopOpacity={0.12} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
        <XAxis dataKey="label" {...axis} />
        <YAxis {...axis} tickFormatter={(v) => inrShort(v)} width={64} />
        <Tooltip
          contentStyle={tooltipStyle}
          itemStyle={{ color: '#f8fafc' }}
          labelStyle={{ color: '#9ca3af', marginBottom: 4 }}
          formatter={(v: any) => inrShort(v)}
        />
        <Legend wrapperStyle={{ fontSize: 11, color: 'var(--ink-muted)' }} />
        <Area type="monotone" dataKey="billed" name="Billed" stroke="#6b9df2" strokeWidth={2} fill="url(#billed)" isAnimationActive={false} />
        <Area type="monotone" dataKey="collected" name="Collected" stroke="#97ca2e" strokeWidth={2} fill="url(#collected)" isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function StackedMomentumChart({
  data,
}: {
  data: { label: string; primary: number; secondary: number; tertiary: number }[];
}) {
  return (
    <ResponsiveContainer width="100%" height={188}>
      <AreaChart data={data} margin={{ top: 10, right: 8, left: -24, bottom: 0 }}>
        <defs>
          <linearGradient id="skyBand" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#8ab4f8" stopOpacity={0.65} />
            <stop offset="100%" stopColor="#8ab4f8" stopOpacity={0.28} />
          </linearGradient>
          <linearGradient id="limeBand" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#b9e458" stopOpacity={0.92} />
            <stop offset="100%" stopColor="#b9e458" stopOpacity={0.55} />
          </linearGradient>
          <linearGradient id="slateBand" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#4e80e6" stopOpacity={0.5} />
            <stop offset="100%" stopColor="#4e80e6" stopOpacity={0.2} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
        <XAxis dataKey="label" {...axis} />
        <YAxis {...axis} allowDecimals={false} />
        <Tooltip
          contentStyle={tooltipStyle}
          itemStyle={{ color: '#f8fafc', padding: '1px 0' }}
          labelStyle={{ display: 'none' }}
          cursor={{ stroke: 'var(--ink)', strokeWidth: 1.5 }}
        />
        <Area type="linear" dataKey="primary" name="Inbound" stroke="none" fill="url(#skyBand)" isAnimationActive={false} />
        <Area type="linear" dataKey="secondary" name="Active deals" stroke="none" fill="url(#limeBand)" isAnimationActive={false} />
        <Area type="linear" dataKey="tertiary" name="Referrals" stroke="none" fill="url(#slateBand)" isAnimationActive={false} />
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
        <Tooltip contentStyle={tooltipStyle} itemStyle={{ color: '#f8fafc' }} />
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
        <Tooltip contentStyle={tooltipStyle} itemStyle={{ color: '#f8fafc' }} formatter={(v: any) => inrShort(v)} />
        <Legend wrapperStyle={{ fontSize: 11, color: 'var(--ink-muted)' }} />
        <Line type="monotone" dataKey="gross" name="Pipeline" stroke="#6b9df2" strokeWidth={2.5} dot={false} isAnimationActive={false} />
        <Line type="monotone" dataKey="weighted" name="Weighted" stroke="#97ca2e" strokeWidth={2.5} strokeDasharray="4 3" dot={false} isAnimationActive={false} />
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
        <Tooltip contentStyle={tooltipStyle} itemStyle={{ color: '#f8fafc' }} formatter={(v: any) => inrShort(v)} />
        <Bar dataKey="value" radius={[0, 8, 8, 0]} fill="#6b9df2" isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}
