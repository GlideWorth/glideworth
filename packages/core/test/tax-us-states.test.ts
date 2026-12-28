/**
 * US state and city vectors for the figures corrected when the state table was re-sourced from
 * official publications (2026-11-16). Each vector is worked by hand from the source cited in
 * data/us-states.ts for that state; working inline. Wages only, age 40, no pre-tax deductions, so
 * federal AGI equals wages.
 */
import { describe, expect, it } from "vitest";
import { TAX_SIMPLIFICATIONS } from "../src/tax/data/simplifications.js";
import { US_LOCALS_2026, US_STATES_2026 } from "../src/tax/data/us-states.js";
import { createDefaultTaxRegistry } from "../src/tax/registry.js";
import { runStack, sumKind, taxInput, total } from "./tax-helpers.js";

const reg = createDefaultTaxRegistry();
const stack = (region: string, locality?: string) =>
  reg.resolveStack(
    { ...taxInput({}).config, mode: "estimate" },
    { country: "US", region, ...(locality ? { locality } : {}) },
  );
const state = (region: string, o: Parameters<typeof taxInput>[0] = {}) =>
  runStack(stack(region), taxInput({ country: "US", region, ...o }))[2]!;
const wages = (amount: number) => [{ character: "wage" as const, amount }];
const joint = { people: [{}, {}], config: { filingStatus: "married-joint" as const } };

describe("US states 2026: corrected figures", () => {
  it("Georgia 4.99% flat, standard deduction 15,000 (HB 463): single 75,000", () => {
    // (75,000 - 15,000) x 4.99% = 2,994
    expect(total(state("GA", { income: wages(75_000) }))).toBeCloseTo(2_994, 6);
  });

  it("Georgia dependent deduction 5,000: single 75,000 with one child", () => {
    // (75,000 - 15,000 - 5,000) x 4.99% = 2,744.50
    expect(total(state("GA", { income: wages(75_000), dependents: [6] }))).toBeCloseTo(2_744.5, 6);
  });

  it("California 2026 joint schedule and dependent credit 491: MFJ 150,000 with one child", () => {
    // FTB 2026 Schedule Y: taxable 150,000 - 11,800 = 138,200.
    // 4,109.92 + 8% x (138,200 - 118,996 = 19,204) = 1,536.32 -> 5,646.24
    // credits 316 + 491 = 807
    const ca = state("CA", { ...joint, income: wages(150_000), dependents: [6] });
    expect(sumKind(ca, "income")).toBeCloseTo(4_109.92 + 1_536.32, 2);
    expect(sumKind(ca, "credit")).toBeCloseTo(-807, 6);
  });

  it("California Behavioral Health Services Tax: 1% more above 1,000,000 of taxable income", () => {
    // single 2,005,900: taxable 2,000,000. Schedule X: 74,675.27 + 12.3% x (2,000,000 - 768,213)
    // = 74,675.27 + 151,509.80 = 226,185.07; BHST 1% x 1,000,000 = 10,000 -> 236,185.07
    const ca = state("CA", { income: wages(2_005_900) });
    expect(sumKind(ca, "income")).toBeCloseTo(236_185.07, 1);
  });

  it("Washington 2026: 7% on gains over 290,000 and 2.9% more above 1,000,000 of WA gains", () => {
    // 1,390,000 - 290,000 = 1,100,000: 7% x 1,100,000 + 2.9% x 100,000 = 77,000 + 2,900 = 79,900
    const wa = state("WA", { income: [{ character: "capital-gains-long", amount: 1_390_000 }] });
    expect(sumKind(wa, "capital-gains")).toBeCloseTo(79_900, 6);
  });

  it("New Jersey 5.525% band (Table A): single 60,000", () => {
    // taxable 60,000 - 1,000 = 59,000; Table A: 59,000 x 0.05525 - 1,492.50 = 1,767.25
    // = 1.4% x 20,000 + 1.75% x 15,000 + 3.5% x 5,000 + 5.525% x 19,000 = 280 + 262.5 + 175 + 1,049.75
    expect(total(state("NJ", { income: wages(60_000) }))).toBeCloseTo(1_767.25, 6);
  });

  it("Arizona: standard deduction 16,100 (2025 statute indexed) and dependent credit 125", () => {
    // (75,000 - 16,100) x 2.5% = 1,472.50, less 125 = 1,347.50
    expect(total(state("AZ", { income: wages(75_000), dependents: [10] }))).toBeCloseTo(1_347.5, 6);
  });

  it("Massachusetts 4% surtax above 1,107,750 (tax year 2026)", () => {
    // taxable 2,000,000 - 4,400 = 1,995,600: 5% x 1,995,600 = 99,780
    // + 4% x (1,995,600 - 1,107,750 = 887,850) = 35,514 -> 135,294
    expect(total(state("MA", { income: wages(2_000_000) }))).toBeCloseTo(135_294, 6);
  });

  it("Indiana: 1,000 exemption plus 2,500 per dependent child (IC 6-3-1-3.5)", () => {
    // 60,000 - 1,000 - 2 x 2,500 = 54,000 x 2.95% = 1,593
    expect(total(state("IN", { income: wages(60_000), dependents: [5, 8] }))).toBeCloseTo(1_593, 6);
  });

  it("South Carolina 2026 (Act 110): 1.99% below 30,000, 5.21% above; SCIAD 15,000", () => {
    // taxable 75,000 - 15,000 = 60,000: 5.21% x 60,000 - 966 = 2,160
    // = 1.99% x 30,000 + 5.21% x 30,000 = 597 + 1,563
    expect(total(state("SC", { income: wages(75_000) }))).toBeCloseTo(2_160, 6);
  });

  it("South Carolina 2026 dependent exemption 5,040 (dor.sc.gov/iit, read 2026-12-08)", () => {
    // One dependent: taxable = wages - 15,000 - 5,040, so 50,040 of wages is taxable 30,000.
    const sc = (amount: number) => total(state("SC", { income: wages(amount), dependents: [6] }));
    // 75,000: taxable 54,960 -> 5.21% x 54,960 - 966 = 1,897.416 (was 1,903.147 with 4,930)
    expect(sc(75_000)).toBeCloseTo(1_897.416, 6);
    // just below, at and just above the 30,000 bracket: 1.99% x 29,999; 5.21% x 30,000 - 966 = 597
    expect(sc(50_039)).toBeCloseTo(0.0199 * 29_999, 6);
    expect(sc(50_040)).toBeCloseTo(597, 6);
    expect(sc(50_041)).toBeCloseTo(0.0521 * 30_001 - 966, 6);
  });

  it("Oregon 2026: standard deduction 2,910 and exemption credit 263 (2026 withholding formulas)", () => {
    // Changed deliberately: the Department's estimates (2,900 / 260) were replaced by the indexed
    // 2026 amounts. taxable 72,090: 4.75% x 4,550 = 216.125; 6.75% x 6,850 = 462.375;
    // 8.75% x (72,090 - 11,400 = 60,690) = 5,310.375 -> 5,988.875, less 263 = 5,725.875
    expect(total(state("OR", { income: wages(75_000) }))).toBeCloseTo(5_725.875, 6);
  });

  it("Oregon: no exemption credit above federal AGI 100,000 single", () => {
    // taxable 102,090: 216.125 + 462.375 + 8.75% x 90,690 = 7,935.375 -> 8,613.875, no credit
    expect(total(state("OR", { income: wages(105_000) }))).toBeCloseTo(8_613.875, 6);
  });

  it("Utah 4.45% from 2026 (Utah Code 59-10-104)", () => {
    // 75,000 x 4.45% = 3,337.50
    expect(total(state("UT", { income: wages(75_000) }))).toBeCloseTo(3_337.5, 6);
  });

  it("Arkansas 2026 schedule above 94,700: 2% to 4,700 and 3.7% above; credit 29", () => {
    // taxable 150,000 - 2,470 = 147,530: 2% x 4,700 = 94 + 3.7% x 142,830 = 5,284.71 -> 5,378.71
    // less personal credit 29 = 5,349.71
    expect(total(state("AR", { income: wages(150_000) }))).toBeCloseTo(5_349.71, 6);
  });

  it("Nebraska joint brackets 8,250 / 49,530 (not double the single ones)", () => {
    // MFJ taxable 100,000 - 17,700 = 82,300: 2.46% x 8,250 = 202.95;
    // 3.51% x 41,280 = 1,448.928; 4.55% x 32,770 = 1,491.035 -> 3,142.913, less 2 x 176 = 2,790.913
    expect(total(state("NE", { ...joint, income: wages(100_000) }))).toBeCloseTo(2_790.913, 6);
  });

  it("Maine 2026: standard deduction 15,700 and brackets at 27,400 / 64,850", () => {
    // taxable 75,000 - 15,700 - 5,300 = 54,000: 5.8% x 27,400 = 1,589.20; 6.75% x 26,600 = 1,795.50
    expect(total(state("ME", { income: wages(75_000) }))).toBeCloseTo(3_384.7, 6);
  });

  it("Maine 2% surcharge above 1,000,000 single", () => {
    // taxable 2,000,000 - 21,000 = 1,979,000: 1,589.20 + 6.75% x 37,450 = 2,527.875
    // + 7.15% x (1,979,000 - 64,850) = 136,861.725 + 2% x 979,000 = 19,580 -> 160,558.80
    expect(total(state("ME", { income: wages(2_000_000) }))).toBeCloseTo(160_558.8, 6);
  });

  it("West Virginia 2026 rates (SB 392): single 75,000", () => {
    // taxable 75,000 - 2,000 = 73,000: 1,950.50 + 4.58% x 13,000 = 595.40 -> 2,545.90
    expect(total(state("WV", { income: wages(75_000) }))).toBeCloseTo(2_545.9, 6);
  });

  it("Hawaii 2026 standard deduction 8,000: single 75,000", () => {
    // taxable 75,000 - 8,000 - 1,144 = 65,856: 2,539.20 to 48,000 + 7.6% x 17,856 = 1,357.056
    expect(total(state("HI", { income: wages(75_000) }))).toBeCloseTo(3_896.256, 6);
  });

  it("North Dakota 2026 brackets: single 75,000 and MFJ 150,000", () => {
    // single: (75,000 - 16,100 - 49,575 = 9,325) x 1.95% = 181.8375
    expect(total(state("ND", { income: wages(75_000) }))).toBeCloseTo(181.8375, 6);
    // MFJ: (150,000 - 32,200 - 82,800 = 35,000) x 1.95% = 682.50
    expect(total(state("ND", { ...joint, income: wages(150_000) }))).toBeCloseTo(682.5, 6);
  });

  it("Philadelphia 2026: average of 3.74% and 3.735% on resident wages", () => {
    // 80,000 x (3.74% + 3.735%) / 2 = 80,000 x 3.7375% = 2,990
    const outs = runStack(
      stack("PA", "philadelphia"),
      taxInput({ country: "US", region: "PA", locality: "philadelphia", income: wages(80_000) }),
    );
    expect(total(outs[3]!)).toBeCloseTo(2_990, 6);
  });
});

