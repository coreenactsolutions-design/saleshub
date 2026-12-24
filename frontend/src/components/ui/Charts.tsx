import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart,
  Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { ERP_PIPELINE_STAGES, opportunityStageLabel } from '@/lib/erpPipeline';
import { inr, inrShort } from '@/lib/format';
import { useAuth } from '@/lib/auth';
import { getPaletteChartColors } from '@/lib/themePalettes';

const axis = {
  tick: { fill: 'var(--ink-3)', fontSize: 11, fontFamily: 'var(--mono)' },
  axisLine: false as const,
  tickLine: false as const,
};

const tooltipStyle = {
  background: 'var(--surface)',
  border: '1px solid var(--line)',
  borderRadius: 12,
  fontSize: 12,
  boxShadow: '0 12px 28px -8px rgba(15, 23, 42, 0.14)',
  color: 'var(--ink)',
  padding: '10px 13px',
};

export const CHART_COLORS = [
  'var(--azure)',
  'var(--amber)',
  'var(--meadow)',
  'var(--orchid)',
  'var(--neutral-data)',
];

function useActiveChartColors(): [string, string, string, string, string] {
  const { palette, theme, paletteOverrides } = useAuth();
  return getPaletteChartColors(palette, theme, paletteOverrides);
}

function PerformanceTooltip({ active, payload, label, accentColor }: any) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload;
  const primaryVal = Number(payload[0]?.value ?? 0);
  const secondaryEntry = payload[1];
  return (
    <div
      style={{
        background: 'var(--surface)',
        border: '1px solid var(--line)',
        borderRadius: 12,
        padding: '10px 14px',
        boxShadow: '0 14px 32px -10px rgba(15, 23, 42, 0.16)',
        minWidth: 148,
      }}
    >
      <div className="text-[11px] font-medium" style={{ color: 'var(--ink-muted)' }}>
        {label}
      </div>
      <div className="text-[11.5px] mt-1" style={{ color: 'var(--ink-soft)' }}>
        {payload[0]?.name ?? 'Revenue'}:
      </div>
      <div className="text-[14px] font-bold mono mt-0.5" style={{ color: 'var(--ink)' }}>
        {inr(primaryVal)}
      </div>
      {secondaryEntry ? (
        <div className="text-[11px] mono mt-1 pt-1" style={{ color: 'var(--ink-muted)', borderTop: '1px solid var(--line)' }}>
          {secondaryEntry.name}: {inrShort(Number(secondaryEntry.value ?? 0))}
        </div>
      ) : row?.deals != null ? (
        <div className="text-[11px] mono mt-1" style={{ color: accentColor }}>
          {row.deals} deals
        </div>
      ) : null}
    </div>
  );
}

/**
 * Smooth spline Area Chart with stippled vertical dot-pattern fill
 * dynamically colored by the active workspace Branding palette.
 */
