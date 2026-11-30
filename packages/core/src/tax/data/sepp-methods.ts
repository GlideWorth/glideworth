/**
 * The three substantially equal periodic payment methods of IRS Notice 2022-6 §3.01, for the public
 * 72(t) calculator. Read 30 November 2026.
 *
 * https://www.irs.gov/pub/irs-drop/n-22-06.pdf
 * https://www.irs.gov/retirement-plans/substantially-equal-periodic-payments (the IRS's worked
 * amounts; the IRS says that page is not legal authority)
 *
 * `seppAnnuityFactor` in us-federal.ts stays the annuity-due the planner uses (first payment now).
 * The notice's fixed annuitization example is an annuity payable at the end of each year, which is
 * that factor minus the opening payment of 1. This module does not change the planner.
 */
import { IRS_MORTALITY_RATES } from "./us-federal.js";
import {
  IRS_JOINT_AND_LAST_SURVIVOR,
  IRS_SINGLE_LIFE,
  SEPP_UNIFORM_LIFETIME,
} from "./irs-life-tables.js";

function wholeAge(age: number, min: number, max: number, table: string): number {
  if (!Number.isFinite(age)) throw new RangeError(`${table}: age is not a finite number`);
  const years = Math.floor(age);
  if (years < min || years > max)
    throw new RangeError(`${table}: age ${years} is outside ${min} to ${max}`);
  return years;
}

/** Single Life Table, 26 CFR 1.401(a)(9)-9(b). Ages 0 to 120. */
export function irsSingleLifeExpectancy(age: number): number {
  return IRS_SINGLE_LIFE[wholeAge(age, 0, 120, "Single Life")]!;
}

/**
 * Uniform Lifetime Table in Appendix A of Notice 2022-6. Ages 10 to 120.
 * From 72 this equals `UNIFORM_LIFETIME`; the regulation's table starts at 72.
 */
export function seppUniformLifetime(age: number): number {
  const years = wholeAge(age, 10, 120, "Uniform Lifetime");
  return SEPP_UNIFORM_LIFETIME[years - 10]!;
}

/** Joint and Last Survivor Table, 26 CFR 1.401(a)(9)-9(d). Ages 0 to 120. The table is symmetric. */
export function irsJointAndLastSurvivorExpectancy(age1: number, age2: number): number {
  const a = wholeAge(age1, 0, 120, "Joint and Last Survivor");
  const b = wholeAge(age2, 0, 120, "Joint and Last Survivor");
  const younger = Math.min(a, b);
  const older = Math.max(a, b);
  return IRS_JOINT_AND_LAST_SURVIVOR[younger]![older - younger]!;
}

/**
 * Present value of $1 a year for `years` years, paid at the end of each year, at interest `rate`.
 * Notice 2022-6 §3.01(b), as the IRS works it: payment = balance / this factor.
 * At a zero rate the factor is the number of years.
 */
export function seppAmortizationFactor(years: number, rate: number): number {
  if (!(years > 0) || !Number.isFinite(rate) || rate <= -1) return Number.NaN;
  if (rate === 0) return years;
  return (1 - (1 + rate) ** -years) / rate;
}

/**
 * Present value of $1 a year for life, paid at the end of each year the person is alive.
 * Notice 2022-6 §3.01(c) and the IRS worked example (factor 18.1568 at age 50 and 4%).
 * Equals `seppAnnuityFactor` minus 1.
 */
export function seppImmediateAnnuityFactor(age: number, rate: number): number {
  if (!Number.isFinite(rate) || rate <= -1) return Number.NaN;
  const x = wholeAge(age, 0, 120, "Single Life annuity");
  const v = 1 / (1 + rate);
  let survive = 1;
  let discount = 1;
  let sum = 0;
  for (let t = 0; t < 200 && survive > 1e-12; t++) {
    survive *= 1 - IRS_MORTALITY_RATES[Math.min(120, x + t)]!;
    discount *= v;
    sum += survive * discount;
  }
  return sum;
}

/**
 * Present value of $1 a year while at least one of two people is alive, paid at the end of the year.
 * Notice 2022-6 §3.01(c): the joint lives of the employee and the designated beneficiary.
 * There is no IRS dollar example for this factor; the life expectancy itself is tested against the table.
 */
export function seppJointImmediateAnnuityFactor(age1: number, age2: number, rate: number): number {
  if (!Number.isFinite(rate) || rate <= -1) return Number.NaN;
  const x = wholeAge(age1, 0, 120, "Joint annuity");
  const y = wholeAge(age2, 0, 120, "Joint annuity");
  const v = 1 / (1 + rate);
  let surviveX = 1;
  let surviveY = 1;
  let discount = 1;
  let sum = 0;
  for (let t = 0; t < 400; t++) {
    surviveX *= 1 - IRS_MORTALITY_RATES[Math.min(120, x + t)]!;
    surviveY *= 1 - IRS_MORTALITY_RATES[Math.min(120, y + t)]!;
    discount *= v;
    sum += (surviveX + surviveY - surviveX * surviveY) * discount;
    if (surviveX < 1e-16 && surviveY < 1e-16) break;
  }
  return sum;
}

/**
 * Notice 2022-6 §3.02(c): an interest rate not more than the greater of 5% and 120% of the federal
 * mid-term rate (IRC 1274(d)) for either of the two months before the month distributions begin.
 * `federalMidTermRate` is that mid-term rate as a fraction. This does not look up a month's rate.
 */
export function seppMaxInterestRate(federalMidTermRate: number): number {
  return Math.max(0.05, 1.2 * federalMidTermRate);
}