describe("US states 2026: retirement income and Social Security (checked 2026-11-19)", () => {
  const retiree = (age: number, income: Parameters<typeof taxInput>[0]["income"]) => ({
    people: [{ age }],
    income,
  });
  const pension = (amount: number) => ({ character: "pension" as const, amount });
  const ss = (amount: number) => ({ character: "social-security" as const, amount });
  const facts = (region: string, o: Parameters<typeof taxInput>[0]) => state(region, o).facts;

  it("New Mexico: Social Security exempt up to federal AGI 100,000 single (PIT-ADJ line 25)", () => {
    // pension 40,000 + SS 30,000: taxable SS 22,350 (Pub. 915), AGI 62,350 <= 100,000 -> exempt.
    // NM taxable = 40,000 - federal deduction (16,100 + 2,050) = 21,850:
    // 1.5% x 5,500 + 3.2% x 11,000 + 4.3% x 5,350 = 82.50 + 352 + 230.05 = 664.55
    const nm = state("NM", retiree(70, [pension(40_000), ss(30_000)]));
    expect(nm.facts["us.stateSocialSecurityExempt"]).toBeCloseTo(22_350, 6);
    expect(total(nm)).toBeCloseTo(664.55, 6);
    // A cliff: above 100,000 of AGI nothing is exempt.
    expect(
      facts("NM", retiree(70, [pension(90_000), ss(30_000)]))["us.stateSocialSecurityExempt"],
    ).toBe(0);
  });

  it("Vermont: Social Security exemption phases out over 10,000 above 55,000 (32 V.S.A. 5830e)", () => {
    // pension 38,000 + SS 30,000: taxable SS 0.85 x 19,000 + 4,500 = 20,650; AGI 58,650;
    // 3,650 over -> 63.5% kept = 13,112.75
    expect(
      facts("VT", retiree(70, [pension(38_000), ss(30_000)]))["us.stateSocialSecurityExempt"],
    ).toBeCloseTo(13_112.75, 6);
  });

  it("Vermont 2026: standard deduction 7,850, 1,300 at 65, exemption 5,400 (IN-111)", () => {
    // 60,000 - 7,850 - 1,300 - 5,400 = 45,450 x 3.35% = 1,522.575
    expect(total(state("VT", { people: [{ age: 70 }], income: wages(60_000) }))).toBeCloseTo(
      1_522.575,
      6,
    );
  });

  it("Minnesota: Social Security subtraction loses 10% per 4,000 over 86,410 (290.0132 subd. 26)", () => {
    // pension 80,000 + SS 30,000: taxable SS 25,500; AGI 105,500; 19,090 over -> 5 steps -> 50%
    expect(
      facts("MN", retiree(70, [pension(80_000), ss(30_000)]))["us.stateSocialSecurityExempt"],
    ).toBeCloseTo(12_750, 6);
  });

  it("Utah: Social Security credit 4.45% less 2.5 cents per dollar over 54,000 (59-10-1042)", () => {
    // pension 50,000 + SS 30,000: taxable SS 25,500, AGI 75,500.
    // 4.45% x 75,500 = 3,359.75; credit 4.45% x 25,500 - 2.5% x 21,500 = 1,134.75 - 537.50 = 597.25
    expect(total(state("UT", retiree(70, [pension(50_000), ss(30_000)])))).toBeCloseTo(2_762.5, 6);
  });

  it("Michigan 2026: retirement deduction capped at 135,220 per joint return (Form 446)", () => {
    // pension 150,000 - 135,220 - exemptions 11,800 = 2,980 x 4.25% = 126.65
    const mi = state("MI", {
      ...joint,
      people: [{ age: 70 }, { age: 68 }],
      income: [pension(150_000)],
    });
    expect(total(mi)).toBeCloseTo(126.65, 6);
  });

  it("Maryland: pension exclusion 40,600 at 65, workplace plans only, less Social Security", () => {
    // 401(k) 30,000 qualifies, IRA 20,000 does not; cap 40,600 - SS 10,000 = 30,600 -> 30,000
    const o = facts("MD", {
      people: [{ age: 70 }],
      income: [ss(10_000)],
      withdrawals: [
        { accountType: "401k", treatment: "tax-deferred", amount: 30_000 },
        { accountType: "traditional-ira", treatment: "tax-deferred", amount: 20_000 },
      ],
    });
    expect(o["us.stateRetirementExclusion"]).toBeCloseTo(30_000, 6);
  });

  it("Maine 2026: pension deduction 49,824 less Social Security (1040ES-ME)", () => {
    expect(
      facts("ME", retiree(70, [pension(60_000), ss(20_000)]))["us.stateRetirementExclusion"],
    ).toBeCloseTo(29_824, 6);
  });

  it("New Jersey: pension exclusion 100,000 joint, halved between 100,000 and 125,000 of income", () => {
    const j = facts("NJ", {
      ...joint,
      people: [{ age: 65 }, { age: 65 }],
      income: [pension(110_000)],
    });
    expect(j["us.stateRetirementExclusion"]).toBeCloseTo(50_000, 6);
    expect(facts("NJ", retiree(63, [pension(60_000)]))["us.stateRetirementExclusion"]).toBeCloseTo(
      60_000,
      6,
    );
    expect(facts("NJ", retiree(61, [pension(60_000)]))["us.stateRetirementExclusion"]).toBe(0);
  });

  it("Rhode Island: at full retirement age, SS and 50,000 of pension exempt below the AGI limit", () => {
    // pension 60,000 + SS 20,000: taxable SS 17,000; AGI 77,000 < 110,500
    const o = facts("RI", retiree(68, [pension(60_000), ss(20_000)]));
    expect(o["us.stateSocialSecurityExempt"]).toBeCloseTo(17_000, 6);
    expect(o["us.stateRetirementExclusion"]).toBeCloseTo(50_000, 6);
    expect(
      facts("RI", retiree(65, [pension(60_000), ss(20_000)]))["us.stateRetirementExclusion"],
    ).toBe(0);
  });

  it("West Virginia: 8,000 senior deduction from 65, less the Social Security modification", () => {
    // pension 40,000 + SS 5,000: taxable SS 4,250 (all exempt) -> 8,000 - 4,250 = 3,750
    expect(
      facts("WV", retiree(70, [pension(40_000), ss(5_000)]))["us.stateAgeDeduction"],
    ).toBeCloseTo(3_750, 6);
    expect(facts("WV", retiree(60, [pension(40_000)]))["us.stateAgeDeduction"]).toBe(0);
  });

  it("South Carolina: 10,000 retirement deduction at 65 plus the age deduction to 15,000", () => {
    const o = facts("SC", retiree(70, [pension(40_000)]));
    expect(o["us.stateRetirementExclusion"]).toBe(10_000);
    expect(o["us.stateAgeDeduction"]).toBe(5_000);
  });

  it("Virginia: 12,000 age deduction less income over 50,000 single", () => {
    expect(facts("VA", retiree(70, [pension(60_000)]))["us.stateAgeDeduction"]).toBeCloseTo(
      2_000,
      6,
    );
  });

  it("Wisconsin: 24,000 retirement income subtraction from 67 (Schedule SB)", () => {
    expect(facts("WI", retiree(68, [pension(30_000)]))["us.stateRetirementExclusion"]).toBe(24_000);
    expect(facts("WI", retiree(66, [pension(30_000)]))["us.stateRetirementExclusion"]).toBe(0);
  });

  it("Wisconsin joint brackets 20,150 / 69,260 / 443,630 (2026 Form 1-ES Schedule B)", () => {
    // 100,000 - 25,840 - 1,400 = 72,760: 3.5% x 20,150 + 4.4% x 49,110 + 5.3% x 3,500
    // = 705.25 + 2,160.84 + 185.50 = 3,051.59
    expect(total(state("WI", { ...joint, income: wages(100_000) }))).toBeCloseTo(3_051.59, 2);
  });

  it("Louisiana: retirement exclusion 12,324 per person 65+ for 2026", () => {
    expect(facts("LA", retiree(66, [pension(20_000)]))["us.stateRetirementExclusion"]).toBe(12_324);
  });

  it("Iowa starts from federal taxable income: 65+ and senior deductions, 20 extra credit", () => {
    // 50,000 - (16,100 + 2,050 + 6,000) = 25,850 x 3.8% = 982.30, less credits 40 + 20
    expect(total(state("IA", { people: [{ age: 70 }], income: wages(50_000) }))).toBeCloseTo(
      922.3,
      6,
    );
  });
});

