/**
 * docs/launch/qa-planner.md bug 17: a snapshot recorded this month shows, in today's money, the same
 * total as Current finances. "Today" is the plan's reference month, the month its balances are as of.
 */
import { buildSimulationInput, simulate } from "@glideworth/core";
import { createSampleDocument, createUkSampleDocument } from "@glideworth/core/samples";
import { describe, expect, it } from "vitest";
import {
  recordedHistory,
  deflatorFor,
  snapshotFromFinances,
} from "../src/features/progress/progress-model";

it("plots nominal balances across months once per date, at the recorded FX rate", () => {
  const doc = createUkSampleDocument();
  const date = "2025-02-10";
  const point = {
    ...snapshotFromFinances(doc, date),
    id: "manual",
    householdId: doc.household.id,
    accounts: [
      { accountId: "local", balance: 2500 },
      { accountId: "foreign", balance: 200, currency: "EUR", rateToBase: 0.75 },
    ],
  };
  doc.progress = [
    point,
    { ...point, id: "auto", source: "auto", accounts: [] },
    { ...point, id: "older", date: "2025-01-31" },
  ];
  expect(recordedHistory(doc).map((s) => s.accounts.map((a) => a.balance))).toEqual([
    [2500, 150],
    [2500, 150],
  ]);
  expect(point.accounts[1]!.balance).toBe(200);
});

describe("Progress in today's money", () => {
  for (const make of [createSampleDocument, createUkSampleDocument])
    it(`a snapshot dated in the reference month is not deflated (${make.name})`, () => {
      const doc = make();
      const result = simulate(buildSimulationInput(doc, doc.plans[0]!.id));
      const ref = result.meta.referenceMonth;
      const deflate = deflatorFor(result);
      const snap = snapshotFromFinances(doc, `${ref}-16`);
      // Progress shows netWorth / deflator; Current finances shows the balances as they are.
      for (const day of ["01", "16", "28"]) expect(deflate(`${ref}-${day}`)).toBe(1);
      expect(snap.netWorth / deflate(snap.date)).toBe(snap.netWorth);
    });

  it("still deflates later dates and inflates earlier ones, without a jump at the month end", () => {
    const doc = createSampleDocument();
    const result = simulate(buildSimulationInput(doc, doc.plans[0]!.id));
    const ref = result.meta.referenceMonth;
    const [y, m] = ref.split("-").map(Number) as [number, number];
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    const deflate = deflatorFor(result);
    const monthAfterEnd = iso(new Date(Date.UTC(y, m + 1, 0)));
    const dayAfter = iso(new Date(Date.UTC(y, m, 1)));
    const yearBefore = iso(new Date(Date.UTC(y - 1, m - 1, 1)));
    const inflation = result.periods[0]!.market.inflation;
    expect(inflation).toBeGreaterThan(0);
    expect(deflate(dayAfter)).toBeGreaterThan(1);
    expect(deflate(dayAfter)).toBeLessThan(1 + inflation / 100);
    expect(deflate(monthAfterEnd)).toBeGreaterThan(deflate(dayAfter));
    expect(deflate(yearBefore)).toBeLessThan(1);
  });
});
