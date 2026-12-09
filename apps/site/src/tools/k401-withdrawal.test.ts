/**
 * 401(k) withdrawal calculator. Statutory figures are checked against core and the IRS's own example
 * (Publication 575, "Rollovers": a $10,000 eligible rollover distribution, $2,000 withheld, $8,000
 * received). Income tax is checked against core's federal plug-in, which carries the IRS vectors, so
 * no tax amount is typed in here.
 */
import { US_FIXED } from "@glideworth/core";
import { describe, expect, it } from "vitest";
import { runTool } from "./engine";
import {
  ACCESS_AGE,
  costOf,
  grossFor,
  k401Withdrawal,
  PENALTY_RATE,
  readInputs,
  WITHHOLDING_RATE,
} from "./engine/k401-withdrawal";
import { analyse, usTaxInput } from "./engine/us-tax";
import { SPECS } from "./specs";
import { defaults, fromQuery, toQuery } from "./state";
import type { Values } from "./types";

const spec = SPECS["k401-withdrawal"];
const vals = (over: Values = {}): Values => ({ ...defaults(spec), ...over });

describe("401(k) withdrawal: statutory figures", () => {
  it("uses 72(t)'s 10% and 59½ as core holds them, and 3405(c)'s 20%", () => {
    expect(PENALTY_RATE).toBe(US_FIXED.earlyWithdrawalPenalty);
    expect(PENALTY_RATE).toBe(0.1);
    expect(ACCESS_AGE).toBe(59.5);
    expect(WITHHOLDING_RATE).toBe(0.2);
  });

  it("reproduces the IRS Publication 575 example: $10,000 paid to you, $2,000 withheld, $8,000 received", () => {
    const r = costOf(readInputs(vals()), 10_000);
    expect(r.withheld).toBe(2_000);
    expect(r.cheque).toBe(8_000);
  });

  it("adds 10% of the withdrawal before 59½ and nothing under the rule of 55 or after 59½", () => {
    const i = readInputs(vals());
    expect(costOf(i, 10_000, "under").penalty).toBeCloseTo(1_000, 6);
    expect(costOf(i, 10_000, "rule55").penalty).toBe(0);
    expect(costOf(i, 10_000, "over").penalty).toBe(0);
  });
});

describe("401(k) withdrawal: income tax from the federal plug-in", () => {
  it("is the plug-in's tax with the withdrawal less the tax without it", () => {
    const i = readInputs(vals({ status: "single", other: 40_000, age: 45 }));
    // An independent route: the whole year's tax with the withdrawal as a traditional-account
    // withdrawal, less the year without it.
    const total = (extra: number) =>
      analyse(
        usTaxInput({
          year: i.year,
          status: i.status,
          ages: i.ages,
          income: [{ id: "other", character: "pension", amount: i.other }],
          deferredWithdrawals: extra,
        }),
      ).total;
    const r = costOf(i, 25_000);
    expect(r.incomeTax).toBeCloseTo(total(25_000) - total(0), 2);
    expect(r.incomeTax).toBeGreaterThan(0);
    expect(r.keep).toBeCloseTo(25_000 - r.incomeTax - r.penalty, 6);
    expect(r.dueAtFiling).toBeCloseTo(r.incomeTax + r.penalty - r.withheld, 6);
  });

  it("is zero when the standard deduction covers the withdrawal", () => {
    const r = costOf(readInputs(vals({ status: "single", other: 0, age: 45 })), 1_000);
    expect(r.incomeTax).toBe(0);
  });

  it("works back from the sum needed after tax", () => {
    const i = readInputs(vals());
    const g = grossFor(i, 20_000);
    expect(costOf(i, g).keep).toBeGreaterThanOrEqual(20_000 - 0.01);
    expect(costOf(i, g - 1).keep).toBeLessThan(20_000);
    expect(k401Withdrawal(vals({ mode: "net", amount: 20_000 })).r.gross).toBe(g);
  });
});

describe("401(k) withdrawal: the tool", () => {
  it("renders every mode and age choice with finite figures", async () => {
    for (const mode of ["gross", "net"])
      for (const access of ["under", "rule55", "over"])
        for (const amount of [0, 5_000, 250_000]) {
          const vm = await runTool("k401-withdrawal", vals({ mode, access, amount }));
          expect(vm.headline).not.toMatch(/NaN|Infinity|undefined/);
          for (const f of vm.figures) expect(f.value).not.toMatch(/NaN|Infinity/);
        }
  });

  it("round-trips its inputs through the URL", () => {
    const v = vals({ mode: "net", access: "rule55", amount: 12_345, other: 7_000 });
    expect(fromQuery(spec, toQuery(spec, v)).values).toEqual(v);
  });
});