describe("Idaho 2026 (checked 2026-11-22)", () => {
  // Idaho Code 63-3024(2): 5.3% of taxable income over the zero-rate band. EIN00046 (2025 Form 40
  // instructions) p. 9, line 20 worksheet: 5.3% x (taxable income - 4,811; 9,622 joint), zero or
  // less is zero. Taxable income = federal AGI less the federal standard deduction (Idaho Code
  // 63-3022(j), 63-3004): 16,100 single, 32,200 joint for 2026. The band is the 2025 amount; the
  // 2026 amount is not yet published (see the row's `unconfirmed`).
  const id = (amount: number, o: Parameters<typeof taxInput>[0] = {}) =>
    total(state("ID", { ...o, income: wages(amount) }));

  it("single: zero just below, at and 5.3% just above the 4,811 band", () => {
    expect(id(20_000)).toBeCloseTo(0, 6); // taxable 3,900
    expect(id(20_911)).toBeCloseTo(0, 6); // taxable 4,811
    expect(id(20_912)).toBeCloseTo(0.053, 6); // taxable 4,812: 5.3% x 1
    expect(id(21_911)).toBeCloseTo(53, 6); // taxable 5,811: 5.3% x 1,000
  });

  it("joint: zero just below, at and 5.3% just above the 9,622 band", () => {
    expect(id(41_000, joint)).toBeCloseTo(0, 6); // taxable 8,800
    expect(id(41_822, joint)).toBeCloseTo(0, 6); // taxable 9,622
    expect(id(41_823, joint)).toBeCloseTo(0.053, 6); // taxable 9,623: 5.3% x 1
    expect(id(42_822, joint)).toBeCloseTo(53, 6); // taxable 10,622: 5.3% x 1,000
  });

  it("single 70: the federal 65+ amount and the senior deduction (Form 40 line 18) apply", () => {
    // 50,000 - (16,100 + 2,050 + 6,000) = 25,850; 5.3% x (25,850 - 4,811 = 21,039) = 1,115.067
    expect(id(50_000, { people: [{ age: 70 }] })).toBeCloseTo(1_115.067, 6);
  });
});

