/**
 * IRS Notice 2022-6 and the IRS's worked example of substantially equal periodic payments.
 * Read 30 November 2026.
 *
 * Notice: https://www.irs.gov/pub/irs-drop/n-22-06.pdf
 * Worked amounts (the IRS says this page is not legal authority; the notice and the tables are):
 * https://www.irs.gov/retirement-plans/substantially-equal-periodic-payments
 * Tables: 26 CFR 1.401(a)(9)-9(b), (c) and (d),
 * https://www.ecfr.gov/current/title-26/part-1/section-1.401(a)(9)-9
 *
 * Bob, age 50 in 2023, IRA balance $400,000 on 31 December 2022, 4% interest, Single Life only.
 * The IRS states 120% of the mid-term rate as 2.98%, so 4% is inside the greater-of-5% cap.
 * Sam switched in 2026 at age 55, balance $810,250 on 31 December 2025, single life 31.6.
 */
import { describe, expect, it } from "vitest";
import {
  IRS_JOINT_AND_LAST_SURVIVOR,
  IRS_SINGLE_LIFE,
  SEPP_UNIFORM_LIFETIME,
  UNIFORM_LIFETIME,
  irsJointAndLastSurvivorExpectancy,
  irsSingleLifeExpectancy,
  seppAmortizationFactor,
  seppAnnuityFactor,
  seppImmediateAnnuityFactor,
  seppJointImmediateAnnuityFactor,
  seppMaxInterestRate,
  seppUniformLifetime,
} from "../src/index.js";

const dollars = (amount: number) => Math.round(amount);

describe("Notice 2022-6 life expectancy tables", () => {
  it("uses the Single Life Table at the ages in the IRS examples", () => {
    expect(IRS_SINGLE_LIFE).toHaveLength(121);
    expect(irsSingleLifeExpectancy(50)).toBe(36.2);
    expect(irsSingleLifeExpectancy(51)).toBe(35.3);
    expect(irsSingleLifeExpectancy(55)).toBe(31.6);
    expect(irsSingleLifeExpectancy(60)).toBe(27.1);
    expect(irsSingleLifeExpectancy(120)).toBe(1);
  });

  it("uses Notice 2022-6 Appendix A, which matches the RMD table from 72", () => {
    expect(SEPP_UNIFORM_LIFETIME).toHaveLength(111);
    expect(seppUniformLifetime(10)).toBe(88.2);
    expect(seppUniformLifetime(50)).toBe(48.5);
    expect(seppUniformLifetime(70)).toBe(29.2);
    expect(seppUniformLifetime(71)).toBe(28.3);
    for (let age = 72; age <= 120; age++)
      expect(seppUniformLifetime(age)).toBe(UNIFORM_LIFETIME[age]);
  });

  it("uses the Joint and Last Survivor Table, including the notice's ages 50 and 55", () => {
    expect(irsJointAndLastSurvivorExpectancy(50, 55)).toBe(40.2);
    expect(irsJointAndLastSurvivorExpectancy(55, 50)).toBe(40.2);
    expect(irsJointAndLastSurvivorExpectancy(50, 50)).toBe(42.3);
    expect(irsJointAndLastSurvivorExpectancy(40, 50)).toBe(48.5);
    expect(irsJointAndLastSurvivorExpectancy(25, 55)).toBe(60.8);
    expect(irsJointAndLastSurvivorExpectancy(0, 0)).toBe(91.9);
    // The eCFR text disagreed with itself here; 88.6 is the symmetric cell that matches rounding.
    expect(irsJointAndLastSurvivorExpectancy(2, 5)).toBe(88.6);
    let tenths = 0;
    for (const row of IRS_JOINT_AND_LAST_SURVIVOR)
      for (const value of row) tenths += Math.round(value * 10);
    expect(tenths).toBe(3_563_474);
    expect(() => irsJointAndLastSurvivorExpectancy(-1, 50)).toThrow(RangeError);
    expect(() => seppUniformLifetime(9)).toThrow(RangeError);
  });
});

describe("the three IRS methods against the worked example", () => {
  const balance = 400_000;

  it("required minimum distribution: $400,000 / 36.2 = $11,050, then $11,567, and Sam's $25,641", () => {
    expect(dollars(balance / irsSingleLifeExpectancy(50))).toBe(11_050);
    expect(dollars(408_304 / irsSingleLifeExpectancy(51))).toBe(11_567);
    expect(dollars(810_250 / irsSingleLifeExpectancy(55))).toBe(25_641);
  });

  it("fixed amortization: factor 18.9559 and a payment of $21,102", () => {
    const factor = seppAmortizationFactor(36.2, 0.04);
    expect(factor.toFixed(4)).toBe("18.9559");
    expect(dollars(balance / factor)).toBe(21_102);
    expect(dollars(balance / 18.9559)).toBe(21_102);
    expect(seppAmortizationFactor(10, 0)).toBe(10);
  });

  it("fixed annuitization: end-of-year factor 18.1568 and a payment of $22,030", () => {
    const factor = seppImmediateAnnuityFactor(50, 0.04);
    expect(factor.toFixed(4)).toBe("18.1568");
    expect(dollars(balance / factor)).toBe(22_030);
    expect(dollars(balance / 18.1568)).toBe(22_030);
    // The planner's factor is the same annuity with the first payment made now.
    expect(seppImmediateAnnuityFactor(50, 0.04)).toBeCloseTo(seppAnnuityFactor(50, 0.04) - 1, 9);
    expect(seppImmediateAnnuityFactor(55, 0.05)).toBeCloseTo(seppAnnuityFactor(55, 0.05) - 1, 9);
    expect(seppImmediateAnnuityFactor(70, 0)).toBeCloseTo(seppAnnuityFactor(70, 0) - 1, 9);
  });

  it("joint lives use the table for the life expectancy and a last-survivor annuity for annuitization", () => {
    expect(irsJointAndLastSurvivorExpectancy(50, 55)).toBe(40.2);
    const factor = seppJointImmediateAnnuityFactor(50, 55, 0.04);
    // No IRS dollar figure for this factor. It is longer than a single life, so the factor is larger
    // and the payment is smaller than the single-life $22,030.
    expect(factor).toBeCloseTo(19.482854, 5);
    expect(factor).toBeGreaterThan(seppImmediateAnnuityFactor(50, 0.04));
    expect(dollars(balance / factor)).toBe(20_531);
  });

  it("caps the interest rate at the greater of 5% and 120% of the federal mid-term rate", () => {
    // The IRS example assumes 120% of the mid-term rate is 2.98%, so the cap is 5%.
    expect(seppMaxInterestRate(0.0298 / 1.2)).toBeCloseTo(0.05, 10);
    expect(seppMaxInterestRate(0.03)).toBe(0.05);
    expect(seppMaxInterestRate(0.05)).toBeCloseTo(0.06, 10);
  });
});
