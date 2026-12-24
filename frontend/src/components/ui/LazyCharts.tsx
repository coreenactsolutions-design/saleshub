import { Suspense, lazy, type ComponentType } from 'react';

/**
 * Lazy wrappers around the chart library.
 *
 * `Charts.tsx` pulls in recharts (~450 KB raw / ~120 KB gzipped). Importing it from the
 * dashboard put that chunk on the critical path of the first screen after sign-in. These
 * wrappers keep the same names/props but load recharts only when a chart actually renders,
 * after the page's KPI content is already on screen.
 */
function lazyChart(name: string) {
  const Component = lazy(() =>
    import('./Charts').then((mod) => ({ default: (mod as Record<string, unknown>)[name] as ComponentType<any> })),
  );
  return function LazyChart(props: any) {
    const fallbackHeight = typeof props?.height === 'number' ? props.height : 220;
    return (
      <Suspense fallback={<div aria-hidden style={{ height: fallbackHeight, minHeight: 120 }} />}>
        <Component {...props} />
      </Suspense>
    );
  };
}

export const ActivityDonutChart = lazyChart('ActivityDonutChart');
export const ComparisonBarChart = lazyChart('ComparisonBarChart');
export const DonutChart = lazyChart('DonutChart');
export const ForecastChart = lazyChart('ForecastChart');
export const HorizontalBars = lazyChart('HorizontalBars');
export const InteractiveBarChart = lazyChart('InteractiveBarChart');
export const PerformanceAreaChart = lazyChart('PerformanceAreaChart');
export const PipelineChart = lazyChart('PipelineChart');
export const RevenueChart = lazyChart('RevenueChart');
export const StackedMomentumChart = lazyChart('StackedMomentumChart');
