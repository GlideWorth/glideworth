/**
 * Thin, typed ECharts wrapper: resize-aware, re-themed whenever the app theme or the chart
 * "patterns" preference changes. ECharts itself is loaded on demand (echarts-runtime.ts), so it
 * never lands in the initial bundle. Feature charts build options with baseOption().
 */
import type { ECharts, EChartsCoreOption } from "echarts/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { useResolvedTheme } from "../../lib/theme";
import { AMOUNT_MASK } from "../../lib/format";
import { usePrefs } from "../../stores/prefs";
import { useAmountsHidden } from "../../stores/ui";
import { prefersReducedMotion, useChartPrefs } from "./chart-prefs";
import { onPrintLayout } from "./print";
import { type ChartTokens, readChartTokens } from "./tokens";

let runtime: Promise<typeof import("./echarts-runtime")> | null = null;
const loadRuntime = () => {
  runtime ??= import("./echarts-runtime");
  return runtime;
};

/**
 * How Chart applies a rebuilt option. `notMerge` drops series that left the option (a mode or
 * grouping change). It must not be combined with `lazyUpdate`: ECharts then leaves the live
 * series with no data, and a pointer event throws `getRawIndex` on `/results` and `/cashflow`.
 */
export function chartUpdateOpts(merge: boolean): {
  notMerge?: boolean;
  lazyUpdate?: boolean;
} {
  return merge ? { lazyUpdate: true } : { notMerge: true };
}

export type ChartOption = EChartsCoreOption;
export type ChartInstance = ECharts;
export interface ChartClick {
  dataIndex: number;
  seriesName?: string;
  seriesIndex?: number;
  name?: string;
  value?: unknown;
  data?: unknown;
  componentType?: string;
}

export function Chart({
  build,
  height = 320,
  className,
  onClick,
  onEvents,
  onReady,
  ariaLabel,
  merge = false,
}: {
  /** Build the option from theme tokens; called again when the theme changes. */
  build: (tokens: ChartTokens) => ChartOption;
  height?: number;
  className?: string;
  onClick?: (params: ChartClick) => void;
  /** Extra ECharts events (e.g. 'datazoom', 'legendselectchanged'). */
  onEvents?: Record<string, (params: unknown, chart: ChartInstance) => void>;
  onReady?: (chart: ChartInstance) => void;
  ariaLabel: string;
  /** Merge updates instead of replacing (keeps zoom state when only data changes). */
  merge?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const chart = useRef<ECharts | null>(null);
  const [ready, setReady] = useState(0);
  const theme = useResolvedTheme();
  const patterns = useChartPrefs((s) => s.patterns);
  const animation = usePrefs((s) => s.chartAnimation);
  const smooth = usePrefs((s) => s.smoothCurves);
  // Hide amounts: rebuild so every money formatter in the option masks, then blank masked axes.
  const hidden = useAmountsHidden();
  const option = useMemo(() => {
    const o = applyChartPrefs(build(readChartTokens()), {
      animate: animation && !prefersReducedMotion(),
      smooth,
    });
    return hidden ? hideChartAmounts(o, ariaLabel) : o;
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- theme/patterns/prefs/hidden change must re-read tokens and re-format
  }, [build, theme, patterns, animation, smooth, hidden, ariaLabel]);

  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};
    loadRuntime().then(({ init }) => {
      if (disposed || !ref.current) return;
      const c = init(ref.current, undefined, { renderer: "canvas" });
      chart.current = c;
      // Resize inside the observer callback can change layout and retrigger the observer
      // ("ResizeObserver loop completed with undelivered notifications"). Defer to the next frame
      // and skip no-op sizes so a view switch on Cash flow does not loop.
      let frame = 0;
      let lastW = -1;
      let lastH = -1;
      const ro = new ResizeObserver((entries) => {
        const rect = entries[0]?.contentRect;
        const w = Math.round(rect?.width ?? 0);
        const h = Math.round(rect?.height ?? 0);
        if (w === lastW && h === lastH) return;
        lastW = w;
        lastH = h;
        if (frame) cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          frame = 0;
          if (!disposed) c.resize();
        });
      });
      ro.observe(ref.current);
      // Print takes its snapshot without running animation frames, so paint the new size now.
      const offPrint = onPrintLayout(() => {
        c.resize({ animation: { duration: 0 } });
        c.getZr().refreshImmediately();
      });
      onReady?.(c);
      setReady((n) => n + 1);
      cleanup = () => {
        if (frame) cancelAnimationFrame(frame);
        ro.disconnect();
        offPrint();
        c.dispose();
        chart.current = null;
      };
    });
    return () => {
      disposed = true;
      cleanup();
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- init once; onReady is read at mount
  }, []);

  useEffect(() => {
    chart.current?.setOption(option, chartUpdateOpts(merge));
  }, [option, merge, ready]);

  useEffect(() => {
    const c = chart.current;
    if (!c || !onClick) return;
    const handler = (p: unknown) => onClick(p as ChartClick);
    c.on("click", handler);
    return () => {
      c.off("click", handler);
    };
  }, [onClick, ready]);

  useEffect(() => {
    const c = chart.current;
    if (!c || !onEvents) return;
    const bound = Object.entries(onEvents).map(([name, fn]) => {
      const h = (p: unknown) => fn(p, c);
      c.on(name, h);
      return [name, h] as const;
    });
    return () => {
      for (const [name, h] of bound) c.off(name, h);
    };
  }, [onEvents, ready]);

  return (
    <div
      ref={ref}
      role="img"
      aria-label={ariaLabel}
      className={className}
      style={{ height, width: "100%" }}
    />
  );
}

