import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart,
  Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { ERP_PIPELINE_STAGES, opportunityStageLabel } from '@/lib/erpPipeline';
import { inrShort, titleCase } from '@/lib/format';

const axis = {
  tick: { fill: 'var(--ink-muted)', fontSize: 11 },
  axisLine: { stroke: 'var(--line)' },
  tickLine: false as const,
};

const tooltipStyle = {
  background: '#090E1A',
  border: '1px solid #1E293B',
  borderRadius: 12,
  fontSize: 12,
  boxShadow: 'var(--shadow-lg)',
  color: '#f8fafc',
  padding: '10px 12px',
};

export const CHART_COLORS = ['#0062D1', '#38BDF8', '#10B981', '#D92D4B', '#090E1A', '#6366F1', '#F59E0B', '#64748B'];

export function PipelineChart({ data }: { data: { stage: string; count: number; value: number }[] }) {
  const order = ERP_PIPELINE_STAGES.map((s) => s.key);
  const rows = order
    .map((stage) => data.find((d) => d.stage === stage))
    .filter(Boolean)
    .map((d: any) => ({
      key: d.stage,
      stage: opportunityStageLabel(d.stage, true),
      value: d.value,
      count: d.count,
    }));
  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={rows} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
        <XAxis dataKey="stage" {...axis} interval={0} tick={{ fill: 'var(--ink-muted)', fontSize: 10 }} />
        <YAxis {...axis} tickFormatter={(v) => inrShort(v)} width={64} />
        <Tooltip
          contentStyle={tooltipStyle}
          itemStyle={{ color: '#f8fafc' }}
          labelStyle={{ color: '#94A3B8', marginBottom: 4 }}
          formatter={(v: any, _n, p: any) => [`${inrShort(v)} · ${p.payload.count} deals`, 'Pipeline']}
        />
        <Bar dataKey="value" radius={[8, 8, 0, 0]} isAnimationActive={false}>
          {rows.map((r, i) => (
            <Cell
              key={r.key}
              fill={r.key === 'won' ? '#10B981' : r.key === 'lost' ? '#D92D4B' : i % 2 === 0 ? '#0062D1' : '#38BDF8'}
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
            <stop offset="0%" stopColor="#0062D1" stopOpacity={0.55} />
            <stop offset="100%" stopColor="#0062D1" stopOpacity={0.06} />
          </linearGradient>
          <linearGradient id="collected" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#10B981" stopOpacity={0.65} />
            <stop offset="100%" stopColor="#10B981" stopOpacity={0.08} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
        <XAxis dataKey="label" {...axis} />
        <YAxis {...axis} tickFormatter={(v) => inrShort(v)} width={64} />
        <Tooltip
          contentStyle={tooltipStyle}
          itemStyle={{ color: '#f8fafc' }}
          labelStyle={{ color: '#94A3B8', marginBottom: 4 }}
          formatter={(v: any) => inrShort(v)}
        />
        <Legend wrapperStyle={{ fontSize: 11, color: 'var(--ink-muted)' }} />
        <Area type="monotone" dataKey="billed" name="Billed" stroke="#0062D1" strokeWidth={2} fill="url(#billed)" isAnimationActive={false} />
        <Area type="monotone" dataKey="collected" name="Collected" stroke="#10B981" strokeWidth={2} fill="url(#collected)" isAnimationActive={false} />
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
            <stop offset="0%" stopColor="#38BDF8" stopOpacity={0.6} />
            <stop offset="100%" stopColor="#38BDF8" stopOpacity={0.18} />
          </linearGradient>
          <linearGradient id="limeBand" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0062D1" stopOpacity={0.8} />
            <stop offset="100%" stopColor="#0062D1" stopOpacity={0.28} />
          </linearGradient>
          <linearGradient id="slateBand" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#D92D4B" stopOpacity={0.45} />
            <stop offset="100%" stopColor="#D92D4B" stopOpacity={0.14} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
        <XAxis dataKey="label" {...axis} />
        <YAxis {...axis} allowDecimals={false} />
        <Tooltip
          contentStyle={tooltipStyle}
          itemStyle={{ color: '#f8fafc', padding: '1px 0' }}
          labelStyle={{ display: 'none' }}
          cursor={{ stroke: 'var(--brand)', strokeWidth: 1.5 }}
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
        <Line type="monotone" dataKey="gross" name="Pipeline" stroke="#0062D1" strokeWidth={2.5} dot={false} isAnimationActive={false} />
        <Line type="monotone" dataKey="weighted" name="Weighted" stroke="#10B981" strokeWidth={2.5} strokeDasharray="4 3" dot={false} isAnimationActive={false} />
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
        <Bar dataKey="value" radius={[0, 8, 8, 0]} fill="#0062D1" isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}
