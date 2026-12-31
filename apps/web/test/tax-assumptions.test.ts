import { createSampleDocument } from "@glideworth/core/samples";
import { describe, expect, it } from "vitest";
import { assumptionsRows } from "../src/features/reports/report-view";

const plan = createSampleDocument().plans[0]!;
const method = (tax: typeof plan.tax) =>
  assumptionsRows({ ...plan, tax }, (n) => Math.round(n * 100) + "%").find(
    ([label]) => label === "Tax method",
  )![1];

describe("active tax assumptions", () => {
  it("includes the sample's separate local and dividend assumptions", () => {
    expect(method(plan.tax)).toContain("24% ordinary income plus 4% local");
    expect(method(plan.tax)).toContain("15% qualified dividends");
    expect(method(plan.tax)).toContain("15% long-term gains");
  });
  it("reports adjusted rates and separately configured bond income", () => {
    const text = method({
      ...plan.tax,
      flat: {
        ...plan.tax.flat,
        modifier: { ordinary: 0.02, capitalGains: -0.2 },
        bondDividends: { treatment: "rate", rate: 0.11 },
      },
    });
    expect(text).toContain("26% ordinary income");
    expect(text).toContain("0% long-term gains");
    expect(text).toContain("11% bond dividends");
  });
  it("does not present dormant rates in location or custom modes", () => {
    expect(method({ ...plan.tax, mode: "estimate", jurisdictions: [] })).toEqual(
      "Estimated from location",
    );
    expect(method({ ...plan.tax, mode: "custom" })).toEqual("Custom brackets");
  });
});
