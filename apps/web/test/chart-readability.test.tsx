/**
 * Chart readability fixes: the Results chart's milestone labels never overlap or run off the chart,
 * the dashboard chart names every colour, the percentile fan scales to the typical outcome, the
 * dataset text sits behind "About this data", Cash flow opens on the first full year, and the Taxes
 * chart explains a year whose capital gains come from selling the home.
 */
import { buildSimulationInput, simulate } from "@glideworth/core";
import {
  createSampleDocument,
  createUaeSampleDocument,
  createUkSampleDocument,
} from "@glideworth/core/samples";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fitLabel, labelWidth } from "../src/components/charts/label-layout";
import { DatasetChooser } from "../src/features/chance/chance-page";
import { FanChart, fanYMax, niceCeil } from "../src/features/chance/chance-charts";
import { laneLayout } from "../src/features/results/lane-layout";
import { buildEntityIndex, timelineEvents } from "../src/features/results/model";
import { ProjectionChart } from "../src/features/results/projection-chart";
import { assetSaleNote } from "../src/features/taxes/tax-model";
import { firstFullPeriod } from "../src/lib/period";

type Option = Record<string, unknown> & {
  legend?: { show?: boolean; data?: (string | { name: string; icon: string })[] };
  yAxis?: { max?: number };
};
const options: Option[] = [];
vi.mock("../src/components/charts/echarts-runtime", () => ({
  init: () => ({
    setOption: (o: Option) => options.push(o),
    resize: () => {},
    getZr: () => ({ on: () => {}, refreshImmediately: () => {} }),
    on: () => {},
    off: () => {},
    dispatchAction: () => {},
    dispose: () => {},
  }),
}));

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  options.length = 0;
  vi.unstubAllGlobals();
});

function project(doc: ReturnType<typeof createSampleDocument>) {
  const plan = doc.plans.find((p) => p.isMain) ?? doc.plans[0]!;
  const input = buildSimulationInput(doc, plan.id);
  return {
    plan,
    input,
    result: simulate({ ...input, options: { ...input.options, strict: false } }),
  };
}

function withWorkspace(node: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  client.setQueryData(["workspace"], { doc: createSampleDocument(), source: "sample" });
  return <QueryClientProvider client={client}>{node}</QueryClientProvider>;
}

/** Labels on the same line must not touch, and every label stays inside the plot. */
function expectReadable(placements: ReturnType<typeof laneLayout>["placements"], width: number) {
  const shown = placements.filter((p) => p.visible);
  for (const p of shown) {
    expect(p.left).toBeGreaterThanOrEqual(0);
    expect(p.right).toBeLessThanOrEqual(width);
  }
  for (const a of shown)
    for (const b of shown)
      if (a !== b && a.line === b.line) expect(a.right <= b.left || b.right <= a.left).toBe(true);
}

describe("Results chart: milestone labels", () => {
  it("puts two life expectancies four years apart on separate lines, inside the chart", () => {
    const events = [
      { periodIndex: 15, label: "Retirement", labelled: true },
      { periodIndex: 50, label: "Avery life expectancy", labelled: true },
      { periodIndex: 54, label: "Jordan life expectancy", labelled: true },
    ];
    for (const width of [1200, 340]) {
      const { placements, lines } = laneLayout(events, { start: 0, end: 54 }, width);
      expectReadable(placements, width);
      expect(placements[1]!.line).not.toBe(placements[2]!.line);
      expect(lines).toBeGreaterThanOrEqual(2);
      // Near the right edge the label goes to the left of its flag.
      expect(placements[2]!.side).toBe("left");
    }
  });

  it("lays out every sample household's markers without overlaps at desktop and phone widths", () => {
    for (const make of [createSampleDocument, createUkSampleDocument, createUaeSampleDocument]) {
      const { plan, result } = project(make());
      const events = timelineEvents(result, plan).map((e) => ({
        periodIndex: e.periodIndex,
        label: e.label,
        labelled: e.type === "milestone" || e.type === "shortfall",
      }));
      for (const width of [1200, 340]) {
        const view = { start: 0, end: result.periods.length - 1 };
        expectReadable(laneLayout(events, view, width).placements, width);
        // Zoomed in on the last ten years: markers outside take no room, the rest still fit.
        const zoomed = { start: result.periods.length - 10, end: result.periods.length - 1 };
        expectReadable(laneLayout(events, zoomed, width).placements, width);
      }
    }
  });

  it("hides markers outside the zoomed range", () => {
    const { placements } = laneLayout(
      [{ periodIndex: 2, label: "Retirement", labelled: true }],
      { start: 10, end: 20 },
      600,
    );
    expect(placements[0]!.visible).toBe(false);
  });

  it("shortens a label that fits on neither side of its marker", () => {
    const long = "A very long milestone name that cannot fit anywhere";
    const fit = fitLabel(long, 100, 200);
    expect(fit.text.endsWith("…")).toBe(true);
    expect(fit.left).toBeGreaterThanOrEqual(0);
    expect(fit.right).toBeLessThanOrEqual(200);
    expect(labelWidth(fit.text)).toBeLessThanOrEqual(100);
    // A label that fits keeps its full text.
    expect(fitLabel("Retirement", 100, 600).text).toBe("Retirement");
  });
});

