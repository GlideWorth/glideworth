/**
 * The main projection chart: six modes, bar / area / line, today's or future money, a year or
 * per-person age axis, a timeline lane with milestone flags and life-event markers, zoom +
 * brush (slider and wheel/pinch), a full-breakdown tooltip, and click-anywhere-in-a-year to
 * drill down.
 */

import type { Plan, ProjectionResult, ValueBasis } from "@glideworth/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChartKind, ProjectionMode } from "../../components/charts/chart-prefs";
import { Chart, type ChartInstance } from "../../components/charts/echarts";
import {
  axisStyle,
  baseOption,
  type ChartTokens,
  escapeHtml,
  tooltipHeader,
  tooltipRow,
} from "../../components/charts/tokens";
import { formatMoney } from "../../lib/format";
import { total } from "../../lib/money";
import { isPartialPeriod, periodLabel, periodShortLabel, periodSpan } from "../../lib/period";
import {
  agesLabel,
  type EntityIndex,
  MODE_LABEL,
  modeSeries,
  periodAge,
  type TimelineEvent,
  timelineEvents,
} from "./model";
import { LANE_FONT, laneLayout } from "./lane-layout";

const FLAG = "path://M2,0 L2,24 L4,24 L4,13 L18,13 L14,7.5 L18,2 L4,2 L4,0 Z";

export interface ZoomRange {
  start: number;
  end: number;
}