describe("US states 2026: other corrections (checked 2026-11-19)", () => {
  it("Ohio: 332 plus 2.75% above 26,050; exemption 1,900 above 80,000 of income", () => {
    // 100,000 - 1,900 = 98,100: 332 + 2.75% x 72,050 = 332 + 1,981.375
    expect(total(state("OH", { income: wages(100_000) }))).toBeCloseTo(2_313.375, 6);
  });

  it("Mississippi: each spouse's first 10,000 is exempt on a joint return", () => {
    // 100,000 - 4,600 - 12,000 = 83,400; 4% x (83,400 - 20,000) = 2,536
    expect(total(state("MS", { ...joint, income: wages(100_000) }))).toBeCloseTo(2_536, 6);
  });

  it("New Mexico: 4,000 for each dependent after the first, joint returns only", () => {
    const one = state("NM", { ...joint, income: wages(100_000), dependents: [5] });
    const two = state("NM", { ...joint, income: wages(100_000), dependents: [5, 8] });
    expect(one.taxableIncome - two.taxableIncome).toBeCloseTo(4_000, 6);
  });

  it("Detroit taxes residents' interest as well as wages (2.4%, 600 exemption)", () => {
    const outs = runStack(
      stack("MI", "detroit"),
      taxInput({
        country: "US",
        region: "MI",
        locality: "detroit",
        income: [
          { character: "wage", amount: 50_000 },
          { character: "interest", amount: 10_000 },
        ],
      }),
    );
    expect(total(outs[3]!)).toBeCloseTo((60_000 - 600) * 0.024, 6);
  });
});