describe("Dashboard chart: legend", () => {
  it("names every colour of the compact net-worth chart", async () => {
    const doc = createSampleDocument();
    const { plan, result } = project(doc);
    render(
      withWorkspace(
        <ProjectionChart
          result={result}
          basis="real"
          locale="en-US"
          currency="USD"
          index={buildEntityIndex(doc, plan)}
          plan={plan}
          mode="netWorth"
          kind="bar"
          compact
          legend
          height={260}
        />,
      ),
    );
    await waitFor(() => expect(options.length).toBeGreaterThan(0));
    const o = options.at(-1)!;
    const series = (o.series as { name: string; type: string }[]).filter((s) => s.type === "bar");
    expect(o.legend!.show).toBe(true);
    for (const s of series) expect(o.legend!.data).toContain(s.name);
    expect(o.legend!.data).toContain("Net worth");
  });
});

describe("Chance of success: percentile fan range", () => {
  it("rounds up to a readable number", () => {
    expect(niceCeil(12.65e6)).toBe(15e6);
    expect(niceCeil(1.04e6)).toBe(1.2e6);
    expect(niceCeil(1e6)).toBe(1e6);
    expect(niceCeil(0.0715)).toBe(0.08);
  });

  it("fits the 75th percentile, median and plan line, letting the top band run off", () => {
    // The US sample's shape: 95th percentile near $21M, 75th near $11M, median near $6M.
    const cap = fanYMax({
      p75: [1e6, 5e6, 11e6],
      p95: [1e6, 9e6, 21e6],
      others: [
        [1e6, 3e6, 6.2e6],
        [1e6, 2e6, null],
      ],
    });
    expect(cap).toBe(15e6);
    // A plan line or highlighted trial above the 75th percentile stays in view.
    expect(fanYMax({ p75: [5e6], p95: [21e6], others: [[14e6]] })).toBe(20e6);
  });

  it("keeps the chart's own scale when the 95th percentile already fits", () => {
    expect(fanYMax({ p75: [2e6], p95: [2.2e6], others: [] })).toBeUndefined();
    expect(fanYMax({ p75: [0], p95: [0], others: [] })).toBeUndefined();
  });

  it("shows each fan line once with its actual stroke in the legend and hover key", async () => {
    const doc = createSampleDocument();
    const det = simulate(buildSimulationInput(doc, doc.plans[0]!.id));
    const years = det.periods.slice(1, 4).map((p) => p.year);
    const mc = {
      years,
      percentiles: [
        {
          metric: "netWorth",
          years,
          bands: [0.05, 0.25, 0.5, 0.75, 0.95].map((p) => ({
            p,
            values: years.map(() => p * 1e6),
          })),
        },
      ],
    };
    render(withWorkspace(<FanChart mc={mc as never} det={det} metric="netWorth" basis="real" />));
    await waitFor(() => expect(options.length).toBeGreaterThan(0));
    const o = options.at(-1)!;
    const html = (o.tooltip as { formatter: (params: unknown) => string }).formatter([
      { seriesIndex: 4, dataIndex: 0, value: 500000 },
      { seriesIndex: 5, dataIndex: 0, value: 700000 },
    ]);
    for (const name of ["Median", "Plan assumptions", "95th percentile"])
      expect(html.split(name).length).toBe(2);
    expect(html).toContain("2px dashed");
    expect(html).toContain("2px solid");
    expect(o.legend?.show).toBe(true);
    const icons = o.legend!.data as { name: string; icon: string }[];
    expect(icons[0]!.icon).not.toBe(icons[1]!.icon);
    expect(icons[1]!.icon).toContain("path://");
  });
  it("caps the chart by default and offers the full range", async () => {
    const p = (v: number) => [v, v * 2, v * 4];
    const mc = {
      trials: 100,
      years: [2030, 2031, 2032],
      percentiles: [
        {
          metric: "netWorth",
          years: [2030, 2031, 2032],
          bands: [
            { p: 0.05, values: p(0.5e6) },
            { p: 0.25, values: p(0.8e6) },
            { p: 0.5, values: p(1e6) },
            { p: 0.75, values: p(1.5e6) },
            { p: 0.95, values: p(5e6) },
          ],
        },
      ],
    };
    render(
      withWorkspace(<FanChart mc={mc as never} det={undefined} metric="netWorth" basis="real" />),
    );
    await waitFor(() => expect(options.length).toBeGreaterThan(0));
    expect(options.at(-1)!.yAxis!.max).toBe(8e6);
    fireEvent.click(screen.getByLabelText(/Show full range/));
    await waitFor(() => expect(options.at(-1)!.yAxis!.max).toBeUndefined());
  });
});

