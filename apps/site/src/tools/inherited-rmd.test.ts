/**
 * Inherited IRA RMD calculator. Divisors are read from core's IRS Single Life Table, so expected
 * values here are the table's own figures; the IRS worked examples in Publication 590-B are reproduced
 * where the publication gives them.
 */
import { irsSingleLifeExpectancy, usRmdStartAge } from "@glideworth/core";
import { describe, expect, it } from "vitest";
import { runTool } from "./engine";
import {
  diedAfterRbd,
  divisorFor,
  type InheritedInputs,
  lastYear,
  ownerStartYear,
  rmdFor,
  schedule,
  WAIVED_THROUGH,
} from "./engine/inherited-rmd";
import { SPECS } from "./specs";
import { defaults, fromQuery, toQuery, validate } from "./state";
import type { Values } from "./types";

const spec = SPECS["inherited-rmd"];
const vals = (over: Values = {}): Values => ({ ...defaults(spec), ...over });
const base: InheritedInputs = {
  died: 2023,
  ownerBorn: 1945,
  born: 1975,
  type: "designated",
  year: 2026,
  balance: 300_000,
  growth: 0,
};
const inp = (over: Partial<InheritedInputs> = {}): InheritedInputs => ({ ...base, ...over });

describe("inherited RMD: the required beginning date", () => {
  it("is 1 April of the year after the owner's start-age year", () => {
    // Born 1955: start age 73 (SECURE 2.0), reached in 2028, so the RBD is 1 April 2029.
    expect(usRmdStartAge(1955)).toBe(73);
    expect(ownerStartYear(1955)).toBe(2028);
    expect(diedAfterRbd({ died: 2028, ownerBorn: 1955 })).toBe(false);
    expect(diedAfterRbd({ died: 2029, ownerBorn: 1955 })).toBe(true);
  });
});

describe("inherited RMD: divisors from the Single Life Table", () => {
  it("uses the beneficiary's factor in the year after death, less one a year", () => {
    const i = inp({ ownerBorn: 1960 }); // died before RBD: only the beneficiary's life expectancy
    expect(divisorFor(i, 2024)).toBeCloseTo(irsSingleLifeExpectancy(49), 10);
    expect(divisorFor(i, 2026)).toBeCloseTo(irsSingleLifeExpectancy(49) - 2, 10);
  });

  it("uses the owner's remaining life expectancy when they died after the RBD and it is longer", () => {
    // Owner 78 at death (12.6), beneficiary 74 the year after (15.6): the beneficiary's is longer.
    const older = inp({ born: 1950, type: "eligible" });
    expect(divisorFor(older, 2026)).toBeCloseTo(irsSingleLifeExpectancy(74) - 2, 10);
    // Beneficiary 90 the year after (5.7 - 2 = 3.7 in 2026) against the owner at 78 (12.6 - 3 = 9.6).
    const veryOld = inp({ born: 1934, type: "eligible" });
    expect(divisorFor(veryOld, 2026)).toBeCloseTo(irsSingleLifeExpectancy(78) - 3, 10);
  });
});

describe("inherited RMD: the 10-year rule", () => {
  it("has yearly RMDs when the owner died after the RBD, and takes the rest in year ten", () => {
    const i = inp();
    expect(rmdFor(i, 2026, 300_000)).toMatchObject({ kind: "rmd" });
    expect(rmdFor(i, 2026, 300_000).rmd).toBeCloseTo(
      300_000 / (irsSingleLifeExpectancy(49) - 2),
      6,
    );
    expect(lastYear(i)).toBe(2033);
    expect(rmdFor(i, 2033, 50_000)).toEqual({ rmd: 50_000, divisor: null, kind: "all" });
  });

  it("has no yearly RMDs when the owner died before the RBD", () => {
    expect(rmdFor(inp({ ownerBorn: 1960 }), 2026, 300_000)).toMatchObject({ rmd: 0, kind: "none" });
  });

  it("waives the yearly RMDs through 2024 (Notice 2024-35)", () => {
    expect(WAIVED_THROUGH).toBe(2024);
    expect(rmdFor(inp({ died: 2021 }), 2024, 100_000)).toMatchObject({ rmd: 0, kind: "waived" });
    expect(rmdFor(inp({ died: 2021 }), 2025, 100_000).kind).toBe("rmd");
  });

  it("projects to an empty account by the end of year ten", () => {
    const rows = schedule(inp({ growth: 0.05 }));
    expect(rows[rows.length - 1]!.year).toBe(2033);
    expect(rows[rows.length - 1]!.kind).toBe("all");
  });
});

describe("inherited RMD: the tool", () => {
  it("renders both beneficiary types without NaN", async () => {
    for (const type of ["designated", "eligible"])
      for (const ownerBorn of [1940, 1955, 1960]) {
        const vm = await runTool("inherited-rmd", vals({ type, ownerBorn }));
        expect(JSON.stringify(vm)).not.toMatch(/NaN|Infinity/);
      }
  });

  it("rejects a year past the 10-year deadline and a year before the death", () => {
    expect(validate(spec, vals({ year: 2034 })).year).toBeTruthy();
    expect(validate(spec, vals({ year: 2023 })).year).toBeTruthy();
  });

  it("round-trips its inputs through the URL", () => {
    const v = vals({ type: "eligible", died: 2022, ownerBorn: 1950, born: 1952 });
    expect(fromQuery(spec, toQuery(spec, v)).values).toEqual(v);
  });
});

describe("inherited RMD: IRS Publication 590-B worked examples", () => {
  it("“Redetermination of initial life expectancies”: father died in 2021 at 80, beneficiary 55 in 2022; 2026 divisor 27.6 (31.6 − 4)", () => {
    const i = inp({ died: 2021, ownerBorn: 1941, born: 1967, type: "eligible", year: 2026 });
    expect(irsSingleLifeExpectancy(55)).toBe(31.6);
    expect(divisorFor(i, 2026)).toBeCloseTo(27.6, 10);
  });

  it("“Table I (Single Life Expectancy)”: an eligible designated beneficiary starting in 2026 at 57 uses 29.8", () => {
    // Owner died in 2025 before their required beginning date: only the beneficiary's own factor.
    const i = inp({ died: 2025, ownerBorn: 1962, born: 1969, type: "eligible", year: 2026 });
    expect(divisorFor(i, 2026)).toBe(29.8);
    expect(rmdFor(i, 2026, 100_000).rmd).toBeCloseTo(100_000 / 29.8, 6);
  });
});