describe("US states 2026: Alabama to Illinois and Missouri (checked 2026-11-19)", () => {
  const pension = (amount: number) => ({ character: "pension" as const, amount });
  const ss = (amount: number) => ({ character: "social-security" as const, amount });
  const facts = (region: string, o: Parameters<typeof taxInput>[0]) => state(region, o).facts;
  const old = (age: number, income: Parameters<typeof taxInput>[0]["income"]) => ({
    people: [{ age }],
    income,
  });

  it("Alabama: federal income tax deducted, standard deduction 2,500 from AL AGI 35,500", () => {
    // Federal: 60,000 - 16,100 = 43,900; 1,240 + 12% x 31,500 = 5,020 (Form 40 line 12).
    // AL: 60,000 - 5,020 - 2,500 - 1,500 = 50,980: 10 + 100 + 5% x 47,980 = 2,509
    const al = state("AL", { income: wages(60_000) });
    expect(al.facts["us.stateFederalTaxDeduction"]).toBeCloseTo(5_020, 6);
    expect(total(al)).toBeCloseTo(2_509, 6);
  });

  it("Alabama: pensions exempt at any age; 6,000 of IRA withdrawals excluded from 65 (Schedule RS)", () => {
    const o = {
      ...old(70, [pension(30_000)]),
      withdrawals: [{ accountType: "traditional-ira" as const, amount: 10_000 }],
    };
    expect(facts("AL", o)["us.stateRetirementExclusion"]).toBeCloseTo(36_000, 6);
  });

  it("Arizona: 2,100 exemption at 65 (A.R.S. 43-1023(E))", () => {
    // (50,000 - 16,100 - 2,100) x 2.5% = 795
    expect(total(state("AZ", old(70, wages(50_000))))).toBeCloseTo(795, 6);
  });

  it("Arkansas: net income up to 94,700 uses the low-income table (Act 1 of 2026)", () => {
    // 40,000 - 2,470 = 37,530: 2% x 5,600 + 3% x 4,800 + 3.4% x 10,400 + 3.7% x 11,130
    // = 112 + 144 + 353.60 + 411.81 = 1,021.41, less the 29 personal credit = 992.41
    expect(total(state("AR", { income: wages(40_000) }))).toBeCloseTo(992.41, 6);
    // and the 29 credit for a filer over 65
    expect(total(state("AR", old(70, wages(40_000))))).toBeCloseTo(963.41, 6);
  });

  it("California: senior exemption credit 158 at 65 (Form 540 line 9); SDI 1.4% in 2027", () => {
    expect(sumKind(state("CA", old(70, wages(60_000))), "credit")).toBeCloseTo(-316, 6);
    const y2027 = state("CA", { year: 2027, income: wages(100_000) });
    expect(sumKind(y2027, "payroll")).toBeCloseTo(1_400, 6);
  });

  it("Colorado: all taxable Social Security from 65, and it reduces the 24,000 pension limit", () => {
    // pension 30,000 + SS 20,000: taxable SS 9,600 (Pub. 915), all subtracted; 24,000 - 9,600
    const o = facts("CO", old(70, [pension(30_000), ss(20_000)]));
    expect(o["us.stateSocialSecurityExempt"]).toBeCloseTo(9_600, 6);
    expect(o["us.stateRetirementExclusion"]).toBeCloseTo(14_400, 6);
  });

  it("Colorado: from 55 to 64, Social Security subtracted only up to AGI 75,000 single", () => {
    const below = facts("CO", old(60, [pension(30_000), ss(20_000)]));
    expect(below["us.stateSocialSecurityExempt"]).toBeCloseTo(9_600, 6);
    expect(below["us.stateRetirementExclusion"]).toBeCloseTo(10_400, 6);
    // pension 90,000 + SS 20,000: AGI 107,000 -> no Social Security subtraction
    const above = facts("CO", old(60, [pension(90_000), ss(20_000)]));
    expect(above["us.stateSocialSecurityExempt"]).toBe(0);
    expect(above["us.stateRetirementExclusion"]).toBe(20_000);
  });

  it("Colorado: above AGI 300,000 the federal deduction is limited to 1,000 single (2026)", () => {
    // (400,000 - 1,000) x 4.4% = 17,556
    expect(total(state("CO", { income: wages(400_000) }))).toBeCloseTo(17_556, 6);
  });

  it("Connecticut: exemption reduced 1,000 per 1,000 over 30,000; 10% personal tax credit", () => {
    // exemption 15,000 - 10,000 = 5,000; taxable 35,000: 2% x 10,000 + 4.5% x 25,000 = 1,325;
    // CT AGI 40,000 is in the 10% credit band (33,300 to 60,000): 1,325 x 0.9 = 1,192.50
    expect(total(state("CT", { income: wages(40_000) }))).toBeCloseTo(1_192.5, 6);
  });

  it("Connecticut: Social Security and pension subtractions just above federal AGI 75,000", () => {
    // pension 50,000 + SS 30,000: taxable SS 25,500, AGI 75,500. SS: 25,500 - 25% x 30,000;
    // pension: 85% at AGI 75,000 to 77,499 (12-701(a)(20)(B)(xxi)).
    const o = facts("CT", old(70, [pension(50_000), ss(30_000)]));
    expect(o["us.stateSocialSecurityExempt"]).toBeCloseTo(18_000, 6);
    expect(o["us.stateRetirementExclusion"]).toBeCloseTo(42_500, 6);
  });

  it("Delaware: 12,500 exclusion covers interest from 60; 2,500 more deduction at 65; 110 credit at 60", () => {
    // pension 40,000 + interest 10,000; exclusion 12,500; deduction 3,250 + 2,500; taxable 31,750:
    // 2.2% x 3,000 + 3.9% x 5,000 + 4.8% x 10,000 + 5.2% x 5,000 + 5.55% x 6,750 = 1,375.625;
    // credits 110 + 110 -> 1,155.625
    const o = old(66, [pension(40_000), { character: "interest" as const, amount: 10_000 }]);
    expect(total(state("DE", o))).toBeCloseTo(1_155.625, 6);
  });

  it("Georgia: the 65,000 retirement exclusion covers interest as well as pensions (IT-511)", () => {
    const o = old(66, [pension(50_000), { character: "interest" as const, amount: 30_000 }]);
    expect(facts("GA", o)["us.stateRetirementExclusion"]).toBe(65_000);
  });

  it("Hawaii: additional 1,144 exemption at 65", () => {
    // 50,000 - 8,000 - 2 x 1,144 = 39,712: 134.40 + 153.60 + 264 + 307.20 + 816
    // + 7.2% x 3,712 = 267.264 -> 1,942.464
    expect(total(state("HI", old(70, wages(50_000))))).toBeCloseTo(1_942.464, 6);
  });

  it("Illinois: 1,000 more exemption at 65; no exemption above federal AGI 250,000", () => {
    // (50,000 - 2,925 - 1,000) x 4.95% = 2,280.7125
    expect(total(state("IL", old(70, wages(50_000))))).toBeCloseTo(2_280.7125, 6);
    expect(total(state("IL", old(70, wages(300_000))))).toBeCloseTo(14_850, 6);
  });

  it("Missouri: 15% of federal income tax deducted at income 50,001 to 100,000 (RSMo 143.171)", () => {
    // federal tax 5,020 x 15% = 753; 60,000 - 753 - 16,100 = 43,147:
    // 6 bands of 1,348 at 2% to 4.5% = 262.86, + 4.7% x (43,147 - 9,436) = 1,584.417
    const mo = state("MO", { income: wages(60_000) });
    expect(mo.facts["us.stateFederalTaxDeduction"]).toBeCloseTo(753, 6);
    expect(total(mo)).toBeCloseTo(1_847.277, 6);
  });
});

