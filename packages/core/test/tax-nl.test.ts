/**
 * Netherlands 2026 vectors, hand-worked from the Belastingdienst "Fiscale informatie 2026" tables
 * (box 1 rates, heffingskortingen); working inline. Box 3 reproduces the Belastingdienst's own
 * 2026 worked example (fisin2026/belastingberekening: 350,000 savings, 250,000 second home,
 * 90,000 debt -> voordeel 15,171).
 */
import { describe, expect, it } from "vitest";
import { NL_YEARS, nlAowAge } from "../src/tax/data/nl.js";
import {
  nlAhk,
  nlArbeidskorting,
  nlBox3,
  nlJurisdiction,
  nlOuderenkorting,
} from "../src/tax/jurisdictions/nl.js";
import { sumKind, sumLabel, taxInput, total } from "./tax-helpers.js";

const d = NL_YEARS[0]!;
const nl = (o: Parameters<typeof taxInput>[0]) =>
  nlJurisdiction.computeYear(taxInput({ country: "NL", year: 2026, ...o }), []);
const wage = (amount: number) => ({ income: [{ character: "wage" as const, amount }] });

describe("Netherlands 2026: box 1 employees (under AOW age)", () => {
  it("low, 20,000: 35.75% = 7,150 less AHK 3,115 and arbeidskorting 3,487.57 -> 547.43", () => {
    // arbeidskorting: 996 + 31.009% x (20,000 - 11,965) = 3,487.57
    const o = nl(wage(20_000));
    expect(sumLabel(o, /^Box 1/)).toBeCloseTo(7_150, 6);
    expect(-sumKind(o, "credit")).toBeCloseTo(3_115 + 3_487.57315, 4);
    expect(total(o)).toBeCloseTo(547.42685, 4);
  });

  it("median, 50,000: 13,900.67 + 37.56% x 11,117 = 18,076.22; AHK 1,818.51; AK 5,398.04", () => {
    // AHK 3,115 - 6.398% x (50,000 - 29,736); AK 5,685 - 6.51% x (50,000 - 45,592)
    const o = nl(wage(50_000));
    expect(sumLabel(o, /^Box 1/)).toBeCloseTo(18_076.2177, 4);
    expect(total(o)).toBeCloseTo(10_859.66922, 4);
    expect(o.facts["tax.ordinaryBracketRate"]).toBe(0.3756);
  });

  it("high, 100,000: 49.5% band; AHK fully phased out; AK 2,143.04", () => {
    const o = nl(wage(100_000));
    expect(sumLabel(o, /^Box 1/)).toBeCloseTo(39_432.1533, 4);
    expect(total(o)).toBeCloseTo(37_289.1141, 4);
    expect(o.facts["tax.ordinaryBracketRate"]).toBe(0.495);
  });

  it("very high, 250,000: no credits (arbeidskorting is zero from 132,920)", () => {
    const o = nl(wage(250_000));
    expect(sumKind(o, "credit")).toBe(0);
    expect(total(o)).toBeCloseTo(113_682.1533, 4);
  });

  it("pension contributions are deducted: 50,000 with 5,000 to a pension -> box 1 on 45,000", () => {
    const o = nl({ ...wage(50_000), deductions: [{ amount: 5_000, accountType: "nl-pension" }] });
    expect(o.facts["nl.box1.p1"]).toBe(45_000);
    expect(sumLabel(o, /^Box 1/)).toBeCloseTo(16_198.2177, 4);
    expect(-sumKind(o, "credit")).toBeCloseTo(2_138.40928 + 5_673.5225, 4);
  });

  it("arbeidskorting at its peak is 5,685 at 45,592", () => {
    expect(nlArbeidskorting(d, 45_592, false)).toBeCloseTo(5_685, 6);
    expect(nlArbeidskorting(d, 45_592, true)).toBeCloseTo(2_840, 6);
  });
});

