import { afterEach, describe, expect, it } from "vitest";
import { plannerUrl } from "../../site/src/tools/carry";
import { SPECS } from "../../site/src/tools/specs";
import { defaults, isActive, toQuery } from "../../site/src/tools/state";
import type { ToolId, Values } from "../../site/src/tools/types";
import {
  applyHandoff,
  clearHandoff,
  HANDOFF_TOOLS,
  handoffHighlights,
  parseHandoff,
  readHandoff,
  stashHandoff,
} from "../src/features/cloud/handoff";
import { buildSetupDocument, defaultAnswers } from "../src/features/onboarding/build-document";

const now = new Date("2026-11-16T12:00:00Z");

function fromCalculator(id: ToolId, overrides: Values = {}) {
  const spec = SPECS[id];
  const url = new URL(plannerUrl(spec, { ...defaults(spec), ...overrides }));
  return parseHandoff(url.hash || url.search)!;
}

afterEach(clearHandoff);

describe("calculator links from the site to guided setup", () => {
  it("recognises every calculator in the site registry", () => {
    expect(Object.keys(HANDOFF_TOOLS).sort()).toEqual(Object.keys(SPECS).sort());
  });

  it("accepts every choice and field boundary, including options hidden by default", () => {
    for (const spec of Object.values(SPECS)) {
      for (const f of spec.fields) {
        const active = f.showWhen ? { [f.showWhen.key]: f.showWhen.values[0]! } : {};
        const inputs = f.kind === "select" ? f.options.map((o) => o.value) : [f.min, f.max];
        for (const input of inputs) {
          const h = fromCalculator(spec.id, { ...active, [f.key]: input });
          expect(h.values[f.key] ?? h.comparisons?.[f.key], spec.id + "/" + f.key).toBe(
            String(input),
          );
        }
      }
    }
  });

  for (const spec of Object.values(SPECS)) {
    it(`keeps the active ${spec.id} inputs across sign-up and accounts for them in setup`, () => {
      const values = defaults(spec);
      const handoff = fromCalculator(spec.id);
      expect(handoff?.tool).toBe(spec.id);
      // Existing links placed the exact same fields on the query string.
      expect(parseHandoff(`?from=tool&tool=${spec.id}&${toQuery(spec, values)}`)).toEqual(handoff);
      stashHandoff(handoff);
      expect(readHandoff()).toEqual(handoff);
      const { answers, skipped, review } = applyHandoff(handoff, now);
      expect(handoffHighlights(handoff, now).length).toBeGreaterThan(0);
      for (const field of spec.fields) {
        if (!isActive(field, values)) {
          expect(handoff.values[field.key], field.key).toBeUndefined();
          continue;
        }
        const value = handoff.values[field.key] ?? handoff.comparisons?.[field.key];
        expect(value, field.key).toBe(String(values[field.key]));
      }
      expect(review.map((row) => row.key)).toEqual(skipped);
      expect(review.every((row) => row.label && row.value)).toBe(true);
      const doc = buildSetupDocument(
        {
          ...answers,
          you: { ...answers.you, name: "Alex" },
          partner: answers.partner && { ...answers.partner, name: "Sam" },
          region: answers.country === "US" ? "TX" : answers.region,
        },
        { now },
      );
      expect(doc.household.currency).toBe(answers.currency);
    });
  }
});

