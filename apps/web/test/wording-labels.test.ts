/**
 * Labels that have to suit the household: house-sale money is named as such rather than as "Saved"
 * or "Contributions", the taxable brokerage hint fits the household's country, and the main plan
 * cannot be archived. Synthetic sample households only.
 */
import { buildSimulationInput, type ProjectionResult, simulate } from "@glideworth/core";
import { createSampleDocument, SAMPLE_PLAN_ID } from "@glideworth/core/samples";
import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it } from "vitest";
import { accountTypeHint } from "../src/features/plan-editor/state/labels";
import {
  loadDocument,
  resetEditorStore,
  useEditorStore,
} from "../src/features/plan-editor/state/doc-store";
import { MAIN_PLAN_ARCHIVE_MESSAGE, setPlanStatus } from "../src/features/plans/plan-actions";
import { buildEntityIndex, modeSeries, tableColumns } from "../src/features/results/model";
import { yearNarrative } from "../src/features/results/narrative";
import {
  saleBreakdowns,
  saleMoneySaved,
  savedExceptSales,
} from "../src/features/results/sale-money";

const doc = createSampleDocument();
const plan = doc.plans.find((p) => p.id === SAMPLE_PLAN_ID)!;
const result: ProjectionResult = simulate(buildSimulationInput(doc, plan.id));
const index = buildEntityIndex(doc, plan);
const money = (v: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(v);
/** The year the US sample sells its home ("Sell if needed") and saves what is left. */
const saleYear = result.periods.findIndex((p) => saleMoneySaved(p) > 0.5);

describe("house-sale money", () => {
  it("shows the actual sale price, fees and payoff only in the sale period", () => {
    const projection = simulate(buildSimulationInput(doc, plan.id, { trace: "summary" }));
    const sales = saleBreakdowns(projection.trace, saleYear);
    expect(sales).toHaveLength(1);
    const sale = sales[0]!;
    const line = projection.periods[saleYear]!.realAssets.find((a) => a.assetId === sale.assetId)!;
    expect(sale.value - sale.fee - sale.loan).toBeCloseTo(line.saleProceeds!, 6);
    expect(sale.net).toBeCloseTo(line.saleProceeds!, 6);
    expect(saleBreakdowns(projection.trace, saleYear - 1)).toEqual([]);
    expect(saleBreakdowns([], saleYear)).toEqual([]);
  });
  it("the sample sells its home in a year that pays the money into accounts", () => {
    expect(saleYear).toBeGreaterThan(-1);
    const p = result.periods[saleYear]!;
    expect(p.totals.contributions).toBeGreaterThan(0);
    expect(saleMoneySaved(p) + savedExceptSales(p)).toBeCloseTo(p.totals.contributions, 6);
  });

  it("the Results table keeps it out of Contributions and shows it in its own column", () => {
    const cols = tableColumns(result, index);
    const contrib = cols.find((c) => c.id === "contributions")!;
    const sale = cols.find((c) => c.id === "saleSaved")!;
    const p = result.periods[saleYear]!;
    expect(contrib.get(p)).toBeCloseTo(savedExceptSales(p), 6);
    expect(contrib.get(p)).toBeLessThan(p.totals.contributions - 0.5);
    expect(sale.get(p)).toBeCloseTo(saleMoneySaved(p), 6);
    expect(sale.defaultOn).toBe(true);
  });

  it("the cash-flow chart draws it as its own series", () => {
    const pal = { theme: "light" as const, surface: "#fff", ink: "#000", negative: "#b0452e" };
    const s = modeSeries(result, "cashFlow", "nominal", index, pal);
    const sale = s.series.find((x) => x.id === "saleSaved");
    const contrib = s.series.find((x) => x.id === "contributions")!;
    expect(sale?.values[saleYear]).toBeCloseTo(saleMoneySaved(result.periods[saleYear]!), 6);
    expect(contrib.values[saleYear]).toBeCloseTo(savedExceptSales(result.periods[saleYear]!), 6);
  });

  it("the year's story names the sale instead of calling it saved", () => {
    const p = result.periods[saleYear]!;
    const story = yearNarrative(result, saleYear, "nominal", index, money, (v) => `${v}`);
    const text = story.map((l) => l.text).join(" ");
    const home = index.assets.get(p.realAssets.find((a) => (a.saleProceeds ?? 0) > 0.5)!.assetId)!;
    expect(text).toContain(`${money(saleMoneySaved(p))} from selling ${home} went into`);
    expect(text).not.toContain(`${money(p.totals.contributions)} was saved`);
  });
});

describe("taxable brokerage hint", () => {
  it("does not say non-UK in a US household", () => {
    expect(accountTypeHint("taxable", "US")).toBe(
      "Brokerage account: gains and dividends are taxable.",
    );
    expect(accountTypeHint("taxable", "US")).not.toMatch(/UK/);
  });

  it("tells a UK household it is an account held abroad", () => {
    expect(accountTypeHint("taxable", "GB")).toMatch(/outside the UK/);
  });

  it("leaves the other hints as they were", () => {
    expect(accountTypeHint("uk-isa", "GB")).toMatch(/ISA/);
  });
});

describe("archiving the main plan", () => {
  beforeEach(() => {
    resetEditorStore();
    loadDocument(createSampleDocument(), "sample");
  });

  it("is refused with a plain message, and the plan stays main and active", async () => {
    const main = useEditorStore.getState().draft!.plans.find((p) => p.isMain)!;
    await expect(setPlanStatus(new QueryClient(), main, "archive")).rejects.toThrow(
      MAIN_PLAN_ARCHIVE_MESSAGE,
    );
    const after = useEditorStore.getState().draft!.plans.find((p) => p.id === main.id)!;
    expect(after).toMatchObject({ isMain: true, status: "active" });
  });

  it("still archives another plan", async () => {
    const other = useEditorStore.getState().draft!.plans.find((p) => !p.isMain)!;
    await setPlanStatus(new QueryClient(), other, "archive");
    const after = useEditorStore.getState().draft!.plans.find((p) => p.id === other.id)!;
    expect(after.status).toBe("archived");
  });
});