export function PerformanceAreaChart({
  data,
  dataKey = 'collected',
  seriesName = 'Collected',
  secondaryKey,
  secondaryName,
  height = 250,
}: {
  data: { label: string; [key: string]: any }[];
  dataKey?: string;
  seriesName?: string;
  secondaryKey?: string;
  secondaryName?: string;
  height?: number;
}) {
  const colors = useActiveChartColors();
  const primary = colors[0];
  const secondary = colors[1];

  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 14, right: 12, left: -10, bottom: 2 }}>
        <defs>
          <pattern id="paletteDotPattern" x="0" y="0" width="6" height="6" patternUnits="userSpaceOnUse">
            <circle cx="2" cy="2" r="1.15" fill={primary} fillOpacity="0.4" />
          </pattern>
          <linearGradient id="paletteSoftFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={primary} stopOpacity={0.24} />
            <stop offset="75%" stopColor={primary} stopOpacity={0.07} />
            <stop offset="100%" stopColor={primary} stopOpacity={0.0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 4" stroke="var(--line)" vertical={false} />
        <XAxis
          dataKey="label"
          axisLine={{ stroke: 'var(--line)' }}
          tickLine={false}
          tick={{ fill: 'var(--ink-3)', fontSize: 11.5, fontFamily: 'var(--font)' }}
          dy={6}
        />
        <YAxis
          {...axis}
          tickFormatter={(v) => (v === 0 ? '0' : inrShort(v).replace('₹', ''))}
          width={56}
        />
        <Tooltip
          content={<PerformanceTooltip accentColor={primary} />}
          cursor={{ stroke: primary, strokeWidth: 1.5, strokeDasharray: '3 3', strokeOpacity: 0.45 }}
        />
        <Area
          type="monotone"
          dataKey={dataKey}
          name={seriesName}
          stroke={primary}
          strokeWidth={2.8}
          fill="url(#paletteSoftFill)"
          dot={false}
          activeDot={{ r: 6, fill: primary, stroke: 'var(--surface)', strokeWidth: 3 }}
          isAnimationActive={false}
        />
        <Area
          type="monotone"
          dataKey={dataKey}
          stroke="none"
          fill="url(#paletteDotPattern)"
          fillOpacity={0.75}
          tooltipType="none"
          activeDot={false}
          dot={false}
          isAnimationActive={false}
        />
        {secondaryKey ? (
          <Area
            type="monotone"
            dataKey={secondaryKey}
            name={secondaryName ?? secondaryKey}
            stroke={secondary}
            strokeWidth={1.8}
            strokeDasharray="4 4"
            fill="none"
            dot={false}
            activeDot={{ r: 4, fill: secondary, stroke: 'var(--surface)', strokeWidth: 2 }}
            isAnimationActive={false}
          />
        ) : null}
      </AreaChart>
    </ResponsiveContainer>
  );
}

/**
 * Bold 4-segment Donut Chart with large centered percentage readout
 * dynamically colored by the active workspace Branding palette.
 */