describe("setup mappings", () => {
  it("uses exact month of birth for pension age and the UK country preset without a currency input", () => {
    const { answers } = applyHandoff(fromCalculator("uk-pension-age", { by: 1977, bm: "9" }), now);
    expect(answers).toMatchObject({
      country: "GB",
      currency: "GBP",
      you: { birthMonth: "1977-09" },
    });
    expect(answers.includeStatePension).toBe(false);
  });

  it("keeps Scottish UK FIRE savings separate from locked pensions, contributions and State Pension", () => {
    const { answers, review } = applyHandoff(
      fromCalculator("uk-fire", {
        region: "SCT",
        age: 38,
        retire: 49,
        planTo: 99,
        pension: 45678,
        isa: 12400,
        spend: 34700,
        sp: 78,
      }),
      now,
    );
    expect(answers).toMatchObject({
      country: "GB",
      currency: "GBP",
      region: "SCT",
      you: { birthMonth: "1988-01" },
      retirementAge: 49,
      lifeExpectancy: 99,
      includeStatePension: false,
      spending: { essential: 34700, frequency: "yearly" },
    });
    expect(answers.accounts.find((a) => a.type === "uk-isa")?.balance).toBe(12400);
    expect(answers.accounts.find((a) => a.type === "uk-sipp")?.balance).toBe(45678);
    expect(answers.salary.me).toBe(0);
    expect(review).toContainEqual(expect.objectContaining({ key: "sp", value: "78%" }));
    expect(review.map((row) => row.key)).toEqual(expect.arrayContaining(["penSave", "isaSave"]));
    expect(
      applyHandoff(fromCalculator("uk-fire", { sp: 100 }), now).answers.includeStatePension,
    ).toBe(true);
  });

  it("treats UK drawdown's net income target as annual spending and keeps weekly pension precision", () => {
    const { answers, review } = applyHandoff(
      fromCalculator("uk-drawdown", {
        region: "sct",
        pot: 321098,
        income: 22345,
        age: 61,
        sp: 145.75,
        other: 5432,
      }),
      now,
    );
    expect(answers).toMatchObject({
      country: "GB",
      region: "SCT",
      currency: "GBP",
      salary: { me: 0 },
      spending: { essential: 22345, frequency: "yearly" },
      includeStatePension: false,
    });
    expect(answers.accounts.find((a) => a.type === "uk-sipp")?.balance).toBe(321098);
    expect(review).toContainEqual({ key: "sp", label: "State Pension per week", value: "£145.75" });
    const none = applyHandoff(fromCalculator("uk-drawdown", { region: "ruk", sp: 0 }), now);
    expect(none.answers.region).toBe("ENG");
    expect(none.highlights).toContain("no State Pension");
    const doc = buildSetupDocument(
      { ...none.answers, you: { ...none.answers.you, name: "Alex" } },
      { now },
    );
    expect(doc.plans[0]?.income).toEqual([]);
  });

  it("annualises UAE basic wages once, preserves the chosen unit and keeps duration out of goals", () => {
    const { answers, review, notes } = applyHandoff(
      fromCalculator("uae-gratuity", {
        cur: "USD",
        wage: 3456,
        years: 7.75,
        ret: -1.5,
      }),
      now,
    );
    expect(answers).toMatchObject({ country: "AE", currency: "USD", salary: { me: 41472 } });
    expect(answers.lifeExpectancy).toBe(defaultAnswers("AE", now).lifeExpectancy);
    expect(review).toContainEqual({ key: "years", label: "Years of service", value: "7.75" });
    expect(notes.join(" ")).toMatch(/allowances/);
  });

  it("uses the selected US tax year to derive both birth years, and never counts withdrawals as salary", () => {
    const { answers, skipped } = applyHandoff(
      fromCalculator("retirement-tax", {
        year: "2027",
        status: "married-joint",
        age: 63,
        age2: 61,
        ira: 89000,
        roth: 1234,
      }),
      now,
    );
    expect(answers).toMatchObject({
      country: "US",
      currency: "USD",
      you: { birthMonth: "1964-01" },
      partner: { birthMonth: "1966-01" },
      salary: { me: 0, partner: 0 },
    });
    expect(answers.accounts.every((a) => a.balance === 0)).toBe(true);
    expect(skipped).toEqual(expect.arrayContaining(["ira", "roth", "status"]));
    const single = fromCalculator("retirement-tax", { status: "single", age2: 52 });
    expect(single.values.age2).toBeUndefined();
    expect(applyHandoff(single, now).answers.partner).toBeNull();
  });

  it("distinguishes traditional, Roth and taxable balances without inventing a conversion or another salary", () => {
    const { answers, skipped } = applyHandoff(
      fromCalculator("roth-conversion", {
        status: "single",
        spend: 35842,
        rbal: 34300,
        taxable: 92100,
        trad: 370000,
        inc: 8700,
      }),
      now,
    );
    expect(answers.accounts.find((a) => a.type === "traditional-ira")?.balance).toBe(370000);
    expect(answers.accounts.find((a) => a.type === "roth-ira")?.balance).toBe(34300);
    expect(answers.accounts.find((a) => a.type === "taxable")?.balance).toBe(92100);
    expect(answers.spending.essential).toBe(35842);
    expect(answers.salary.me).toBe(0);
    expect(skipped).toEqual(expect.arrayContaining(["inc", "target", "years", "ssAge"]));
  });

  it("keeps monthly Social Security amounts and claiming ages for review, and only includes a selected spouse", () => {
    const { answers, review } = applyHandoff(
      fromCalculator("social-security", {
        born: 1962,
        pia: 1456,
        claim: 64,
        spouse: "yes",
        sborn: 1967,
        spia: 0,
      }),
      now,
    );
    expect(answers).toMatchObject({
      you: { birthMonth: "1962-01" },
      partner: { birthMonth: "1967-01" },
      salary: { me: 0, partner: 0 },
      retirementAge: defaultAnswers("US", now).retirementAge,
    });
    expect(review).toContainEqual(expect.objectContaining({ key: "pia", value: "$1,456" }));
    expect(review).toContainEqual(expect.objectContaining({ key: "spia", value: "$0" }));
    const solo = fromCalculator("social-security", { spouse: "no", sborn: 1960 });
    expect(solo.values.sborn).toBeUndefined();
    expect(applyHandoff(solo, now).answers.partner).toBeNull();
  });

  it("keeps prior-year balances out of current finances and uses the beneficiary’s own birth year", () => {
    const { answers, skipped } = applyHandoff(
      fromCalculator("inherited-rmd", {
        born: 1985,
        ownerBorn: 1947,
        balance: 121212,
      }),
      now,
    );
    expect(answers.you.birthMonth).toBe("1985-01");
    expect(answers.accounts.every((a) => a.balance === 0)).toBe(true);
    expect(skipped).toEqual(expect.arrayContaining(["balance", "ownerBorn", "year"]));
    const rmd = applyHandoff(
      fromCalculator("rmd", { born: 1955, year: 2034, balance: 50000 }),
      now,
    );
    expect(rmd.answers.you.birthMonth).toBe("1955-01");
    expect(rmd.skipped).toContain("balance");
  });

  it.each(["aca-subsidy", "irmaa"] as const)(
    "keeps %s MAGI and household counts for review only",
    (id) => {
      const { answers, skipped } = applyHandoff(fromCalculator(id, { magi: 70400 }), now);
      expect(answers).toEqual(defaultAnswers("US", now));
      expect(skipped).toContain("magi");
    },
  );

  it("preserves supported goal and portfolio inputs without inventing market settings or spending", () => {
    const { answers, review } = applyHandoff(
      fromCalculator("retirement-spending", {
        cur: "CAD",
        age: 62,
        planTo: 98,
        balance: 332211,
        method: "parametric",
        vol: 9.75,
        inc: 5230,
      }),
      now,
    );
    expect(answers).toMatchObject({
      country: "CA",
      currency: "CAD",
      lifeExpectancy: 98,
      you: { birthMonth: "1964-01" },
      salary: { me: 0 },
      spending: { essential: 0 },
    });
    expect(answers.accounts.find((a) => a.type === "ca-non-registered")?.balance).toBe(332211);
    expect(answers.assumptions).toBeUndefined();
    expect(review).toContainEqual(expect.objectContaining({ key: "vol", value: "9.75%" }));
    expect(review.map((row) => row.key)).not.toContain("stocks");
  });
});