const AXES = ["xAxis", "yAxis", "radiusAxis", "angleAxis", "singleAxis"] as const;
type Formatter = (...args: unknown[]) => unknown;

/**
 * "Hide amounts" on top of a chart's own option. Money formatters already return the mask, so the
 * chart keeps its shape and its tooltips read "$•••••"; this step:
 *  - blanks axis labels that would be a column of identical masks (the gridlines stay);
 *  - drops raw-value templates ("{c}", "{@value}") from series labels, which bypass the formatter;
 *  - replaces ECharts' generated screen-reader description, which lists the data values.
 */
export function hideChartAmounts(option: ChartOption, ariaLabel: string): ChartOption {
  const o = { ...(option as Record<string, unknown>) };
  const blankMasked = (axis: unknown) => {
    const a = axis as Record<string, unknown> | null;
    const label = a?.axisLabel as Record<string, unknown> | undefined;
    if (!a || !label || typeof label.formatter !== "function") return axis;
    const f = label.formatter as Formatter;
    return {
      ...a,
      axisLabel: {
        ...label,
        formatter: (...args: unknown[]) => {
          const r = f(...args);
          return typeof r === "string" && r.includes(AMOUNT_MASK) ? "" : r;
        },
      },
    };
  };
  for (const k of AXES) {
    const v = o[k];
    if (v) o[k] = Array.isArray(v) ? v.map(blankMasked) : blankMasked(v);
  }
  if (Array.isArray(o.series))
    o.series = (o.series as Record<string, unknown>[]).map((s) => {
      const label = s?.label as Record<string, unknown> | undefined;
      return typeof label?.formatter === "string" && /\{(?:c|@[^}]*)\}/.test(label.formatter)
        ? { ...s, label: { ...label, formatter: "{b}" } }
        : s;
    });
  const aria = (o.aria as Record<string, unknown> | undefined) ?? {};
  o.aria = {
    ...aria,
    enabled: true,
    label: { enabled: true, description: `${ariaLabel}. Amounts hidden.` },
  };
  return o as ChartOption;
}

/**
 * App-wide chart preferences (Settings → Appearance) applied on top of every chart's own option:
 * animation off (or reduced motion) and smoothed line curves. Series that set `smooth` explicitly
 * keep their choice.
 */
export function applyChartPrefs(
  option: ChartOption,
  prefs: { animate: boolean; smooth: boolean },
): ChartOption {
  const o = option as Record<string, unknown>;
  let out: Record<string, unknown> = o;
  if (!prefs.animate) out = { ...out, animation: false };
  if (prefs.smooth && Array.isArray(o.series))
    out = {
      ...out,
      series: (o.series as Record<string, unknown>[]).map((s) =>
        s && s.type === "line" && s.smooth === undefined ? { ...s, smooth: 0.25 } : s,
      ),
    };
  return out as ChartOption;
}