export function ProjectionChart({
  result,
  basis,
  locale,
  currency,
  index,
  plan,
  mode = "netWorth",
  kind = "bar",
  axis = "year",
  height = 380,
  onSelectYear,
  selected,
  compact = false,
  legend,
  range,
  onRangeChange,
  annualise = false,
}: {
  result: ProjectionResult;
  basis: ValueBasis;
  locale: string;
  currency: string;
  index: EntityIndex;
  plan?: Plan | undefined;
  mode?: ProjectionMode;
  kind?: ChartKind;
  /** 'year' or a person id. */
  axis?: string;
  height?: number;
  onSelectYear?: (index: number) => void;
  selected?: number | null;
  compact?: boolean;
  /** Show the legend even in compact mode (print). */
  legend?: boolean;
  /** Controlled display range (period indexes, inclusive). */
  range?: ZoomRange | null;
  onRangeChange?: (r: ZoomRange) => void;
  /** Scale a partial first/last year's flows to a full year (balances are never scaled). */
  annualise?: boolean;
}) {
  const chartRef = useRef<ChartInstance | null>(null);
  const zoom = useRef<ZoomRange | null>(range ?? null);
  // A compact chart with its legend (the report) wraps the legend to the chart's width; measure it
  // so the plot starts below the legend instead of under it.
  const box = useRef<HTMLDivElement>(null);
  const [boxWidth, setBoxWidth] = useState(0);
  // The main plot's left edge and width in px, measured after a render (null until then).
  const [plot, setPlot] = useState<{ left: number; width: number } | null>(null);
  // The visible period range, for laying out the timeline row's labels. Follows zooming a moment
  // after it settles, so a drag is not interrupted by a rebuild.
  const [view, setView] = useState<ZoomRange | null>(range ?? null);
  const viewTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(viewTimer.current), []);
  useEffect(() => {
    if (range) setView(range);
  }, [range]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setBoxWidth(Math.round(el.clientWidth));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener("beforeprint", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("beforeprint", measure);
    };
  }, []);

  const build = useCallback(
    (t: ChartTokens) => {
      const P = result.periods;
      const ms = modeSeries(
        result,
        mode,
        basis,
        index,
        {
          theme: t.theme,
          surface: t.surface,
          ink: t.ink,
          negative: t.negative,
        },
        { annualise },
      );
      const money = (v: number) => formatMoney(v, { locale, currency, compact: true });
      const moneyFull = (v: number) =>
        formatMoney(v, {
          locale,
          currency,
          decimals: mode === "netWorth" && v !== 0 && Math.abs(v) < 1 ? 2 : 0,
        });
      const ax = axisStyle(t);
      const events = compact ? [] : timelineEvents(result, plan);
      const laneTop = 30;
      const legendNames = [...ms.series.map((s) => s.name), ...(ms.line ? [ms.line.name] : [])];
      const mainTop = compact
        ? legend
          ? legendTop(legendNames, boxWidth)
          : 10
        : events.length
          ? 66
          : 34;
      const person = axis !== "year" ? index.people.find((p) => p.id === axis) : undefined;
      const xLabel = (i: number) => {
        const p = P[i];
        if (!p) return "";
        if (!person) return periodShortLabel(p);
        const age = periodAge(p, person.id);
        return age === null ? `${p.year}` : `${age}\n{yr|${p.year}}`;
      };
      const cats = P.map((_, i) => String(i));
      const z = zoom.current;
      const isStack = kind !== "line";

      const mainSeries = ms.series.map((s) => {
        const common = {
          name: s.name,
          id: s.id,
          xAxisIndex: 0,
          yAxisIndex: 0,
          emphasis: { focus: kind === "bar" ? ("none" as const) : ("series" as const) },
          data: s.values.map((v) => (Math.abs(v) < 0.005 ? 0 : v)),
          color: s.color,
        };
        if (kind === "bar")
          return {
            ...common,
            type: "bar",
            stack: "total",
            barGap: "-100%",
            barCategoryGap: P.length > 60 ? "12%" : "24%",
            itemStyle: {
              color: s.color,
              borderColor: t.surface,
              borderWidth: P.length > 40 ? 0 : 0.75,
              ...(s.hatch
                ? {
                    decal: {
                      symbol: "rect",
                      rotation: Math.PI / 4,
                      dashArrayX: [1, 0],
                      dashArrayY: [2, 3],
                      color: "rgba(255,255,255,0.35)",
                    },
                  }
                : {}),
            },
          };
        return {
          ...common,
          type: "line",
          stack: isStack ? (s.stack === "neg" ? "neg" : "pos") : undefined,
          symbol: "none",
          smooth: 0,
          lineStyle: {
            width: isStack ? 1 : 2,
            color: s.color,
            type: s.hatch && !isStack ? "dashed" : "solid",
          },
          areaStyle: isStack ? { color: s.color, opacity: s.hatch ? 0.45 : 0.82 } : undefined,
        };
      });

      const sel = selected ?? null;
      // Labelled markers (milestones, first shortfall) sit beside their marker on the side with room,
      // and move up a line when they would touch another label or marker: lane-layout.ts.
      const labelled = (e: TimelineEvent) => e.type === "milestone" || e.type === "shortfall";
      // The timeline row spans the main plot exactly, so markers sit over their bars. Before the first
      // render the plot is estimated: the chart less its margins and room for the y-axis labels.
      const chartWidth = boxWidth || 1000;
      const lanePlot = plot ?? { left: 8 + 48, width: chartWidth - 8 - 14 - 48 };
      const laneWidth = Math.max(120, lanePlot.width);
      const lane = laneLayout(
        events.map((e) => ({ periodIndex: e.periodIndex, label: e.label, labelled: labelled(e) })),
        view ?? { start: 0, end: Math.max(0, P.length - 1) },
        laneWidth,
      );
      const markers = events.map((e, k) => {
        const at = lane.placements[k]!;
        return { e, y: at.line, side: at.side, text: at.text };
      });
      const maxStack = Math.max(1, lane.lines);
      // 14 px per lane so stacked labels never sit on top of each other.
      const laneHeight = Math.max(26, 14 * maxStack + 6);
      const laneExtra = compact ? 0 : laneHeight - 26;
      const laneColor = (e: TimelineEvent) =>
        e.type === "milestone"
          ? t.ochre
          : e.type === "shortfall"
            ? t.negative
            : e.type === "early-withdrawal"
              ? t.warning
              : e.type === "expense"
                ? t.ink2
                : t.accent;
      const laneSymbol = (e: TimelineEvent) =>
        e.type === "milestone"
          ? FLAG
          : e.type === "income-start"
            ? "triangle"
            : e.type === "income-end"
              ? "triangle"
              : e.type === "expense"
                ? "diamond"
                : e.type === "shortfall"
                  ? "circle"
                  : "pin";

      const option = {
        ...baseOption(t),
        legend: {
          ...baseOption(t).legend,
          show: !compact || !!legend,
          ...(legend && compact ? { type: "plain" as const } : {}),
          data: legendNames,
        },
        grid: [
          {
            left: 8,
            right: 14,
            top: mainTop + laneExtra,
            bottom: compact ? 8 : 44,
            containLabel: true,
          },
          {
            left: lanePlot.left,
            width: laneWidth,
            top: laneTop,
            height: laneHeight,
            containLabel: false,
            outerBoundsMode: "none",
          },
        ],
        tooltip: {
          ...baseOption(t).tooltip,
          trigger: "axis",
          axisPointer: {
            type: kind === "bar" ? "shadow" : "line",
            shadowStyle: { color: `${t.ink3}18` },
            lineStyle: { color: t.ink3 },
          },
          formatter: (params: unknown) => {
            const ps = (Array.isArray(params) ? params : [params]) as {
              dataIndex: number;
              seriesName: string;
              value: number;
              color: string;
              seriesType: string;
              seriesIndex: number;
            }[];
            const i = ps[0]?.dataIndex ?? 0;
            const p = P[i];
            if (!p) return "";
            const ages = agesLabel(p, index.people);
            const rows = ps
              .filter(
                (x) =>
                  x.seriesIndex < ms.series.length &&
                  (mode === "netWorth" ? x.value !== 0 : Math.abs(x.value) > 0.5),
              )
              .sort((a, b) => b.value - a.value)
              .map((x) => tooltipRow(x.color, x.seriesName, moneyFull(x.value)));
            const line = ms.line
              ? tooltipRow(null, ms.line.name, moneyFull(ms.line.values[i] ?? 0), true)
              : "";
            const ev = events
              .filter((e) => e.periodIndex === i)
              .map(
                (e) =>
                  `<div style="color:${laneColor(e)};font-size:11px">● ${escapeHtml(e.label)}</div>`,
              )
              .join("");
            const status =
              p.status === "shortfall"
                ? `<div style="color:${t.negative};font-size:11px;margin-top:2px">Shortfall ${moneyFull(total(p, "shortfall", basis))}</div>`
                : "";
            const partial = isPartialPeriod(p)
              ? `<div style="color:${t.ochre};font-size:11px;margin-bottom:3px">${
                  annualise
                    ? `Partial year (${periodSpan(p)}): money moved is scaled to 12 months`
                    : `Partial year: ${periodSpan(p)} only (${p.months} months)`
                }</div>`
              : "";
            return `${tooltipHeader(periodLabel(p, { annualise }), ages)}${partial}${rows.join("")}<div style="border-top:1px solid ${t.border};margin:4px 0"></div>${line}${status}${ev}${onSelectYear ? `<div style="opacity:.55;font-size:10.5px;margin-top:4px">Click for the full year</div>` : ""}`;
          },
        },
        xAxis: [
          {
            type: "category",
            data: cats,
            gridIndex: 0,
            ...ax,
            splitLine: { show: false },
            axisLabel: {
              ...ax.axisLabel,
              formatter: (v: string) => xLabel(Number(v)),
              rich: { yr: { color: t.ink3, fontSize: 9.5, padding: [2, 0, 0, 0] } },
              hideOverlap: true,
            },
          },
          { type: "category", data: cats, gridIndex: 1, show: false },
        ],
        yAxis: [
          {
            type: "value",
            gridIndex: 0,
            ...ax,
            axisLabel: { ...ax.axisLabel, formatter: money },
            splitNumber: compact ? 3 : 5,
          },
          { type: "value", gridIndex: 1, show: false, min: -0.6, max: maxStack - 0.4 },
        ],
        dataZoom: compact
          ? []
          : [
              {
                type: "inside",
                xAxisIndex: [0, 1],
                ...(z ? { startValue: z.start, endValue: z.end } : {}),
                zoomOnMouseWheel: "shift",
                moveOnMouseWheel: false,
                moveOnMouseMove: true,
              },
              {
                type: "slider",
                xAxisIndex: [0, 1],
                height: 18,
                bottom: 6,
                ...(z ? { startValue: z.start, endValue: z.end } : {}),
                borderColor: t.border,
                backgroundColor: "transparent",
                fillerColor: `${t.accent}1f`,
                dataBackground: {
                  lineStyle: { color: t.ink3, opacity: 0.5 },
                  areaStyle: { color: t.ink3, opacity: 0.12 },
                },
                selectedDataBackground: {
                  lineStyle: { color: t.accent },
                  areaStyle: { color: t.accent, opacity: 0.2 },
                },
                handleStyle: { color: t.surface, borderColor: t.ink3 },
                moveHandleStyle: { color: t.ink3, opacity: 0.4 },
                textStyle: { color: t.ink3, fontSize: 10 },
                labelFormatter: (_v: number, s: string) => String(P[Number(s)]?.year ?? ""),
                brushSelect: true,
              },
            ],
        series: [
          ...mainSeries,
          ...(ms.line
            ? [
                {
                  name: ms.line.name,
                  type: "line",
                  xAxisIndex: 0,
                  yAxisIndex: 0,
                  smooth: 0.2,
                  symbol: "none",
                  z: 6,
                  lineStyle: { width: 2.25, color: t.ink },
                  itemStyle: { color: t.ink },
                  data: ms.line.values,
                  markLine: compact
                    ? undefined
                    : {
                        symbol: "none",
                        silent: true,
                        animation: false,
                        data: [
                          ...events
                            .filter((e) => e.type === "milestone")
                            .map((e) => ({
                              xAxis: String(e.periodIndex),
                              lineStyle: { color: t.ochre, type: "dashed", width: 1, opacity: 0.8 },
                              label: { show: false },
                            })),
                          ...(sel !== null
                            ? [
                                {
                                  xAxis: String(sel),
                                  lineStyle: { color: t.accent, type: "solid", width: 1.5 },
                                  label: { show: false },
                                },
                              ]
                            : []),
                        ],
                      },
                },
              ]
            : []),
          ...(events.length
            ? [
                {
                  name: "Timeline",
                  type: "scatter",
                  xAxisIndex: 1,
                  yAxisIndex: 1,
                  z: 10,
                  data: markers.map(({ e, y, side, text }) => ({
                    value: [String(e.periodIndex), y],
                    name: e.label,
                    symbol: laneSymbol(e),
                    symbolRotate: e.type === "income-end" ? 180 : 0,
                    symbolSize: e.type === "milestone" ? [11, 14] : 9,
                    symbolOffset: e.type === "milestone" ? [3, -2] : [0, 0],
                    itemStyle: { color: laneColor(e), borderColor: t.surface, borderWidth: 1 },
                    label: {
                      show: labelled(e),
                      position: side,
                      distance: 4,
                      color: t.ink2,
                      fontSize: LANE_FONT,
                      formatter: text.replace(/[{}|]/g, ""),
                    },
                    eventType: e.type,
                  })),
                  labelLayout: { hideOverlap: true },
                  tooltip: {
                    trigger: "item",
                    formatter: (x: { name: string; dataIndex: number }) => {
                      const ev = markers[x.dataIndex]?.e;
                      const p = ev ? P[ev.periodIndex] : undefined;
                      return `${tooltipHeader(x.name)}${p ? `<div style="opacity:.7">${p.year} · ${escapeHtml(agesLabel(p, index.people))}</div>` : ""}`;
                    },
                  },
                },
              ]
            : []),
        ],
      };
      return option;
    },
    [
      result,
      basis,
      locale,
      currency,
      index,
      plan,
      mode,
      kind,
      axis,
      compact,
      legend,
      selected,
      onSelectYear,
      annualise,
      boxWidth,
      view,
      plot,
    ],
  );

  // Programmatic range changes (presets) without rebuilding the option.
  useEffect(() => {
    if (!range || !chartRef.current) return;
    zoom.current = range;
    chartRef.current.dispatchAction({
      type: "dataZoom",
      startValue: range.start,
      endValue: range.end,
    });
  }, [range]);

  const onReady = useCallback((c: ChartInstance) => {
    chartRef.current = c;
    // The timeline row is drawn over the plot's exact horizontal extent, which depends on the width
    // of the y-axis labels: read it after each render and rebuild when it moves.
    c.on("finished", () => {
      const rect = plotRect(c);
      if (!rect) return;
      setPlot((cur) =>
        cur && Math.abs(cur.left - rect.left) < 1 && Math.abs(cur.width - rect.width) < 1
          ? cur
          : rect,
      );
    });
    c.getZr().on("click", (e: { offsetX: number; offsetY: number }) => {
      const pt = [e.offsetX, e.offsetY];
      for (const gridIndex of [0, 1]) {
        if (!c.containPixel({ gridIndex }, pt)) continue;
        const [x] = c.convertFromPixel({ gridIndex }, pt) as number[];
        if (x !== undefined && Number.isFinite(x)) onSelectRef.current?.(Math.round(x));
        return;
      }
    });
  }, []);
  const onSelectRef = useRef(onSelectYear);
  onSelectRef.current = onSelectYear;
  const onRangeRef = useRef(onRangeChange);
  onRangeRef.current = onRangeChange;

  const onEvents = useRef({
    datazoom: (_: unknown, c: ChartInstance) => {
      const opt = c.getOption() as { dataZoom?: { startValue?: number; endValue?: number }[] };
      const dz = opt.dataZoom?.[0];
      if (dz?.startValue === undefined || dz.endValue === undefined) return;
      zoom.current = { start: dz.startValue, end: dz.endValue };
      onRangeRef.current?.(zoom.current);
      clearTimeout(viewTimer.current);
      const settled = zoom.current;
      viewTimer.current = setTimeout(() => setView(settled), 150);
    },
  }).current;

  // The legend's names do not depend on colours, so neutral ones are enough to size it.
  const seriesNames = useMemo(() => {
    if (mode !== "netWorth" && !(compact && legend)) return [];
    const neutral = { theme: "light" as const, surface: "#fff", ink: "#000", negative: "#000" };
    const ms = modeSeries(result, mode, basis, index, neutral, { annualise });
    return [...ms.series.map((x) => x.name), ...(ms.line ? [ms.line.name] : [])];
  }, [compact, legend, result, mode, basis, index, annualise]);
  const legendExtra =
    compact && legend && boxWidth ? Math.max(0, legendTop(seriesNames, boxWidth) - 30) : 0;
  const description =
    mode === "netWorth"
      ? `Series include ${seriesNames.join(", ")}.`
      : "A table of the same data follows the chart.";
  return (
    <div ref={box}>
      <Chart
        build={build}
        height={height + legendExtra}
        onReady={onReady}
        onEvents={onEvents}
        ariaLabel={`${MODE_LABEL[mode]} projection by year, ${basis === "real" ? "in today's money" : "in future money"}. ${description}`}
      />
    </div>
  );
}

