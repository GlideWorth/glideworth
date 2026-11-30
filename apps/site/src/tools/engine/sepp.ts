/**
 * 72(t) calculator: the three methods in IRS Notice 2022-6 §3.01, side by side.
 *
 * Required minimum distribution and fixed amortization use a life expectancy from the table the
 * visitor picks (Single Life, Notice 2022-6 Appendix A, or Joint and Last Survivor). Fixed
 * annuitization divides by an end-of-year annuity factor from the mortality rates in
 * 26 CFR 1.401(a)(9)-9(e). Uniform Lifetime is not an annuitization table: the notice uses the
 * employee's own life, or the joint lives of the employee and the actual designated beneficiary.
 *
 * The interest-rate cap is the greater of 5% and 120% of the federal mid-term rate (Notice 2022-6
 * §3.02(c)). Glideworth does not hold the monthly rates, so a rate above 5% is flagged and not
 * checked against a month. The 10% rate and age 59½ come from `US_FIXED`. The five-year period is
 * 26 U.S.C. 72(t)(4). Every source was read on 30 November 2026.
 *
 * The balance chart takes each year's payment at the start of the year, then grows the rest. The
 * IRS annual amount does not depend on that timing.
 */
import {
  irsJointAndLastSurvivorExpectancy,
  irsSingleLifeExpectancy,
  seppAmortizationFactor,
  seppImmediateAnnuityFactor,
  seppJointImmediateAnnuityFactor,
  seppUniformLifetime,
  US_FIXED,
} from "@glideworth/core";
import { money, pctInput } from "../format";
import { num, rate, str } from "../state";
import type { ChartSpec, Values, ViewModel } from "../types";

const CUR = "USD";

/** The date every source behind this calculator was read. */
export const READ_ON = "30 November 2026";
/** 26 U.S.C. 72(t)(4)(A)(ii)(I): the 5-year period beginning on the date of the first payment. */
export const SEPP_MIN_YEARS = 5;
/** 26 U.S.C. 72(t)(2)(A)(i), as core holds it. */
export const SEPP_ACCESS_AGE = US_FIXED.retirementAccessAge;
/** 26 U.S.C. 72(t)(1), as core holds it. */
export const SEPP_PENALTY_RATE = US_FIXED.earlyWithdrawalPenalty;

export type LifeTable = "single" | "uniform" | "joint";

const TABLE_LABEL: Record<LifeTable, string> = {
  single: "Single Life",
  uniform: "Uniform Lifetime",
  joint: "Joint and Last Survivor",
};

export function lifeTable(v: Values): LifeTable {
  const value = str(v, "life");
  return value === "uniform" || value === "joint" ? value : "single";
}

/** Later of five years and the time from this age to 59½. An illustration: the statute uses dates. */
export function commitmentYears(age: number): number {
  return Math.max(SEPP_MIN_YEARS, SEPP_ACCESS_AGE - age);
}

export interface SeppYear {
  /** Year of payments, 1-based. */
  n: number;
  age: number;
  paid: number;
  /** Balance at the end of the year, after the payment and growth. */
  closing: number;
}

export interface FirstYear {
  table: LifeTable;
  tableLabel: string;
  age: number;
  beneficiary: number;
  /** Life expectancy used for the required minimum distribution and fixed amortization methods. */
  expectancy: number;
  rmd: number;
  amortization: number;
  annuitization: number;
  amortizationFactor: number;
  annuityFactor: number;
  /** Joint annuitization uses both lives. Uniform Lifetime does not change the annuity. */
  jointAnnuity: boolean;
}

function expectancy(table: LifeTable, age: number, beneficiary: number): number {
  const owner = Math.min(120, Math.max(0, age));
  const other = Math.min(120, Math.max(0, beneficiary));
  if (table === "uniform") return seppUniformLifetime(Math.max(10, owner));
  if (table === "joint") return irsJointAndLastSurvivorExpectancy(owner, other);
  return irsSingleLifeExpectancy(owner);
}

/** First-year payment under each method. The two fixed amounts then stay the same. */
export function seppFirstYear(v: Values): FirstYear {
  const table = lifeTable(v);
  const age = num(v, "age");
  const beneficiary = num(v, "ben");
  const balance = num(v, "balance");
  const interest = rate(v, "interest");
  const years = expectancy(table, age, beneficiary);
  const jointAnnuity = table === "joint";
  const annuityFactor = jointAnnuity
    ? seppJointImmediateAnnuityFactor(age, beneficiary, interest)
    : seppImmediateAnnuityFactor(age, interest);
  const amortizationFactor = seppAmortizationFactor(years, interest);
  const pay = (divisor: number) => (balance > 0 && divisor > 0 ? balance / divisor : 0);
  return {
    table,
    tableLabel: TABLE_LABEL[table],
    age,
    beneficiary,
    expectancy: years,
    rmd: pay(years),
    amortization: pay(amortizationFactor),
    annuitization: pay(annuityFactor),
    amortizationFactor,
    annuityFactor,
    jointAnnuity,
  };
}