export function ActivityDonutChart({
  data,
  centerValue,
  centerSub,
  height = 220,
}: {
  data: { name: string; value: number }[];
  centerValue: string;
  centerSub?: string;
  height?: number;
}) {
  const colors = useActiveChartColors();
  const safeData = data.filter((d) => Number(d.value) > 0);
  const hasData = safeData.length > 0;
  const chartData = hasData ? safeData.slice(0, 4) : [{ name: 'No data', value: 1 }];

  return (
    <div className="flex flex-col items-center justify-between h-full">
      <div className="relative w-full" style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={chartData}
              dataKey="value"
              nameKey="name"
              innerRadius="58%"
              outerRadius="86%"
              startAngle={90}
              endAngle={-270}
              paddingAngle={hasData && chartData.length > 1 ? 2.5 : 0}
              cornerRadius={6}
              stroke="none"
              isAnimationActive={false}
            >
              {chartData.map((_, i) => (
                <Cell
                  key={i}
                  fill={hasData ? colors[i % colors.length] : 'var(--surface-3)'}
                />
              ))}
            </Pie>
            {hasData ? (
              <Tooltip
                contentStyle={tooltipStyle}
                itemStyle={{ color: 'var(--ink)', fontWeight: 600 }}
                formatter={(v: any, name: any) => [Number(v).toLocaleString('en-IN'), name]}
              />
            ) : null}
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span
            className="font-extrabold tracking-tight leading-none mono"
            style={{ fontSize: 'clamp(1.5rem, 2.2vw, 1.95rem)', color: 'var(--brand)' }}
          >
            {centerValue}
          </span>
          {centerSub ? (
            <span className="text-[11px] font-medium mt-1" style={{ color: 'var(--ink-muted)' }}>
              {centerSub}
            </span>
          ) : null}
        </div>
      </div>

      {hasData ? (
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 pt-2 px-1 w-full">
          {chartData.map((entry, idx) => (
            <div key={entry.name} className="inline-flex items-center gap-1.5 text-[12px] font-semibold" style={{ color: 'var(--ink)' }}>
              <span
                className="inline-block rounded-[4px] shrink-0"
                style={{ width: 11, height: 11, background: colors[idx % colors.length] }}
              />
              <span className="truncate max-w-[120px]">{entry.name}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function PipelineChart({ data }: { data: { stage: string; count: number; value: number }[] }) {
  const colors = useActiveChartColors();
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
        <CartesianGrid strokeDasharray="3 4" stroke="var(--line)" vertical={false} />
        <XAxis dataKey="stage" {...axis} interval={0} tick={{ fill: 'var(--ink-3)', fontSize: 10, fontFamily: 'var(--mono)' }} />
        <YAxis {...axis} tickFormatter={(v) => inrShort(v)} width={64} />
        <Tooltip
          contentStyle={tooltipStyle}
          itemStyle={{ color: 'var(--ink)' }}
          labelStyle={{ color: 'var(--ink-muted)', marginBottom: 4, fontFamily: 'var(--mono)', fontSize: 11 }}
          cursor={{ fill: 'var(--brand-soft)', opacity: 0.65 }}
          formatter={(v: any, _n, p: any) => [`${inrShort(v)} · ${p.payload.count} deals`, 'Pipeline']}
        />
        <Bar dataKey="value" radius={[6, 6, 0, 0]} isAnimationActive={false}>
          {rows.map((r, i) => (
            <Cell
              key={r.key}
              fill={
                r.key === 'won'
                  ? colors[2]
                  : r.key === 'lost'
                    ? colors[4]
                    : colors[i % 4]
              }
            />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

export function RevenueChart({ data }: { data: { label: string; billed: number; collected: number }[] }) {
  const colors = useActiveChartColors();
  return (
    <ResponsiveContainer width="100%" height={240}>
      <AreaChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
        <defs>
          <linearGradient id="billed" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={colors[0]} stopOpacity={0.28} />
            <stop offset="100%" stopColor={colors[0]} stopOpacity={0.02} />
          </linearGradient>
          <linearGradient id="collected" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={colors[2]} stopOpacity={0.26} />
            <stop offset="100%" stopColor={colors[2]} stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 4" stroke="var(--line)" vertical={false} />
        <XAxis dataKey="label" {...axis} />
        <YAxis {...axis} tickFormatter={(v) => inrShort(v)} width={64} />
        <Tooltip
          contentStyle={tooltipStyle}
          itemStyle={{ color: 'var(--ink)' }}
          labelStyle={{ color: 'var(--ink-muted)', marginBottom: 4, fontFamily: 'var(--mono)', fontSize: 11 }}
          formatter={(v: any) => inrShort(v)}
        />
        <Legend wrapperStyle={{ fontSize: 11.5, color: 'var(--ink-3)', fontFamily: 'var(--font)' }} />
        <Area type="monotone" dataKey="billed" name="Billed" stroke={colors[0]} strokeWidth={2.4} fill="url(#billed)" isAnimationActive={false} />
        <Area type="monotone" dataKey="collected" name="Collected" stroke={colors[2]} strokeWidth={2.4} fill="url(#collected)" isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function StackedMomentumChart({
  data,
}: {
  data: { label: string; primary: number; secondary: number; tertiary: number }[];
}) {
  const colors = useActiveChartColors();
  return (
    <ResponsiveContainer width="100%" height={188}>
      <AreaChart data={data} margin={{ top: 10, right: 8, left: -24, bottom: 0 }}>
        <defs>
          <linearGradient id="skyBand" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={colors[0]} stopOpacity={0.34} />
            <stop offset="100%" stopColor={colors[0]} stopOpacity={0.04} />
          </linearGradient>
          <linearGradient id="limeBand" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={colors[2]} stopOpacity={0.32} />
            <stop offset="100%" stopColor={colors[2]} stopOpacity={0.04} />
          </linearGradient>
          <linearGradient id="slateBand" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={colors[3]} stopOpacity={0.28} />
            <stop offset="100%" stopColor={colors[3]} stopOpacity={0.04} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 4" stroke="var(--line)" vertical={false} />
        <XAxis dataKey="label" {...axis} />
        <YAxis {...axis} allowDecimals={false} />
        <Tooltip
          contentStyle={tooltipStyle}
          itemStyle={{ color: 'var(--ink)', padding: '1px 0' }}
          labelStyle={{ display: 'none' }}
          cursor={{ stroke: colors[0], strokeWidth: 1, strokeDasharray: '3 3' }}
        />
        <Area type="monotone" dataKey="primary" name="Inbound" stroke={colors[0]} strokeWidth={2} fill="url(#skyBand)" isAnimationActive={false} />
        <Area type="monotone" dataKey="secondary" name="Active deals" stroke={colors[2]} strokeWidth={2} fill="url(#limeBand)" isAnimationActive={false} />
        <Area type="monotone" dataKey="tertiary" name="Referrals" stroke={colors[3]} strokeWidth={2} fill="url(#slateBand)" isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function DonutChart({ data, height = 220 }: { data: { name: string; value: number }[]; height?: number }) {
  const colors = useActiveChartColors();
  return (
    <ResponsiveContainer width="100%" height={height}>
      <PieChart>
        <Pie data={data} dataKey="value" nameKey="name" innerRadius="58%" outerRadius="84%" paddingAngle={2} cornerRadius={4} stroke="none" isAnimationActive={false}>
          {data.map((_, i) => <Cell key={i} fill={colors[i % colors.length]} />)}
        </Pie>
        <Tooltip contentStyle={tooltipStyle} itemStyle={{ color: 'var(--ink)' }} />
        <Legend wrapperStyle={{ fontSize: 11.5, color: 'var(--ink-3)', fontFamily: 'var(--font)' }} />
      </PieChart>
    </ResponsiveContainer>
  );
}

export function ForecastChart({ data }: { data: { month: string; gross: number; weighted: number }[] }) {
  const colors = useActiveChartColors();
  return (
    <ResponsiveContainer width="100%" height={240}>
      <LineChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 4" stroke="var(--line)" vertical={false} />
        <XAxis dataKey="month" {...axis} />
        <YAxis {...axis} tickFormatter={(v) => inrShort(v)} width={64} />
        <Tooltip contentStyle={tooltipStyle} itemStyle={{ color: 'var(--ink)' }} labelStyle={{ color: 'var(--ink-muted)', fontFamily: 'var(--mono)', fontSize: 11 }} formatter={(v: any) => inrShort(v)} />
        <Legend wrapperStyle={{ fontSize: 11.5, color: 'var(--ink-3)', fontFamily: 'var(--font)' }} />
        <Line type="monotone" dataKey="gross" name="Pipeline" stroke={colors[0]} strokeWidth={2.5} dot={{ r: 3.5, fill: colors[0], strokeWidth: 0 }} activeDot={{ r: 6, stroke: 'var(--surface)', strokeWidth: 2 }} isAnimationActive={false} />
        <Line type="monotone" dataKey="weighted" name="Weighted" stroke={colors[1]} strokeWidth={2.5} strokeDasharray="4 3" dot={{ r: 3.5, fill: colors[1], strokeWidth: 0 }} activeDot={{ r: 6, stroke: 'var(--surface)', strokeWidth: 2 }} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  );
}

export function HorizontalBars({
  data,
  height = 240,
  activeKey,
  onSelect,
}: {
  data: { label: string; key?: string; value: number; meta?: string }[];
  height?: number;
  activeKey?: string | null;
  onSelect?: (key: string) => void;
}) {
  const colors = useActiveChartColors();
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 18, left: 6, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 4" stroke="var(--line)" horizontal={false} />
        <XAxis type="number" {...axis} tickFormatter={(v) => inrShort(v)} />
        <YAxis type="category" dataKey="label" {...axis} width={110} />
        <Tooltip
          contentStyle={tooltipStyle}
          itemStyle={{ color: 'var(--ink)', fontFamily: 'var(--mono)', fontWeight: 600 }}
          labelStyle={{ color: 'var(--ink-muted)', marginBottom: 4, fontFamily: 'var(--font)', fontSize: 11.5 }}
          cursor={{ fill: 'var(--brand-soft)', opacity: 0.6 }}
          formatter={(v: any, _name: any, props: any) => [
            props?.payload?.meta ? `${inr(v)} · ${props.payload.meta}` : inr(v),
            'Value',
          ]}
        />
        <Bar
          dataKey="value"
          radius={[0, 6, 6, 0]}
          isAnimationActive={false}
          cursor={onSelect ? 'pointer' : 'default'}
          onClick={(entry: any) => {
            if (!onSelect) return;
            const k = entry?.key ?? entry?.label;
            if (k) onSelect(String(k));
          }}
        >
          {data.map((entry, i) => {
            const k = entry.key ?? entry.label;
            const isDimmed = activeKey && activeKey !== 'ALL' && activeKey !== k;
            return (
              <Cell
                key={k || i}
                fill={colors[i % colors.length]}
                fillOpacity={isDimmed ? 0.3 : 1}
              />
            );
          })}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/**
 * Interactive vertical bar chart supporting click-to-filter cross-highlighting
 * and rich exact INR + subtitle tooltips.
 */
export function InteractiveBarChart({
  data,
  height = 240,
  activeKey,
  onSelect,
  valueLabel = 'Pipeline',
  formatMode = 'inr',
}: {
  data: { key: string; label: string; value: number; count?: number; meta?: string; color?: string }[];
  height?: number;
  activeKey?: string | null;
  onSelect?: (key: string) => void;
  valueLabel?: string;
  formatMode?: 'inr' | 'number';
}) {
  const colors = useActiveChartColors();
  const fmt = (v: any) => (formatMode === 'inr' ? inr(v) : Number(v ?? 0).toLocaleString('en-IN'));
  const fmtAxis = (v: any) => (formatMode === 'inr' ? inrShort(v).replace('₹', '') : Number(v ?? 0).toLocaleString('en-IN'));

  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 10, right: 12, left: -10, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 4" stroke="var(--line)" vertical={false} />
        <XAxis
          dataKey="label"
          axisLine={{ stroke: 'var(--line)' }}
          tickLine={false}
          tick={{ fill: 'var(--ink-3)', fontSize: 11.5, fontFamily: 'var(--mono)' }}
          dy={4}
        />
        <YAxis {...axis} tickFormatter={fmtAxis} width={58} />
        <Tooltip
          contentStyle={tooltipStyle}
          cursor={{ fill: 'var(--brand-soft)', opacity: 0.55 }}
          content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const row = payload[0]?.payload;
            return (
              <div style={tooltipStyle}>
                <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                  {row.label}
                </div>
                <div className="text-[15px] font-bold mono mt-1" style={{ color: 'var(--ink)' }}>
                  {fmt(row.value)}
                </div>
                <div className="text-[11.5px] mt-0.5" style={{ color: 'var(--ink-soft)' }}>
                  {row.meta ?? (row.count != null ? `${Number(row.count).toLocaleString('en-IN')} records` : valueLabel)}
                </div>
                {onSelect ? (
                  <div className="text-[10.5px] mt-1.5 pt-1" style={{ color: 'var(--brand)', borderTop: '1px solid var(--line)' }}>
                    {activeKey === row.key ? 'Click to clear filter' : 'Click to filter dashboard'}
                  </div>
                ) : null}
              </div>
            );
          }}
        />
        <Bar
          dataKey="value"
          name={valueLabel}
          radius={[7, 7, 0, 0]}
          maxBarSize={54}
          isAnimationActive={false}
          cursor={onSelect ? 'pointer' : 'default'}
          onClick={(entry: any) => {
            if (!onSelect || !entry?.key) return;
            onSelect(String(entry.key));
          }}
        >
          {data.map((entry, i) => {
            const isDimmed = activeKey && activeKey !== 'ALL' && activeKey !== entry.key;
            return (
              <Cell
                key={entry.key}
                fill={entry.color ?? colors[i % colors.length]}
                fillOpacity={isDimmed ? 0.28 : 1}
              />
            );
          })}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/**
 * Grouped comparison bar chart (e.g., Target vs Achieved across zones).
 */
export function ComparisonBarChart({
  data,
  primaryKey,
  primaryName,
  secondaryKey,
  secondaryName,
  height = 250,
  onSelect,
  activeKey,
}: {
  data: { key?: string; label: string; [k: string]: any }[];
  primaryKey: string;
  primaryName: string;
  secondaryKey: string;
  secondaryName: string;
  height?: number;
  onSelect?: (key: string) => void;
  activeKey?: string | null;
}) {
  const colors = useActiveChartColors();
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 10, right: 12, left: -10, bottom: 0 }} barGap={4}>
        <CartesianGrid strokeDasharray="3 4" stroke="var(--line)" vertical={false} />
        <XAxis
          dataKey="label"
          axisLine={{ stroke: 'var(--line)' }}
          tickLine={false}
          tick={{ fill: 'var(--ink-3)', fontSize: 11.5, fontFamily: 'var(--mono)' }}
          dy={4}
        />
        <YAxis {...axis} tickFormatter={(v) => inrShort(v).replace('₹', '')} width={58} />
        <Tooltip
          contentStyle={tooltipStyle}
          cursor={{ fill: 'var(--brand-soft)', opacity: 0.45 }}
          content={({ active, payload, label }) => {
            if (!active || !payload?.length) return null;
            const row = payload[0]?.payload;
            return (
              <div style={tooltipStyle}>
                <div className="text-[11.5px] font-semibold mb-1.5" style={{ color: 'var(--ink)' }}>{label}</div>
                {payload.map((p: any) => (
                  <div key={p.dataKey} className="flex items-center justify-between gap-4 text-[12px] py-0.5">
                    <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--ink-soft)' }}>
                      <span className="w-2 h-2 rounded-sm shrink-0" style={{ background: p.color }} />
                      {p.name}
                    </span>
                    <span className="font-semibold mono" style={{ color: 'var(--ink)' }}>{inr(p.value)}</span>
                  </div>
                ))}
                {row?.pct != null ? (
                  <div className="text-[11px] mono mt-1.5 pt-1 flex justify-between" style={{ color: 'var(--brand)', borderTop: '1px solid var(--line)' }}>
                    <span>Attainment</span>
                    <strong>{Number(row.pct).toFixed(1)}%</strong>
                  </div>
                ) : null}
              </div>
            );
          }}
        />
        <Legend wrapperStyle={{ fontSize: 12, color: 'var(--ink-3)', fontFamily: 'var(--font)', paddingTop: 6 }} />
        <Bar
          dataKey={primaryKey}
          name={primaryName}
          fill={colors[4]}
          radius={[6, 6, 0, 0]}
          maxBarSize={28}
          isAnimationActive={false}
          cursor={onSelect ? 'pointer' : 'default'}
          onClick={(entry: any) => onSelect && entry?.key && onSelect(String(entry.key))}
        >
          {data.map((entry, i) => (
            <Cell
              key={`p-${entry.key ?? i}`}
              fill={colors[4]}
              fillOpacity={activeKey && activeKey !== 'ALL' && activeKey !== (entry.key ?? entry.label) ? 0.25 : 0.72}
            />
          ))}
        </Bar>
        <Bar
          dataKey={secondaryKey}
          name={secondaryName}
          fill={colors[0]}
          radius={[6, 6, 0, 0]}
          maxBarSize={28}
          isAnimationActive={false}
          cursor={onSelect ? 'pointer' : 'default'}
          onClick={(entry: any) => onSelect && entry?.key && onSelect(String(entry.key))}
        >
          {data.map((entry, i) => (
            <Cell
              key={`s-${entry.key ?? i}`}
              fill={colors[0]}
              fillOpacity={activeKey && activeKey !== 'ALL' && activeKey !== (entry.key ?? entry.label) ? 0.25 : 1}
            />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
