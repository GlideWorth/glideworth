/** docs/launch/qa-planner.md bug 16: the report's chance of success uses the last check-in's figure. */
import { describe, expect, it } from "vitest";
import { reportChance } from "../src/features/reports/report-view";

const pct = (v: number) => `${Math.round(v * 100)}%`;

describe("report chance of success", () => {
  it("uses this browser's run when there is one", () => {
    expect(reportChance({ successRate: 0.9, trials: 250, example: false }, 0.88, pct)).toBe(
      "90% · 250 trials",
    );
    expect(reportChance({ successRate: 0.9, trials: 250, example: true }, null, pct)).toBe(
      "90% (example data)",
    );
  });
  it("falls back to the last check-in's figure, as the dashboard does", () => {
    expect(reportChance(undefined, 0.88, pct)).toBe("88% at the last check-in");
  });
  it('says "Not run" only when there is neither', () => {
    expect(reportChance(undefined, null, pct)).toBe("Not run");
  });
});