/** Yearly payment under fixed annuitization on a single life. */
export function seppPayment(balance: number, age: number, interest: number): number {
  if (!(balance > 0)) return 0;
  return balance / seppImmediateAnnuityFactor(age, interest);
}

function walk(
  balance: number,
  years: number,
  growth: number,
  age: number,
  due: (opening: number, yearIndex: number) => number,
): SeppYear[] {
  let b = Math.max(0, balance);
  const out: SeppYear[] = [];
  for (let i = 0; i < years; i++) {
    const paid = Math.min(Math.max(0, due(b, i)), b);
    b = Math.max(0, (b - paid) * (1 + growth));
    out.push({ n: i + 1, age: age + i, paid, closing: b });
  }
  return out;
}

/** Balance over the payment years: a fixed payment at the start of each year, then growth. */
export function seppPath(
  balance: number,
  payment: number,
  years: number,
  growth: number,
  age: number,
): SeppYear[] {
  return walk(balance, years, growth, age, () => payment);
}

function yearsPhrase(span: number): string {
  if (Number.isInteger(span)) return `${span} ${span === 1 ? "year" : "years"}`;
  const whole = Math.floor(span);
  if (Math.abs(span - whole - 0.5) < 1e-9) return `${whole}½ years`;
  return `${span} years`;
}