describe("damaged or stale hand-offs", () => {
  it("rejects inherited properties, ambiguous origins and invalid display currencies", () => {
    for (const id of ["__proto__", "constructor", "toString", "fire&tool=uk-fire"]) {
      expect(parseHandoff("#from=tool&v=1&tool=" + id)).toBeNull();
    }
    expect(parseHandoff("#from=tool&v=1&tool=fire&cur=XXX&spend=40000")).toBeNull();
    expect(parseHandoff("#from=tool&v=1&tool=fire&cur=USD&cur=GBP")).toBeNull();
  });

  it("rejects wrong-tool keys, invalid numeric inputs, duplicate fields, and out-of-range dates", () => {
    const h = parseHandoff(
      "#from=tool&v=1&tool=uk-drawdown&cur=USD&pot=-100&income=1e8&age=50.5&region=bad&sp=1&sp=2&spend=1234",
    )!;
    expect(h.values).toEqual({});
    expect(applyHandoff(h, now).answers.currency).toBe("GBP");
    const invalid = parseHandoff("#from=tool&v=1&tool=uk-pension-age&by=1985&bm=13")!;
    expect(applyHandoff(invalid, now).answers.you).toEqual(defaultAnswers("GB", now).you);
    const integral = parseHandoff("#from=tool&v=1&tool=uk-pension-age&by=1985.0&bm=1.0")!;
    expect(applyHandoff(integral, now).answers.you.birthMonth).toBe("1985-01");
    const tooOld = applyHandoff(fromCalculator("rmd", { born: 1924 }), now);
    expect(tooOld.skipped).toContain("born");
    expect(tooOld.answers.you).toEqual(defaultAnswers("US", now).you);
  });

  it("revalidates browser data and expires it after a week", () => {
    const key = "glideworth.handoff.v1";
    const saved = {
      tool: "rmd",
      values: { tool: "fire", born: "1968", spend: "123", year: "2028" },
    };
    localStorage.setItem(key, JSON.stringify({ ...saved, at: Date.now() }));
    expect(readHandoff()).toEqual({ tool: "rmd", values: { born: "1968", year: "2028" } });
    localStorage.setItem(key, JSON.stringify({ ...saved, at: Date.now() - 8 * 86400000 }));
    expect(readHandoff()).toBeNull();
    expect(localStorage.getItem(key)).toBeNull();
  });
});