/**
 * Where the plot starts under a wrapped, plain legend: the legend's rows at `width` (an estimate from
 * the label lengths: 10px swatch, 5px gap, ~6.6px a character at 11.5px, 14px between items).
 * Without a measured width it falls back to one row per seven items.
 */
export function legendTop(names: string[], width: number): number {
  const ROW = 26;
  if (!(width > 0)) return 30 + 18 * Math.floor(names.length / 7);
  let rows = 1;
  let x = 0;
  for (const n of names) {
    const w = 10 + 5 + Math.ceil(n.length * 6.6) + 14;
    if (x > 0 && x + w > width) {
      rows += 1;
      x = 0;
    }
    x += w;
  }
  return 8 + rows * ROW;
}

/** The main grid's plot area, from the rendered chart (ECharts has no public getter for it). */
function plotRect(c: ChartInstance): { left: number; width: number } | null {
  const model = (
    c as unknown as {
      getModel?: () => {
        getComponent: (
          type: string,
          i: number,
        ) => { coordinateSystem?: { getRect: () => { x: number; width: number } } } | undefined;
      };
    }
  ).getModel?.();
  const rect = model?.getComponent("grid", 0)?.coordinateSystem?.getRect();
  return rect && rect.width > 0 ? { left: rect.x, width: rect.width } : null;
}