describe("Netherlands 2026: retirees, box 2 and box 3", () => {
  it("retiree at AOW age (70), AOW 18,000 + pension 20,000: 17.85% = 6,783; AOW-age AHK 1,291.97, ouderenkorting 2,067, alleenstaande-ouderenkorting 540; bijdrage Zvw 4.85% x 38,000 = 1,843", () => {
    const o = nl({
      people: [{ age: 70 }],
      income: [
        { character: "pension", incomeType: "state-pension", amount: 18_000 },
        { character: "pension", amount: 20_000 },
      ],
    });
    expect(sumLabel(o, /^Box 1/)).toBeCloseTo(6_783, 6);
    // Bijdrage Zvw (fisin2026 ch. 28): 4.85% on pension and AOW, below the 79,409 maximum.
    expect(sumLabel(o, /^Bijdrage Zvw/)).toBeCloseTo(1_843, 6);
    expect(total(o)).toBeCloseTo(2_884.0348 + 1_843, 4);
  });

  it("AOW age: 67 for those born before 1961, 67 years 3 months for 1961-1965", () => {
    expect(nlAowAge(1959)).toBe(67);
    expect(nlAowAge(1962)).toBe(67.25);
  });

  it("box 3: the Belastingdienst 2026 example gives a voordeel of 15,171 and 36% tax = 5,461.57", () => {
    const r = nlBox3(
      d,
      {
        netWorth: 0,
        liquidNetWorth: 0,
        portfolio: 0,
        cash: 350_000,
        taxableInvestments: 250_000,
        debts: 90_000,
      },
      1,
    );
    expect(r.grondslag).toBeCloseTo(454_443, 6);
    expect(r.voordeel).toBeCloseTo(15_171, 0);
    expect(r.tax).toBeCloseTo(5_461.5735, 3);
    // the same through the plug-in (investment case), with no other income: credits offset box 3
    const o = nl({
      wealth: {
        netWorth: 0,
        liquidNetWorth: 0,
        portfolio: 0,
        cash: 350_000,
        taxableInvestments: 250_000,
        debts: 90_000,
      },
    });
    expect(sumKind(o, "wealth")).toBeCloseTo(5_461.5735, 3);
    // AHK on verzamelinkomen 15,171 = 3,115 (no arbeidskorting)
    expect(total(o)).toBeCloseTo(5_461.5735 - 3_115, 2);
  });

  it("box 3 with a partner doubles the allowance; actual interest and dividends are not taxed again", () => {
    const w = { netWorth: 0, liquidNetWorth: 0, portfolio: 200_000 };
    const single = nl({ wealth: w, income: [{ character: "qualified-dividend", amount: 5_000 }] });
    // (200,000 - 59,357) x 6% x 36% = 3,037.89; box 1 empty
    expect(sumKind(single, "wealth")).toBeCloseTo((200_000 - 59_357) * 0.06 * 0.36, 6);
    expect(sumLabel(single, /^Box 1/)).toBe(0);
    const couple = nl({ wealth: w, people: [{}, {}], config: { filingStatus: "married-joint" } });
    expect(sumKind(couple, "wealth")).toBeCloseTo((200_000 - 118_714) * 0.06 * 0.36, 6);
  });

  it("box 2: 100,000 of substantial-interest dividends -> 24.5% x 68,843 + 31% x 31,157", () => {
    const o = nl({
      income: [{ character: "qualified-dividend", incomeType: "nl-box2", amount: 100_000 }],
    });
    expect(sumLabel(o, /^Box 2/)).toBeCloseTo(0.245 * 68_843 + 0.31 * 31_157, 6);
  });
});

