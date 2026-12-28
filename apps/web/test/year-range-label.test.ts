import { describe, expect, it } from "vitest";
import { yearRangeLabel } from "../src/features/cashflow/year-range-label";

describe("cash flow year-range label", () => {
  it("shows a single year alone, without a 1-year combined range", () => {
    expect(yearRangeLabel(2080, 2080, 1, true)).toBe("2080");
    expect(yearRangeLabel(2080, 2080, 1, false)).toBe("2080");
  });

  it("pluralizes a multi-year range and keeps the partial-month note", () => {
    expect(yearRangeLabel(2027, 2035, 9, false)).toBe("2027–2035 (9 years combined)");
    expect(yearRangeLabel(2026, 2027, 2, true)).toBe("2026–2027 (2 years combined, actual months)");
  });
});