describe("US states 2026: Louisiana, Rhode Island and Vermont (checked 2026-12-14)", () => {
  const pension = (amount: number) => ({ character: "pension" as const, amount });
  const ss = (amount: number) => ({ character: "social-security" as const, amount });
  const at = (age: number, income: Parameters<typeof taxInput>[0]["income"]) => ({
    people: [{ age }],
    income,
  });
  const couple = (age: number, income: Parameters<typeof taxInput>[0]["income"]) => ({
    people: [{ age }, { age }],
    config: { filingStatus: "married-joint" as const },
    income,
  });

  // Louisiana RIB 26-019 (28 September 2026): final 2026 standard deduction $12,838 single,
  // $25,676 joint; flat 3% (RIB 25-012). Worked by hand from those two bulletins.
  it("Louisiana: final 2026 standard deduction 12,838 single (RIB 26-019)", () => {
    expect(total(state("LA", { income: wages(12_738) }))).toBe(0);
    expect(total(state("LA", { income: wages(12_838) }))).toBe(0);
    // (12,938 - 12,838) x 3% = 3.00
    expect(total(state("LA", { income: wages(12_938) }))).toBeCloseTo(3, 6);
    // (50,000 - 12,838) x 3% = 1,114.86
    expect(total(state("LA", { income: wages(50_000) }))).toBeCloseTo(1_114.86, 6);
  });

  it("Louisiana: final 2026 standard deduction 25,676 joint (RIB 26-019)", () => {
    expect(total(state("LA", { ...joint, income: wages(25_576) }))).toBe(0);
    expect(total(state("LA", { ...joint, income: wages(25_676) }))).toBe(0);
    expect(total(state("LA", { ...joint, income: wages(25_776) }))).toBeCloseTo(3, 6);
    // (100,000 - 25,676) x 3% = 2,229.72
    expect(total(state("LA", { ...joint, income: wages(100_000) }))).toBeCloseTo(2_229.72, 6);
  });

  // Rhode Island ADV 2026-24, p. 4: 2026 income limits $110,500 single / $138,100 joint for the
  // Social Security and the pension modifications. The 2026 RI-1040 instructions test federal AGI
  // "less than or equal to" the limit, so the limit itself still qualifies.
  it("Rhode Island: pension modification stops above AGI 110,500 single (ADV 2026-24)", () => {
    const excl = (agi: number) =>
      state("RI", at(68, [pension(agi)])).facts["us.stateRetirementExclusion"];
    expect(excl(110_499)).toBe(50_000);
    expect(excl(110_500)).toBe(50_000);
    expect(excl(110_501)).toBe(0);
    // Between the 2025 limit (107,000) and the 2026 limit: still allowed.
    expect(excl(108_000)).toBe(50_000);
  });

  it("Rhode Island: pension modification stops above AGI 138,100 joint (ADV 2026-24)", () => {
    const excl = (agi: number) =>
      state("RI", couple(68, [pension(agi)])).facts["us.stateRetirementExclusion"];
    expect(excl(138_099)).toBe(50_000);
    expect(excl(138_100)).toBe(50_000);
    expect(excl(138_101)).toBe(0);
  });

  it("Rhode Island: Social Security modification uses the same 110,500 limit", () => {
    // SS 20,000 with other income above the federal thresholds: 85% (17,000) is in federal AGI.
    // pension 93,500 -> AGI 110,500 (allowed); pension 93,501 -> AGI 110,501 (not allowed)
    const exempt = (p: number) =>
      state("RI", at(68, [pension(p), ss(20_000)])).facts["us.stateSocialSecurityExempt"];
    expect(exempt(93_499)).toBeCloseTo(17_000, 6);
    expect(exempt(93_500)).toBeCloseTo(17_000, 6);
    expect(exempt(93_501)).toBe(0);
  });

  // Vermont "2026 Preliminary Vermont Tax Rates" (2026 Form IN-114 instructions, p. 2). The
  // schedule's base tax amounts (1,700 / 6,459 / 16,601 single; 2,837 joint) are these sums
  // rounded to the dollar. Single: taxable income = wages - 7,850 - 5,400.
  it("Vermont single: 6.60% from 50,750, 7.60% from 122,850, 8.75% from 256,300", () => {
    const vt = (taxable: number) => total(state("VT", { income: wages(taxable + 13_250) }));
    expect(vt(50_650)).toBeCloseTo(1_696.775, 6); // 3.35% x 50,650
    expect(vt(50_750)).toBeCloseTo(1_700.125, 6); // 3.35% x 50,750 (schedule: 1,700)
    expect(vt(50_850)).toBeCloseTo(1_706.725, 6); // + 6.60% x 100
    expect(vt(122_750)).toBeCloseTo(6_452.125, 6); // 1,700.125 + 6.60% x 72,000
    expect(vt(122_850)).toBeCloseTo(6_458.725, 6); // schedule: 6,459
    expect(vt(122_950)).toBeCloseTo(6_466.325, 6); // + 7.60% x 100
    expect(vt(256_200)).toBeCloseTo(16_593.325, 6); // 6,458.725 + 7.60% x 133,350
    expect(vt(256_300)).toBeCloseTo(16_600.925, 6); // schedule: 16,601
    expect(vt(256_400)).toBeCloseTo(16_609.675, 6); // + 8.75% x 100
  });

  it("Vermont joint: 6.60% from 84,700, 7.60% from 204,750, 8.75% from 312,050", () => {
    // taxable income = wages - 15,700 - 10,800
    const vt = (taxable: number) =>
      total(state("VT", { ...joint, income: wages(taxable + 26_500) }));
    expect(vt(84_600)).toBeCloseTo(2_834.1, 6); // 3.35% x 84,600
    expect(vt(84_700)).toBeCloseTo(2_837.45, 6); // schedule: 2,837
    expect(vt(84_800)).toBeCloseTo(2_844.05, 6); // + 6.60% x 100
    expect(vt(204_750)).toBeCloseTo(10_760.75, 6); // 2,837.45 + 6.60% x 120,050 (schedule: 10,761)
    expect(vt(204_850)).toBeCloseTo(10_768.35, 6); // + 7.60% x 100
    expect(vt(312_050)).toBeCloseTo(18_915.55, 6); // 10,760.75 + 7.60% x 107,300 (schedule: 18,916)
    expect(vt(312_150)).toBeCloseTo(18_924.3, 6); // + 8.75% x 100
  });

  it("Louisiana and Rhode Island are confirmed; Vermont's thresholds stay labelled preliminary", () => {
    const row = (code: string) => US_STATES_2026.find((s) => s.code === code)!;
    expect(row("LA").unconfirmed).toBeUndefined();
    expect(row("RI").unconfirmed).toBeUndefined();
    expect(row("VT").unconfirmed).toMatch(/Preliminary/);
  });
});

/**
 * Tax year 2027: changes that states have enacted or published (read 2026-12-28; each source is
 * cited on the state's row in data/us-states.ts). Worked by hand from those documents; where the
 * document prints a base tax for a band (Maine, Rhode Island) the sums below round to it.
 */