describe("Netherlands 2026: official edges, born before 1946, bijdrage Zvw", () => {
  it("credit edges from the Belastingdienst tables: ouderenkorting 2,067 to 46,002, nil from 59,782; AHK nil from 78,426", () => {
    expect(nlOuderenkorting(d, 46_002)).toBeCloseTo(2_067, 6);
    expect(nlOuderenkorting(d, 59_782)).toBeCloseTo(0, 6);
    expect(nlAhk(d, 29_736, false)).toBeCloseTo(3_115, 6);
    // the published phase-out rates leave under 1 EUR at 78,426 (the tables round to nil)
    expect(nlAhk(d, 78_426, false)).toBeLessThan(1);
    expect(nlAhk(d, 78_426, true)).toBeLessThan(1);
  });

  it("born before 1946 at AOW age: 17.85% runs to 41,123 (not 38,883)", () => {
    const pension = { income: [{ character: "pension" as const, amount: 40_000 }] };
    const pre = nl({ people: [{ age: 81, birthYear: 1945 }], ...pension });
    expect(sumLabel(pre, /^Box 1/)).toBeCloseTo(0.1785 * 40_000, 6);
    const post = nl({ people: [{ age: 80, birthYear: 1946 }], ...pension });
    expect(sumLabel(post, /^Box 1/)).toBeCloseTo(0.1785 * 38_883 + 0.3756 * 1_117, 6);
  });

  it("bijdrage Zvw: the SVB July 2026 example (single, AOW 1,662.16 gross a month) gives 80.61", () => {
    // https://www.svb.nl/nl/aow/bedragen-aow/aow-bedragen: 4.85% x 1,662.16 = 80.61
    const o = nl({
      months: 1,
      people: [{ age: 70 }],
      income: [{ character: "pension", incomeType: "state-pension", amount: 1_662.16 }],
    });
    expect(sumLabel(o, /^Bijdrage Zvw/)).toBeCloseTo(80.61, 2);
  });

  it("bijdrage Zvw: capped at 79,409 of income; wages (employer-paid) use up the cap first; none on wages alone", () => {
    const pension = (amount: number) => ({ character: "pension" as const, amount });
    expect(
      sumLabel(nl({ people: [{ age: 70 }], income: [pension(100_000)] }), /^Bijdrage Zvw/),
    ).toBeCloseTo(0.0485 * 79_409, 6);
    const mixed = nl({ income: [{ character: "wage", amount: 60_000 }, pension(40_000)] });
    expect(sumLabel(mixed, /^Bijdrage Zvw/)).toBeCloseTo(0.0485 * 19_409, 6);
    expect(sumLabel(nl(wage(60_000)), /^Bijdrage Zvw/)).toBe(0);
  });
});

/**
 * Netherlands 2027: the Belastingdienst's figures for the voorlopige aanslag 2027, read 2026-12-21.
 * Tables: https://www.belastingdienst.nl/wps/wcm/connect/nl/voorlopige-aanslag/content/voorlopige-aanslag-tarieven-en-heffingskortingen
 * and the Tabel algemene heffingskorting 2027 / Tabel arbeidskorting 2027 pages (AOW-age rows).
 * Worked examples: box 2 (.../boxen_en_tarieven/box_2/box_2), box 3 and the bijdrage Zvw
 * (https://www.belastingdienst.nl/wps/wcm/connect/fisin/fisin2027/belastingberekening and
 * .../fisin2027/inkomensafhankelijke_bijdrage_zorgverzekeringswet).
 */
