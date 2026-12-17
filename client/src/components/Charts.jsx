import { ResponsiveContainer, LineChart, Line, BarChart, Bar, XAxis, YAxis, Tooltip, Legend, CartesianGrid, PieChart, Pie, Cell } from 'recharts';
import { EmptyState } from './ui';

/* Pitchline chart palette: navy, orange, green and the supporting status colours. */
export const PALETTE = ['#13203A', '#E8590C', '#15803D', '#B91C1C', '#4B5563', '#F97316', '#C2410C', '#9AA7BF', '#E5E7EB', '#13203A'];
export const APPLE = { blue: '#13203A', green: '#15803D', orange: '#E8590C', red: '#B91C1C', teal: '#4B5563', purple: '#13203A', pink: '#F97316', indigo: '#13203A', gray: '#9AA7BF' };

/* Health / Stocks look: no axis lines, faint horizontal grid only, rounded marks, frosted tooltip */
const axis = { fontSize: 11, fill: '#8e8e93' };
const axisProps = { tick: axis, axisLine: false, tickLine: false, tickMargin: 8 };
const grid = <CartesianGrid vertical={false} stroke="rgba(142,142,147,0.18)" />;
const tooltipStyle = {
  contentStyle: { borderRadius: 12, fontSize: 12, border: 'none', padding: '8px 12px', background: 'rgba(255,255,255,0.88)', backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)', boxShadow: '0 0 0 0.5px rgba(0,0,0,0.08), 0 8px 24px rgba(0,0,0,0.14)', color: '#1d1d1f' },
  labelStyle: { fontWeight: 600, marginBottom: 2, color: '#1d1d1f' },
  itemStyle: { padding: 0 },
  cursor: { fill: 'rgba(142,142,147,0.1)', stroke: 'rgba(142,142,147,0.35)' },
};
const legend = <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />;

const Empty = () => <EmptyState title="No data for this period" />;

export function LineChartCard({ data, xKey, series, height = 260 }) {
  if (!data || !data.length) return <Empty />;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
        {grid}
        <XAxis dataKey={xKey} {...axisProps} /><YAxis {...axisProps} allowDecimals={false} /><Tooltip {...tooltipStyle} />{legend}
        {series.map((s, i) => <Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={s.color || PALETTE[i]} strokeWidth={2.5} strokeLinecap="round" dot={false} activeDot={{ r: 5, strokeWidth: 2, stroke: '#fff' }} />)}
      </LineChart>
    </ResponsiveContainer>
  );
}

export function BarChartCard({ data, xKey, series, height = 260, layout = 'horizontal', stacked }) {
  if (!data || !data.length) return <Empty />;
  const vertical = layout === 'vertical';
  const last = series.length - 1;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout={layout} margin={{ top: 8, right: 8, left: vertical ? 40 : -16, bottom: 0 }} barGap={3} barCategoryGap={vertical ? '28%' : '22%'}>
        {vertical ? <CartesianGrid horizontal={false} stroke="rgba(142,142,147,0.18)" /> : grid}
        {vertical ? <><XAxis type="number" {...axisProps} allowDecimals={false} /><YAxis type="category" dataKey={xKey} {...axisProps} width={110} /></> : <><XAxis dataKey={xKey} {...axisProps} /><YAxis {...axisProps} allowDecimals={false} /></>}
        <Tooltip {...tooltipStyle} />{legend}
        {series.map((s, i) => {
          const r = vertical ? [0, 5, 5, 0] : [5, 5, 0, 0];
          return <Bar key={s.key} dataKey={s.key} name={s.label} fill={s.color || PALETTE[i]} stackId={stacked ? 'a' : undefined} radius={stacked ? (i === last ? r : 0) : r} maxBarSize={36} />;
        })}
      </BarChart>
    </ResponsiveContainer>
  );
}

export function DonutChart({ data, nameKey, valueKey, height = 260 }) {
  if (!data || !data.length) return <Empty />;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <PieChart>
        <Pie data={data} dataKey={valueKey} nameKey={nameKey} innerRadius="62%" outerRadius="88%" paddingAngle={2} cornerRadius={4} stroke="none">
          {data.map((_, i) => <Cell key={i} fill={PALETTE[i % PALETTE.length]} />)}
        </Pie>
        <Tooltip {...tooltipStyle} /><Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} layout="vertical" align="right" verticalAlign="middle" />
      </PieChart>
    </ResponsiveContainer>
  );
}

export function Funnel({ data }) {
  if (!data || !data.length) return <Empty />;
  const max = Math.max(...data.map((d) => d.count), 1);
  return (
    <div className="space-y-3">
      {data.map((d, i) => (
        <div key={d.stage}>
          <div className="mb-1 flex justify-between text-[13px]"><span className="font-medium">{d.stage}</span><span className="tabular-nums text-slate-500 dark:text-slate-400">{d.count}{i > 0 && data[0].count ? ` · ${Math.round((d.count / data[0].count) * 100)}%` : ''}</span></div>
          <div className="h-2.5 rounded-full bg-black/[0.05] dark:bg-white/[0.08]"><div className="h-2.5 rounded-full transition-[width] duration-700 ease-spring" style={{ width: `${Math.max((d.count / max) * 100, d.count ? 2 : 0)}%`, background: PALETTE[i % PALETTE.length] }} /></div>
        </div>
      ))}
    </div>
  );
}

export function Progress({ value, tone = 'brand' }) {
  const v = Math.min(100, Math.max(0, Number(value) || 0));
  const color = tone === 'green' ? 'bg-green-500' : tone === 'amber' ? 'bg-amber-500' : 'bg-brand-500';
  return <div className="mt-2 h-1.5 w-full rounded-full bg-black/[0.06] dark:bg-white/[0.1]" role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100}><div className={`h-1.5 rounded-full transition-[width] duration-700 ease-spring ${color}`} style={{ width: `${v}%` }} /></div>;
}