describe("US states 2027: enacted or published changes (checked 2026-12-28)", () => {
  const y27 = (region: string, o: Parameters<typeof taxInput>[0] = {}) =>
    state(region, { year: 2027, ...o });
  const tax27 = (region: string, amount: number, o: Parameters<typeof taxInput>[0] = {}) =>
    total(y27(region, { ...o, income: wages(amount) }));
  const pension = (amount: number) => ({ character: "pension" as const, amount });
  const ss = (amount: number) => ({ character: "social-security" as const, amount });

  it("2026 is unchanged and 2027 differs in each state with a change", () => {
    const changed = US_STATES_2026.filter((s) => s.later).map((s) => s.code);
    expect([...changed].sort()).toEqual(
      ["GA", "IN", "KY", "ME", "MN", "MS", "MT", "NC", "NE", "NY", "RI", "VA"].sort(),
    );
    for (const s of US_STATES_2026.filter((r) => r.later))
      for (const c of s.later!) expect(c.startYear, s.code).toBeGreaterThan(2026);
    // Indiana, 60,000 single: (60,000 - 1,000) x 2.95% in 2026.
    expect(total(state("IN", { income: wages(60_000) }))).toBeCloseTo(1_740.5, 6);
  });

  it("Indiana 2.90% (Departmental Notice #1): single 60,000", () => {
    // (60,000 - 1,000) x 2.9% = 1,711
    expect(tax27("IN", 60_000)).toBeCloseTo(1_711, 6);
  });

  it("North Carolina 3.49% (S.L. 2026-41): single 75,000", () => {
    // (75,000 - 12,750) x 3.49% = 2,172.525
    expect(tax27("NC", 75_000)).toBeCloseTo(2_172.525, 6);
  });

  it("Kentucky standard deduction 3,470: single 50,000", () => {
    // (50,000 - 3,470) x 3.5% = 1,628.55
    expect(tax27("KY", 50_000)).toBeCloseTo(1_628.55, 6);
  });

  it("Virginia standard deduction 9,200 single, 18,400 joint", () => {
    // 60,000 - 9,200 - 930 = 49,870: 60 + 60 + 600 + 5.75% x 32,870 = 2,610.025
    expect(tax27("VA", 60_000)).toBeCloseTo(2_610.025, 6);
    // joint 100,000 - 18,400 - 1,860 = 79,740: 720 + 5.75% x 62,740 = 4,327.55
    expect(tax27("VA", 100_000, joint)).toBeCloseTo(4_327.55, 6);
  });

  it("Mississippi 3.75% above 10,000 (HB 1): just below, at and just above", () => {
    // taxable income = wages - 2,300 - 6,000
    expect(tax27("MS", 18_299)).toBe(0);
    expect(tax27("MS", 18_300)).toBe(0);
    expect(tax27("MS", 18_301)).toBeCloseTo(0.0375, 6);
    // 58,300: 40,000 x 3.75% = 1,500 (4% in 2026: 1,600)
    expect(tax27("MS", 58_300)).toBeCloseTo(1_500, 6);
    expect(total(state("MS", { income: wages(58_300) }))).toBeCloseTo(1_600, 6);
  });

  it("Montana 2027 (HB 337): 4.7% to 65,000, 5.4% above; joint 130,000", () => {
    // taxable income = wages less the federal standard deduction for 2027 (16,600 / 33,200)
    expect(tax27("MT", 81_599)).toBeCloseTo(0.047 * 64_999, 6);
    expect(tax27("MT", 81_600)).toBeCloseTo(3_055, 6);
    expect(tax27("MT", 81_601)).toBeCloseTo(3_055.054, 6);
    expect(tax27("MT", 163_200, joint)).toBeCloseTo(6_110, 6);
    expect(tax27("MT", 163_201, joint)).toBeCloseTo(6_110.054, 6);
  });

  it("Maine 2027 single: 6.75% from 28,250, 7.15% from 66,850, 2% surcharge from 1,030,400", () => {
    // taxable income = wages - 16,600 - 5,450. The schedule prints 1,639 and 4,245 at the two
    // thresholds: 5.8% x 28,250 = 1,638.50; + 6.75% x 38,600 = 2,605.50 -> 4,244.
    const me = (taxable: number) => tax27("ME", taxable + 22_050);
    expect(me(28_249)).toBeCloseTo(1_638.442, 6);
    expect(me(28_250)).toBeCloseTo(1_638.5, 6);
    expect(me(28_251)).toBeCloseTo(1_638.5675, 6);
    expect(me(66_849)).toBeCloseTo(4_243.9325, 6);
    expect(me(66_850)).toBeCloseTo(4_244, 6);
    expect(me(66_851)).toBeCloseTo(4_244.0715, 6);
    // 4,244 + 7.15% x 963,550 = 73,137.825
    expect(me(1_030_399)).toBeCloseTo(73_137.7535, 4);
    expect(me(1_030_400)).toBeCloseTo(73_137.825, 4);
    expect(me(1_030_401)).toBeCloseTo(73_137.9165, 4);
  });

  it("Maine 2027 joint: 6.75% from 56,500 (schedule: 3,277), 7.15% from 133,750 (8,491)", () => {
    // taxable income = wages - 33,200 - 10,900
    const me = (taxable: number) => tax27("ME", taxable + 44_100, joint);
    expect(me(56_499)).toBeCloseTo(3_276.942, 6);
    expect(me(56_500)).toBeCloseTo(3_277, 6);
    expect(me(56_501)).toBeCloseTo(3_277.0675, 6);
    // 3,277 + 6.75% x 77,250 = 8,491.375
    expect(me(133_750)).toBeCloseTo(8_491.375, 6);
    expect(me(133_751)).toBeCloseTo(8_491.4465, 6);
  });

  it("Minnesota 2027 single: 6.8% from 34,390, 7.85% from 112,980, 9.85% from 209,740", () => {
    // taxable income = wages - 15,800
    const mn = (taxable: number) => tax27("MN", taxable + 15_800);
    expect(mn(34_389)).toBeCloseTo(1_839.8115, 6);
    expect(mn(34_390)).toBeCloseTo(1_839.865, 6);
    expect(mn(34_391)).toBeCloseTo(1_839.933, 6);
    // + 6.8% x 78,590 = 5,344.12 -> 7,183.985
    expect(mn(112_979)).toBeCloseTo(7_183.917, 6);
    expect(mn(112_980)).toBeCloseTo(7_183.985, 6);
    expect(mn(112_981)).toBeCloseTo(7_184.0635, 6);
    // + 7.85% x 96,760 = 7,595.66 -> 14,779.645
    expect(mn(209_739)).toBeCloseTo(14_779.5665, 6);
    expect(mn(209_740)).toBeCloseTo(14_779.645, 6);
    expect(mn(209_741)).toBeCloseTo(14_779.7435, 6);
  });

  it("Minnesota 2027 joint: 6.8% from 50,280; dependent exemption 5,500", () => {
    // taxable income = wages - 31,600: 5.35% x 50,280 = 2,689.98
    expect(tax27("MN", 81_879, joint)).toBeCloseTo(2_689.9265, 6);
    expect(tax27("MN", 81_880, joint)).toBeCloseTo(2_689.98, 6);
    expect(tax27("MN", 81_881, joint)).toBeCloseTo(2_690.048, 6);
    // one child: 81,880 - 31,600 - 5,500 = 44,780 x 5.35% = 2,395.73
    expect(tax27("MN", 81_880, { ...joint, dependents: [6] })).toBeCloseTo(2_395.73, 6);
  });

  it("Nebraska top rate 3.99% from 2027 (77-2715.03): single 60,000", () => {
    // 60,000 - 8,850 = 51,150: 2.46% x 4,130 + 3.51% x 20,630 + 3.99% x 26,390
    // = 101.598 + 724.113 + 1,052.961 = 1,878.672, less the 176 credit
    expect(tax27("NE", 60_000)).toBeCloseTo(1_702.672, 6);
  });

  it("New York 2027: the five lowest rates are 3.8, 4.3, 5.05, 5.3 and 5.8%", () => {
    // 100,000 - 8,000 = 92,000: 323 + 137.60 + 111.10 + 5.3% x 66,750 + 5.8% x 11,350
    // = 323 + 137.6 + 111.1 + 3,537.75 + 658.3 = 4,767.75 (2026: 331.5 + 140.8 + 113.3 + 3,604.5 + 669.65 = 4,859.75)
    expect(tax27("NY", 100_000)).toBeCloseTo(4_767.75, 6);
    expect(total(state("NY", { income: wages(100_000) }))).toBeCloseTo(4_859.75, 6);
    // each band's edge, taxable income: 8,500 -> 323; 11,700 -> 460.60; 13,900 -> 571.70;
    // 80,650 -> 4,109.45; 215,400 -> 11,924.95, then 6.85% as before
    const ny = (taxable: number) => tax27("NY", taxable + 8_000);
    expect(ny(8_500)).toBeCloseTo(323, 6);
    expect(ny(8_501)).toBeCloseTo(323.043, 6);
    expect(ny(11_700)).toBeCloseTo(460.6, 6);
    expect(ny(13_900)).toBeCloseTo(571.7, 6);
    expect(ny(80_650)).toBeCloseTo(4_109.45, 6);
    expect(ny(80_651)).toBeCloseTo(4_109.508, 6);
    expect(ny(215_400)).toBeCloseTo(11_924.95, 6);
    expect(ny(215_401)).toBeCloseTo(11_925.0185, 6);
  });

  it("Rhode Island 2027 schedule (ADV 2026-24): 3,176.25 at 84,700 and 8,299.13 at 192,550", () => {
    // taxable income = wages - 11,550 - 5,400
    const ri = (taxable: number) => tax27("RI", taxable + 16_950);
    expect(ri(84_699)).toBeCloseTo(3_176.2125, 6);
    expect(ri(84_700)).toBeCloseTo(3_176.25, 6);
    expect(ri(84_701)).toBeCloseTo(3_176.2975, 6);
    expect(ri(192_549)).toBeCloseTo(8_299.0775, 6);
    expect(ri(192_550)).toBeCloseTo(8_299.125, 6);
    expect(ri(192_551)).toBeCloseTo(8_299.1849, 6);
  });

  it("Rhode Island 2027: 1% surtax on taxable income over 1,000,000", () => {
    // 8,299.125 + 5.99% x 807,450 = 56,665.38; one dollar more is taxed at 5.99% + 1%
    const ri = (taxable: number) => tax27("RI", taxable + 16_950);
    expect(ri(999_999)).toBeCloseTo(56_665.3201, 4);
    expect(ri(1_000_000)).toBeCloseTo(56_665.38, 4);
    expect(ri(1_000_001)).toBeCloseTo(56_665.4499, 4);
  });

  it("Rhode Island 2027: the Social Security modification has no age test", () => {
    // pension 60,000 + SS 20,000 at 63: 85% of the benefits (17,000) is in federal AGI, 77,000
    const o = { people: [{ age: 63 }], income: [pension(60_000), ss(20_000)] };
    expect(state("RI", o).facts["us.stateSocialSecurityExempt"]).toBe(0);
    expect(y27("RI", o).facts["us.stateSocialSecurityExempt"]).toBeCloseTo(17_000, 6);
    // the pension modification keeps its age test
    expect(y27("RI", o).facts["us.stateRetirementExclusion"]).toBe(0);
  });

  it("Georgia 2027: retirement exclusion 70,000 from 65, still 35,000 at 62 to 64 (HB 463)", () => {
    const o = (age: number) => ({ people: [{ age }], income: [pension(100_000)] });
    expect(state("GA", o(66)).facts["us.stateRetirementExclusion"]).toBe(65_000);
    expect(y27("GA", o(66)).facts["us.stateRetirementExclusion"]).toBe(70_000);
    expect(y27("GA", o(63)).facts["us.stateRetirementExclusion"]).toBe(35_000);
  });

  it("a 2027 table is used as published in 2027 and indexed from 2027 afterwards", () => {
    // A plan that began in 2026 with 3% inflation: Kentucky's 3,470 applies unindexed in 2027
    // and grows by one year's inflation in 2028.
    const history = [
      { "tax.year": 2026, "tax.priceIndex": 1 },
      { "tax.year": 2027, "tax.priceIndex": 1.03 },
    ];
    const in2027 = y27("KY", {
      income: wages(50_000),
      priceIndex: 1.03,
      history: history.slice(0, 1),
    });
    expect(total(in2027)).toBeCloseTo((50_000 - 3_470) * 0.035, 6);
    const in2028 = state("KY", {
      year: 2028,
      income: wages(50_000),
      priceIndex: 1.0609,
      history,
    });
    expect(total(in2028)).toBeCloseTo((50_000 - 3_470 * 1.03) * 0.035, 6);
  });
});