describe("Netherlands 2027 (Belastingdienst, voorlopige aanslag 2027)", () => {
  const d27 = NL_YEARS.find((y) => y.startYear === 2027)!;
  const nl27 = (o: Parameters<typeof taxInput>[0]) =>
    nlJurisdiction.computeYear(taxInput({ country: "NL", year: 2027, ...o }), []);
  const box1 = (amount: number, people = [{}] as { age?: number; birthYear?: number }[]) =>
    sumLabel(nl27({ people, income: [{ character: "pension", amount }] }), /^Box 1/);

  it("box 1 below AOW age: 35.84% to 39,337, 38.02% to 80,819, 49.50% above (just below, at, just above)", () => {
    expect(box1(39_336)).toBeCloseTo(0.3584 * 39_336, 6);
    expect(box1(39_337)).toBeCloseTo(0.3584 * 39_337, 6);
    expect(box1(39_338)).toBeCloseTo(0.3584 * 39_337 + 0.3802, 6);
    const second = 0.3584 * 39_337 + 0.3802 * (80_819 - 39_337);
    expect(box1(80_818)).toBeCloseTo(second - 0.3802, 6);
    expect(box1(80_819)).toBeCloseTo(second, 6);
    expect(box1(80_820)).toBeCloseTo(second + 0.495, 6);
  });

  it("box 1 at AOW age: 17.94% to 39,337, or to 41,763 when born before 1946", () => {
    const post = [{ age: 80, birthYear: 1947 }];
    expect(box1(39_337, post)).toBeCloseTo(0.1794 * 39_337, 6);
    expect(box1(39_338, post)).toBeCloseTo(0.1794 * 39_337 + 0.3802, 6);
    const pre = [{ age: 82, birthYear: 1945 }];
    expect(box1(41_763, pre)).toBeCloseTo(0.1794 * 41_763, 6);
    expect(box1(41_764, pre)).toBeCloseTo(0.1794 * 41_763 + 0.3802, 6);
  });

  it("algemene heffingskorting: 3,164 to 30,910, less 6.340% above, nil from 80,820; AOW age 1,585 less 3.174%", () => {
    expect(nlAhk(d27, 30_909, false)).toBeCloseTo(3_164, 6);
    expect(nlAhk(d27, 30_910, false)).toBeCloseTo(3_164, 6);
    expect(nlAhk(d27, 30_911, false)).toBeCloseTo(3_164 - 0.0634, 6);
    expect(nlAhk(d27, 80_819, false)).toBe(0);
    expect(nlAhk(d27, 30_910, true)).toBeCloseTo(1_585, 6);
    expect(nlAhk(d27, 30_911, true)).toBeCloseTo(1_585 - 0.03174, 6);
    // the published rate leaves under 1 EUR at 80,819 (the table rounds to nil from 80,820)
    expect(nlAhk(d27, 80_819, true)).toBeLessThan(1);
  });

  it("arbeidskorting: the table's base amounts at each row start (1,029, 5,400, 5,791), nil from 136,740", () => {
    // each row's base is the previous row at its upper limit, to the euro (the table rounds)
    expect(nlArbeidskorting(d27, 12_437, false)).toBeCloseTo(0.08273 * 12_437, 6);
    expect(nlArbeidskorting(d27, 12_438, false)).toBe(1_029);
    expect(nlArbeidskorting(d27, 12_439, false)).toBeCloseTo(1_029 + 0.30297, 6);
    expect(Math.round(0.08273 * 12_438)).toBe(1_029);
    expect(nlArbeidskorting(d27, 26_865, false)).toBe(5_400);
    expect(Math.round(1_029 + 0.30297 * (26_865 - 12_438))).toBe(5_400);
    expect(nlArbeidskorting(d27, 47_784, false)).toBe(5_791);
    expect(Math.round(5_400 + 0.01869 * (47_784 - 26_865))).toBe(5_791);
    expect(nlArbeidskorting(d27, 47_785, false)).toBeCloseTo(5_791 - 0.0651, 6);
    expect(nlArbeidskorting(d27, 136_739, false)).toBeLessThan(1);
    expect(nlArbeidskorting(d27, 136_740, false)).toBe(0);
    // the whole year at AOW age: 516, 2,705 and 2,900
    expect(nlArbeidskorting(d27, 12_438, true)).toBe(516);
    expect(nlArbeidskorting(d27, 26_865, true)).toBe(2_705);
    expect(nlArbeidskorting(d27, 47_784, true)).toBe(2_900);
    expect(nlArbeidskorting(d27, 47_785, true)).toBeCloseTo(2_900 - 0.03259, 6);
  });

  it("ouderenkorting: 2,100 to 46,718, less 15% above, nil from 60,718; alleenstaande-ouderenkorting 549", () => {
    expect(nlOuderenkorting(d27, 46_717)).toBeCloseTo(2_100, 6);
    expect(nlOuderenkorting(d27, 46_718)).toBeCloseTo(2_100, 6);
    expect(nlOuderenkorting(d27, 46_719)).toBeCloseTo(2_100 - 0.15, 6);
    expect(nlOuderenkorting(d27, 60_718)).toBeCloseTo(0, 6);
    expect(d27.alleenstaandeOuderenkorting).toBe(549);
  });

  it("box 2: the Belastingdienst's 2027 example, 70,000 of dividend -> 16,178 + 336 = 16,514", () => {
    const b2 = (amount: number) =>
      sumLabel(
        nl27({ income: [{ character: "qualified-dividend", incomeType: "nl-box2", amount }] }),
        /^Box 2/,
      );
    expect(Math.round(0.235 * 68_843)).toBe(16_178);
    expect(Math.round(0.29 * 1_157)).toBe(336);
    expect(b2(70_000)).toBeCloseTo(0.235 * 68_843 + 0.29 * 1_157, 6);
    expect(Math.abs(b2(70_000) - 16_514)).toBeLessThan(1);
    expect(b2(68_843)).toBeCloseTo(0.235 * 68_843, 6);
    expect(b2(68_844)).toBeCloseTo(0.235 * 68_843 + 0.29, 6);
  });

  it("box 3: the Belastingdienst's Rekenvoorbeeld 2027 gives a rendement of 17,941 and a voordeel of 15,836", () => {
    // 350,000 x 1.27% + 250,000 x 6.38% - (90,000 - 3,900) x 2.85% = 17,941; vermogen 513,900;
    // grondslag 513,900 - 60,280 = 453,620 (the page prints the 2026 figure 454,443 in step 3, but
    // its 88.27% and 15,836 are 453,620 / 513,900 and 88.27% x 17,941).
    const r = nlBox3(
      d27,
      {
        netWorth: 0,
        liquidNetWorth: 0,
        portfolio: 0,
        cash: 350_000,
        taxableInvestments: 250_000,
        debts: 90_000,
      },
      1,
    );
    expect(r.grondslag).toBeCloseTo(453_620, 6);
    expect((453_620 / 513_900) * 100).toBeCloseTo(88.27, 2);
    expect(Math.abs(r.voordeel - 15_836)).toBeLessThan(1);
    expect(r.tax).toBeCloseTo(0.36 * r.voordeel, 6);
    // heffingsvrij vermogen 60,280 a person: nothing at the allowance, 6.38% x 36% on the next euro
    const other = (portfolio: number) =>
      nlBox3(d27, { netWorth: 0, liquidNetWorth: 0, portfolio }, 1).tax;
    expect(other(60_280)).toBe(0);
    expect(other(60_281)).toBeCloseTo(0.0638 * 0.36, 6);
    expect(nlBox3(d27, { netWorth: 0, liquidNetWorth: 0, portfolio: 120_560 }, 2).tax).toBe(0);
  });

  it("bijdrage Zvw: 5.02% up to 82,543; the Belastingdienst's example (wage 40,000, freelance 50,000) charges 42,543", () => {
    const pension = (amount: number) => ({ character: "pension" as const, amount });
    const zvw = (o: Parameters<typeof taxInput>[0]) => sumLabel(nl27(o), /^Bijdrage Zvw/);
    expect(zvw({ people: [{ age: 70 }], income: [pension(82_542)] })).toBeCloseTo(
      0.0502 * 82_542,
      6,
    );
    expect(zvw({ people: [{ age: 70 }], income: [pension(82_543)] })).toBeCloseTo(
      0.0502 * 82_543,
      6,
    );
    expect(zvw({ people: [{ age: 70 }], income: [pension(82_544)] })).toBeCloseTo(
      0.0502 * 82_543,
      6,
    );
    const example = zvw({
      income: [
        { character: "wage", amount: 40_000 },
        { character: "self-employment", amount: 50_000 },
      ],
    });
    expect(example).toBeCloseTo(0.0502 * 42_543, 6);
  });

  it("published years are not indexed again; later years index the 2027 table from 2027", () => {
    // a plan that started in 2026 with 3% inflation: 2026 and 2027 use their own tables as published
    const at = (year: number, priceIndex: number, history: Record<string, number>[] = []) =>
      nlJurisdiction.computeYear(
        taxInput({
          country: "NL",
          year,
          priceIndex,
          history,
          income: [{ character: "pension", amount: 100_000 }],
        }),
        [],
      );
    expect(sumLabel(at(2026, 1), /^Box 1/)).toBeCloseTo(
      0.3575 * 38_883 + 0.3756 * (78_426 - 38_883) + 0.495 * (100_000 - 78_426),
      6,
    );
    const y27 = at(2027, 1.03);
    const tax27 = 0.3584 * 39_337 + 0.3802 * (80_819 - 39_337) + 0.495 * (100_000 - 80_819);
    expect(sumLabel(y27, /^Box 1/)).toBeCloseTo(tax27, 6);
    // 2028: thresholds are the 2027 ones x 1.0609 / 1.03
    const f = 1.0609 / 1.03;
    const y28 = at(2028, 1.0609, [y27.facts]);
    expect(sumLabel(y28, /^Box 1/)).toBeCloseTo(
      0.3584 * 39_337 * f + 0.3802 * (80_819 - 39_337) * f + 0.495 * (100_000 - 80_819 * f),
      6,
    );
  });
});