describe("Chance of success: About this data", () => {
  it("keeps the pickers in view and the source, licence and method text in a closed disclosure", () => {
    const doc = createSampleDocument();
    const settings = doc.plans[0]!.monteCarlo;
    render(withWorkspace(<DatasetChooser value={settings} set={() => {}} />));
    expect(screen.getByText("Historical data set")).toBeTruthy();
    expect(screen.getByText("Returns")).toBeTruthy();
    const details = screen.getByText("About this data").closest("details")!;
    expect(details.open).toBe(false);
    // The citations are still there, one click away.
    expect(details.textContent).toContain("Source:");
    expect(details.textContent).toContain("Licence:");
  });
});

describe("Cash flow: the year it opens on", () => {
  it("skips a partial first year when the plan starts mid-year", () => {
    const doc = createSampleDocument();
    doc.finances.asOf = "2026-11";
    const { result } = project(doc);
    expect(result.periods[0]!.months).toBeLessThan(12);
    const i = firstFullPeriod(result.periods);
    expect(i).toBe(1);
    expect(result.periods[i]!.months).toBe(12);
  });

  it("opens on the first year when the plan starts in January", () => {
    const doc = createSampleDocument();
    doc.finances.asOf = "2027-01";
    const { result } = project(doc);
    expect(result.periods[0]!.months).toBe(12);
    expect(firstFullPeriod(result.periods)).toBe(0);
  });

  it("falls back to the first year when no year is full", () => {
    expect(firstFullPeriod([{ months: 5 }])).toBe(0);
    expect(firstFullPeriod([])).toBe(0);
  });
});

describe("Taxes: a year of capital gains from a home sale", () => {
  const home = { id: "ra-home", name: "Home" };
  const period = (gains: number) => ({
    taxes: { lines: [{ kind: "capital-gains", amount: gains }] },
    realAssets: [{ assetId: "ra-home", saleProceeds: 2_700_000 }],
  });

  it("says the home is sold once the savings run out, in the US sample's last year", () => {
    const doc = createSampleDocument();
    const { input, result } = project(doc);
    const last = result.periods.at(-1)!;
    expect(last.taxes.lines.some((l) => l.kind === "capital-gains" && l.amount > 1000)).toBe(true);
    expect(assetSaleNote(last, input.finances.realAssets)).toBe(
      "Home is sold this year to pay for spending once the savings run out, and the gain on the sale is taxed as a capital gain.",
    );
    // Earlier years have no note.
    expect(
      result.periods.slice(0, -1).map((p) => assetSaleNote(p, input.finances.realAssets)),
    ).toEqual(result.periods.slice(0, -1).map(() => null));
  });

  it("says a planned sale was planned, and stays quiet without capital gains tax", () => {
    expect(assetSaleNote(period(5000), [{ ...home, sale: { at: "2040-01" } }])).toBe(
      "Home is sold this year as planned, and the gain on the sale is taxed as a capital gain.",
    );
    expect(assetSaleNote(period(0), [home])).toBeNull();
  });
});