export async function runSepp(v: Values): Promise<ViewModel> {
  const balance = num(v, "balance");
  const years = num(v, "years");
  const g = rate(v, "growth");
  const interest = rate(v, "interest");
  const first = seppFirstYear(v);
  const m = (x: number) => money(x, CUR);
  const table = first.table;
  const beneficiary = first.beneficiary;

  const rmdPath = walk(balance, years, g, first.age, (opening, i) => {
    const divisor = expectancy(table, first.age + i, beneficiary + i);
    return divisor > 0 ? opening / divisor : 0;
  });
  const amortizationPath = seppPath(balance, first.amortization, years, g, first.age);
  const annuitizationPath = seppPath(balance, first.annuitization, years, g, first.age);
  const endRmd = rmdPath[rmdPath.length - 1]!;
  const short = (path: SeppYear[], full: number) => path.find((y) => y.paid < full - 1e-6);

  const who =
    table === "joint"
      ? `age ${first.age} with a beneficiary aged ${beneficiary} on the Joint and Last Survivor table`
      : `age ${first.age} on the ${first.tableLabel} table`;
  const headline =
    balance <= 0
      ? "With no balance there is no payment."
      : `From ${m(balance)} at ${who}, the first year’s payment is ${m(first.rmd)} under the required minimum distribution method, ${m(first.amortization)} under fixed amortization and ${m(first.annuitization)} under fixed annuitization.`;

  const warnings: string[] = [];
  if (balance > 0 && interest > 0.05) {
    warnings.push(
      `${pctInput(interest * 100)} is above 5%. Notice 2022-6 allows a rate that high only when 120% of the federal mid-term rate, for one of the two months before the first payment, is at least that high.`,
    );
  }
  const minimum = commitmentYears(first.age);
  if (balance > 0 && years + 1e-9 < minimum) {
    warnings.push(
      `At age ${first.age}, the later of five years and age 59½ is ${yearsPhrase(minimum)}. Changing the series before then brings the ${Math.round(SEPP_PENALTY_RATE * 100)}% additional tax back on the payments in the year of the change and on the earlier payments, with interest. The exact date depends on your birthday and the date of the first payment.`,
    );
  }
  const amortShort = short(amortizationPath, first.amortization);
  const annuitShort = short(annuitizationPath, first.annuitization);
  if (amortShort || annuitShort) {
    const bits = [
      amortShort
        ? `the full fixed amortization amount in year ${amortShort.n} (age ${amortShort.age})`
        : "",
      annuitShort
        ? `the full fixed annuitization amount in year ${annuitShort.n} (age ${annuitShort.age})`
        : "",
    ].filter(Boolean);
    warnings.push(
      `At ${pctInput(g * 100)} growth the account cannot pay ${bits.join(" or ")}. Running the account out is not itself a modification.`,
    );
  }

  const chart: ChartSpec = {
    id: "sepp-balance",
    kind: "line",
    title: "Account balance under each method",
    summary:
      balance > 0
        ? `Each year’s payment comes out at the start of the year, then the rest grows at ${pctInput(g * 100)}. The required minimum distribution payment is worked out again every year. After ${years} ${years === 1 ? "year" : "years"} the balances are ${m(endRmd.closing)} (required minimum distribution), ${m(amortizationPath[amortizationPath.length - 1]!.closing)} (fixed amortization) and ${m(annuitizationPath[annuitizationPath.length - 1]!.closing)} (fixed annuitization).`
        : "There is no balance to show.",
    xLabel: "Age",
    yLabel: "Dollars",
    x: [first.age, ...rmdPath.map((y) => y.age + 1)],
    series: [
      {
        label: "Required minimum distribution",
        values: [balance, ...rmdPath.map((y) => y.closing)],
        tone: 1,
        style: "solid",
      },
      {
        label: "Fixed amortization",
        values: [balance, ...amortizationPath.map((y) => y.closing)],
        tone: 2,
        style: "dashed",
      },
      {
        label: "Fixed annuitization",
        values: [balance, ...annuitizationPath.map((y) => y.closing)],
        tone: 3,
        style: "dotted",
      },
    ],
    currency: CUR,
    table: {
      caption: "Payment each year under the three methods",
      columns: [
        "Year",
        "Age",
        "Required minimum distribution",
        "Fixed amortization",
        "Fixed annuitization",
      ],
      rows: rmdPath.map((y, i) => [
        String(y.n),
        String(y.age),
        m(y.paid),
        m(amortizationPath[i]!.paid),
        m(annuitizationPath[i]!.paid),
      ]),
    },
  };

  return {
    tool: "sepp-72t",
    headline,
    announce: `Required minimum distribution ${m(first.rmd)}. Fixed amortization ${m(first.amortization)}. Fixed annuitization ${m(first.annuitization)}.`,
    figures: [
      {
        label: "Required minimum distribution",
        value: m(first.rmd),
        detail: `Year 1, life expectancy ${first.expectancy.toFixed(1)}`,
      },
      {
        label: "Fixed amortization",
        value: m(first.amortization),
        detail: "The same number of dollars every year",
      },
      {
        label: "Fixed annuitization",
        value: m(first.annuitization),
        detail: first.jointAnnuity
          ? "Joint lives; the same every year"
          : "The owner’s life only; the same every year",
      },
    ],
    table: {
      caption: "The three IRS methods in the first year",
      columns: ["Method", "Divisor", "Yearly payment", "Monthly payment"],
      rows: [
        [
          "Required minimum distribution",
          first.expectancy.toFixed(1),
          m(first.rmd),
          m(first.rmd / 12),
        ],
        [
          "Fixed amortization",
          first.amortizationFactor.toFixed(4),
          m(first.amortization),
          m(first.amortization / 12),
        ],
        [
          "Fixed annuitization",
          first.annuityFactor.toFixed(4),
          m(first.annuitization),
          m(first.annuitization / 12),
        ],
      ],
    },
    charts: [chart],
    method: [
      `${first.tableLabel} life expectancy at age ${first.age}${table === "joint" ? ` and ${beneficiary}` : ""} is ${first.expectancy.toFixed(1)}. The required minimum distribution method divides that year’s balance by that year’s expectancy, and doing so again each year is not a modification while the same table is used. Fixed amortization uses the first year’s expectancy only.`,
      `Fixed annuitization divides by the present value of $1 a year, paid at the end of each year of life, from the mortality rates in 26 CFR 1.401(a)(9)-9(e) at ${pctInput(interest * 100)}. ${first.jointAnnuity ? "Both lives are used, because the joint table is selected: payments continue until the second death, our reading of the notice’s “joint lives”." : "Only your life is used, because the joint table is not selected."}`,
      "Either fixed payment, once set, stays the same number of dollars. Switching once from either fixed method to the required minimum distribution method is not a modification. After that switch, leaving the required minimum distribution method is.",
      `The chart takes the annual payment at the start of each year, then grows the rest at ${pctInput(g * 100)}. Splitting the annual amount into instalments does not change it. Growth is before inflation because the fixed payments do not rise with prices.`,
      `Changing the series before the later of five years and age 59½, other than for death, disability or a distribution under section 72(t)(10), brings the ${Math.round(SEPP_PENALTY_RATE * 100)}% additional tax back on the year of the change and on the earlier payments, with interest. A rate above 5% is flagged. The monthly federal mid-term rates are not stored here, and no income tax is worked out.`,
    ],
    warnings,
  };
}
