import { expect, it } from "vitest";
import { failureTiming } from "../src/features/chance/failure-timing";
const result = {
  years: [2047, 2048, 2049],
  ages: { a: [67.9, 68.9, 69.9] },
  failureYearHistogram: [
    { year: 2047, count: 1 },
    { year: 2049, count: 67 },
  ],
};
it("distinguishes the earliest spending gap and the distribution among unsuccessful trials", () => {
  const text = failureTiming({ ...result, successDefinition: { kind: "all-funded" } }, "a");
  expect(text).toContain("2047");
  expect(text).toContain("age 67 at period start");
  expect(text).toContain("1 of 68");
  expect(text).toContain("The other 67 first missed it in 2049.");
});
it("does not infer a missed bill from a balance goal or invent a missing age", () => {
  const text = failureTiming({ ...result, successDefinition: { kind: "never-depleted" } }, "other");
  expect(text).toContain("Earliest missed goal");
  expect(text).not.toContain("age");
  expect(
    failureTiming({
      ...result,
      successDefinition: { kind: "end-floor", metric: "netWorth", floor: 5000 },
    }),
  ).not.toContain("2047");
  expect(failureTiming({ failureYearHistogram: [] })).toBeNull();
});

it("summarises the later range and omits an unavailable age", () => {
  const text = failureTiming(
    {
      ...result,
      ages: { a: [NaN] },
      successDefinition: { kind: "liquid-floor", floor: 100 },
      failureYearHistogram: [
        { year: 2047, count: 5 },
        { year: 2049, count: 8 },
        { year: 2050, count: 30 },
        { year: 2051, count: 25 },
      ],
    },
    "a",
  );
  expect(text).toBe(
    "Earliest missed goal in 2047. 5 of 68 unsuccessful trials first missed the goal then. The other 63 first missed it between 2049 and 2051.",
  );
});