describe("US state table sourcing", () => {
  it("every state and city cites at least one official source and none cites the Tax Foundation", () => {
    for (const s of US_STATES_2026) {
      expect(s.sources.length, s.code).toBeGreaterThan(0);
      for (const src of s.sources) expect(src.url, s.code).not.toMatch(/taxfoundation/i);
    }
    for (const l of US_LOCALS_2026) expect(l.source, l.code).not.toMatch(/taxfoundation/i);
  });

  it("a state with unconfirmed figures says so in its simplifications; confirmed states do not", () => {
    for (const s of US_STATES_2026) {
      const lines = reg.get(`us-state:${s.code}`).simplifications ?? [];
      const flagged = lines.some((l) => l.includes("not confirmed from an official source"));
      expect(flagged, s.code).toBe(s.unconfirmed !== undefined);
      expect(lines.slice(0, TAX_SIMPLIFICATIONS["us-state"]!.length)).toEqual(
        TAX_SIMPLIFICATIONS["us-state"],
      );
    }
  });

  it("each state's sources are the state's own (parameterised jurisdiction)", () => {
    const ca = reg.get("us-state:CA").sources ?? [];
    expect(ca.length).toBeGreaterThan(0);
    expect(ca.every((s) => s.note?.startsWith("CA:"))).toBe(true);
  });
});
