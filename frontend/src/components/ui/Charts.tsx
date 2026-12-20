import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart,
  Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { ERP_PIPELINE_STAGES, opportunityStageLabel } from '@/lib/erpPipeline';
import { inrShort, titleCase } from '@/lib/format';

const axis = {
  tick: { fill: 'var(--ink-3)', fontSize: 11, fontFamily: 'var(--mono)' },
  axisLine: { stroke: 'var(--line-strong)' },
  tickLine: false as const,
};

const tooltipStyle = {
  background: 'var(--ink)',
  border: '1px solid var(--ink)',
  borderRadius: 6,
  fontSize: 12,
  boxShadow: 'var(--shadow)',
  color: 'var(--paper)',
  padding: '8px 11px',
};

export const CHART_COLORS = [
  'var(--violet)',
  'var(--vermilion)',
  'var(--magenta)',
  'var(--ink)',
  'var(--neutral-data)',
];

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
  const stagePalette = ['var(--violet)', 'var(--vermilion)', 'var(--magenta)', 'var(--ink)'];
  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={rows} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
        <CartesianGrid strokeDasharray="2 3" stroke="var(--line)" vertical={false} />
        <XAxis dataKey="stage" {...axis} interval={0} tick={{ fill: 'var(--ink-3)', fontSize: 10, fontFamily: 'var(--mono)' }} />
        <YAxis {...axis} tickFormatter={(v) => inrShort(v)} width={64} />
        <Tooltip
          contentStyle={tooltipStyle}
          itemStyle={{ color: 'var(--paper)' }}
          labelStyle={{ color: 'var(--neutral-data)', marginBottom: 4, fontFamily: 'var(--mono)', fontSize: 11 }}
          cursor={{ fill: 'var(--surface-3)', opacity: 0.7 }}
          formatter={(v: any, _n, p: any) => [`${inrShort(v)} · ${p.payload.count} deals`, 'Pipeline']}
        />
        <Bar dataKey="value" radius={[2, 2, 0, 0]} isAnimationActive={false}>
          {rows.map((r, i) => (
            <Cell
              key={r.key}
              fill={
                r.key === 'won'
                  ? 'var(--ink)'
                  : r.key === 'lost'
                    ? 'var(--neutral-data)'
                    : stagePalette[i % 3]
              }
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
            <stop offset="0%" stopColor="var(--violet)" stopOpacity={0.28} />
            <stop offset="100%" stopColor="var(--violet)" stopOpacity={0.02} />
          </linearGradient>
          <linearGradient id="collected" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--vermilion)" stopOpacity={0.26} />
            <stop offset="100%" stopColor="var(--vermilion)" stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="2 3" stroke="var(--line)" vertical={false} />
        <XAxis dataKey="label" {...axis} />
        <YAxis {...axis} tickFormatter={(v) => inrShort(v)} width={64} />
        <Tooltip
          contentStyle={tooltipStyle}
          itemStyle={{ color: 'var(--paper)' }}
          labelStyle={{ color: 'var(--neutral-data)', marginBottom: 4, fontFamily: 'var(--mono)', fontSize: 11 }}
          formatter={(v: any) => inrShort(v)}
        />
        <Legend wrapperStyle={{ fontSize: 11, color: 'var(--ink-3)', fontFamily: 'var(--mono)' }} />
        <Area type="monotone" dataKey="billed" name="Billed" stroke="var(--violet)" strokeWidth={2} fill="url(#billed)" isAnimationActive={false} />
        <Area type="monotone" dataKey="collected" name="Collected" stroke="var(--vermilion)" strokeWidth={2} fill="url(#collected)" isAnimationActive={false} />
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
            <stop offset="0%" stopColor="var(--violet)" stopOpacity={0.38} />
            <stop offset="100%" stopColor="var(--violet)" stopOpacity={0.08} />
          </linearGradient>
          <linearGradient id="limeBand" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--vermilion)" stopOpacity={0.36} />
            <stop offset="100%" stopColor="var(--vermilion)" stopOpacity={0.08} />
          </linearGradient>
          <linearGradient id="slateBand" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--magenta)" stopOpacity={0.34} />
            <stop offset="100%" stopColor="var(--magenta)" stopOpacity={0.06} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="2 3" stroke="var(--line)" vertical={false} />
        <XAxis dataKey="label" {...axis} />
        <YAxis {...axis} allowDecimals={false} />
        <Tooltip
          contentStyle={tooltipStyle}
          itemStyle={{ color: 'var(--paper)', padding: '1px 0' }}
          labelStyle={{ display: 'none' }}
          cursor={{ stroke: 'var(--ink)', strokeWidth: 1 }}
        />
        <Area type="linear" dataKey="primary" name="Inbound" stroke="var(--violet)" strokeWidth={1.5} fill="url(#skyBand)" isAnimationActive={false} />
        <Area type="linear" dataKey="secondary" name="Active deals" stroke="var(--vermilion)" strokeWidth={1.5} fill="url(#limeBand)" isAnimationActive={false} />
        <Area type="linear" dataKey="tertiary" name="Referrals" stroke="var(--magenta)" strokeWidth={1.5} fill="url(#slateBand)" isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function DonutChart({ data, height = 220 }: { data: { name: string; value: number }[]; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <PieChart>
        <Pie data={data} dataKey="value" nameKey="name" innerRadius="56%" outerRadius="84%" paddingAngle={1.5} stroke="var(--surface)" strokeWidth={1.5} isAnimationActive={false}>
          {data.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
        </Pie>
        <Tooltip contentStyle={tooltipStyle} itemStyle={{ color: 'var(--paper)' }} />
        <Legend wrapperStyle={{ fontSize: 11, color: 'var(--ink-3)', fontFamily: 'var(--mono)' }} />
      </PieChart>
    </ResponsiveContainer>
  );
}

export function ForecastChart({ data }: { data: { month: string; gross: number; weighted: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <LineChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
        <CartesianGrid strokeDasharray="2 3" stroke="var(--line)" vertical={false} />
        <XAxis dataKey="month" {...axis} />
        <YAxis {...axis} tickFormatter={(v) => inrShort(v)} width={64} />
        <Tooltip contentStyle={tooltipStyle} itemStyle={{ color: 'var(--paper)' }} labelStyle={{ color: 'var(--neutral-data)', fontFamily: 'var(--mono)', fontSize: 11 }} formatter={(v: any) => inrShort(v)} />
        <Legend wrapperStyle={{ fontSize: 11, color: 'var(--ink-3)', fontFamily: 'var(--mono)' }} />
        <Line type="monotone" dataKey="gross" name="Pipeline" stroke="var(--violet)" strokeWidth={2.25} dot={{ r: 3, fill: 'var(--violet)', strokeWidth: 0 }} activeDot={{ r: 5 }} isAnimationActive={false} />
        <Line type="monotone" dataKey="weighted" name="Weighted" stroke="var(--magenta)" strokeWidth={2.25} strokeDasharray="4 3" dot={{ r: 3, fill: 'var(--magenta)', strokeWidth: 0 }} activeDot={{ r: 5 }} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  );
}

export function HorizontalBars({ data, height = 240 }: { data: { label: string; value: number }[]; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 0 }}>
        <CartesianGrid strokeDasharray="2 3" stroke="var(--line)" horizontal={false} />
        <XAxis type="number" {...axis} tickFormatter={(v) => inrShort(v)} />
        <YAxis type="category" dataKey="label" {...axis} width={120} />
        <Tooltip contentStyle={tooltipStyle} itemStyle={{ color: 'var(--paper)' }} labelStyle={{ color: 'var(--neutral-data)', fontFamily: 'var(--mono)', fontSize: 11 }} cursor={{ fill: 'var(--surface-3)', opacity: 0.7 }} formatter={(v: any) => inrShort(v)} />
        <Bar dataKey="value" radius={[0, 2, 2, 0]} isAnimationActive={false}>
          {data.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
