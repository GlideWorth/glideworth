/**
 * Chart rebuilds (year click on Results, Sankey year scrub / play on Cash flow) used to call
 * setOption with notMerge and lazyUpdate together. ECharts then left the live series with no data,
 * and the next pointer event threw TypeError: Cannot read properties of undefined (reading
 * 'getRawIndex'). Production recorded that stack on /results and /cashflow.
 */
import * as echarts from "echarts/core";
import { BarChart, SankeyChart } from "echarts/charts";
import { GridComponent, TooltipComponent } from "echarts/components";
import { SVGRenderer } from "echarts/renderers";
import { describe, expect, it } from "vitest";
import { chartUpdateOpts } from "../src/components/charts/echarts";

echarts.use([BarChart, SankeyChart, GridComponent, TooltipComponent, SVGRenderer]);

type SeriesModel = {
  name?: string;
  getData: (type?: string) => unknown;
};

/** ECharts keeps getModel private; tests need the live series data after a rebuild. */
function seriesModel(chart: echarts.ECharts, index = 0): SeriesModel {
  const model = (
    chart as unknown as {
      getModel: () => {
        getSeriesByIndex: (i: number) => SeriesModel;
        getSeries: () => SeriesModel[];
      };
    }
  ).getModel();
  return model.getSeriesByIndex(index);
}

function seriesNames(chart: echarts.ECharts): string[] {
  const model = (
    chart as unknown as {
      getModel: () => { getSeries: () => SeriesModel[] };
    }
  ).getModel();
  return model.getSeries().map((s) => s.name ?? "");
}

function pointerSweep(chart: echarts.ECharts) {
  const zr = chart.getZr() as unknown as {
    handler: { dispatch: (name: string, event: Record<string, number>) => void };
  };
  const w = chart.getWidth();
  const h = chart.getHeight();
  for (const [x, y] of [
    [w * 0.35, h * 0.45],
    [w * 0.55, h * 0.5],
    [0, 0],
  ] as const) {
    zr.handler.dispatch("mousemove", { zrX: x, zrY: y, offsetX: x, offsetY: y });
    zr.handler.dispatch("mouseout", { zrX: x, zrY: y, offsetX: x, offsetY: y });
    zr.handler.dispatch("click", { zrX: x, zrY: y, offsetX: x, offsetY: y });
  }
}

describe("chart updates keep series data for pointer events", () => {
  it("does not combine notMerge with lazyUpdate", () => {
    expect(chartUpdateOpts(false)).toEqual({ notMerge: true });
    expect(chartUpdateOpts(true)).toEqual({ lazyUpdate: true });
  });

  it("lets a Sankey survive a notMerge rebuild and a following pointer event", () => {
    const chart = echarts.init(null, null, { renderer: "svg", ssr: true, width: 640, height: 380 });
    const option = (suffix: string) => ({
      animation: false,
      tooltip: { trigger: "item" as const },
      series: [
        {
          type: "sankey" as const,
          data: [{ name: `in${suffix}` }, { name: "pool" }, { name: `out${suffix}` }],
          links: [
            { source: `in${suffix}`, target: "pool", value: 10 },
            { source: "pool", target: `out${suffix}`, value: 10 },
          ],
        },
      ],
    });
    chart.setOption(option("1"));
    chart.setOption(option("2"), chartUpdateOpts(false));
    const series = seriesModel(chart);
    expect(series.getData()).toBeTruthy();
    expect(series.getData("edge")).toBeTruthy();
    expect(() => pointerSweep(chart)).not.toThrow();
    chart.dispose();
  });

  it("lets a bar chart survive a notMerge rebuild and a following pointer event", () => {
    const chart = echarts.init(null, null, { renderer: "svg", ssr: true, width: 480, height: 280 });
    const option = (data: number[]) => ({
      tooltip: { trigger: "axis" as const },
      xAxis: { type: "category" as const, data: data.map((_, i) => String(i)) },
      yAxis: { type: "value" as const },
      series: [{ type: "bar" as const, data }],
    });
    chart.setOption(option([1, 2, 3, 4]));
    chart.setOption(option([4, 3, 2, 1]), chartUpdateOpts(false));
    expect(seriesModel(chart).getData()).toBeTruthy();
    expect(() => pointerSweep(chart)).not.toThrow();
    chart.dispose();
  });

  it("still drops a series that left the option", () => {
    const chart = echarts.init(null, null, { renderer: "svg", ssr: true, width: 480, height: 280 });
    chart.setOption({
      xAxis: { type: "category", data: ["a", "b"] },
      yAxis: { type: "value" },
      series: [
        { type: "bar", name: "Cash", data: [1, 2] },
        { type: "bar", name: "Taxable", data: [3, 4] },
      ],
    });
    chart.setOption(
      {
        xAxis: { type: "category", data: ["a", "b"] },
        yAxis: { type: "value" },
        series: [{ type: "bar", name: "Income", data: [5, 6] }],
      },
      chartUpdateOpts(false),
    );
    expect(seriesNames(chart)).toEqual(["Income"]);
    chart.dispose();
  });
});
