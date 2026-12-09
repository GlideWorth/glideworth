/**
 * Inherited IRA RMD calculator: the required minimum distribution for one year from an IRA inherited
 * from someone who died in 2020 or later, and the schedule to the end, for a non-spouse beneficiary.
 *
 * Two kinds of beneficiary:
 *  - designated (most adult beneficiaries, such as a grown-up child): the 10-year rule. The account
 *    must be empty by the end of the tenth year after the year of death. If the owner died on or after
 *    their required beginning date, an RMD is also due in each of years one to nine.
 *  - eligible designated, other than a spouse or a minor child (disabled, chronically ill, or not more
 *    than 10 years younger than the owner): RMDs over the beneficiary's life expectancy.
 *
 * Divisors come from core's IRS Single Life Table (`irsSingleLifeExpectancy`, 26 CFR
 * 1.401(a)(9)-9(b), cited in core), not the engine's smooth approximation of it: the beneficiary's
 * factor at their age in the year after the death, less one for each later year; when the owner had
 * reached their required beginning date, the longer of that and the owner's remaining life expectancy
 * (factor at the owner's age in the year of death, less one for each later year). The owner's start
 * age is core's `usRmdStartAge` (SECURE 2.0, cited in core). The rules below are not in core; every
 * source was read on 9 December 2026:
 *
 * - 26 U.S.C. 401(a)(9), 2024 edition (govinfo, SOURCES.usc401): (C)(i) the required beginning date
 *   is "April 1 of the calendar year following" the year the employee attains the applicable age
 *   (for an IRA the retirement prong does not apply, (C)(ii)(II)); (E)(ii) eligible designated
 *   beneficiaries, including "(V) an individual ... who is not more than 10 years younger than the
 *   employee"; (H)(i) the 10-year rule, which applies "whether or not distributions of the employee's
 *   interests have begun".
 * - Final regulations, T.D. 10001, 89 FR 58886 (19 July 2024), as published on govinfo
 *   (SOURCES.td10001), §1.401(a)(9)-5: (d)(1)(i) after a death on or after the required beginning
 *   date "the requirement to take an annual distribution ... continues to apply for every
 *   distribution calendar year until the employee's interest is fully distributed", also under the
 *   10-year rule; (d)(1)(ii) the applicable denominator is "the greater of" the designated
 *   beneficiary's and the employee's remaining life expectancy; (d)(3)(i) the Single Life Table;
 *   (d)(3)(ii) the employee's factor at their age in the calendar year of death, reduced by one for
 *   each later year; (d)(3)(iii) a non-spouse beneficiary's factor at their age in the year after the
 *   death, reduced by one for each later year; (e)(2) the entire interest by the end of "the calendar
 *   year that includes the tenth anniversary of the date of the employee's death". The yearly
 *   requirement in (d)(1) applies only after a death on or after the required beginning date. (The
 *   eCFR page could not be fetched; the regulation text was read in the Federal Register.)
 * - IRS Notice 2024-35 (SOURCES.notice202435): no excise tax for a "specified RMD" for 2024 where the
 *   owner "died in 2020, 2021, 2022, or 2023, and on or after" the required beginning date, extending
 *   Notices 2022-53 (2021, 2022) and 2023-54 (2023); the final regulations apply for "calendar years
 *   beginning on or after January 1, 2025".
 * - IRS Publication 590-B (2025), SOURCES.pub590b: "10-year rule": after a death before the required
 *   beginning date "no distribution is required for any year before the 10th year"; two worked
 *   examples the tests reproduce (a redetermined divisor of 27.6 = 31.6 − 4 for 2026; an applicable
 *   denominator of 29.8 at age 57).
 *
 * Not covered, stated on the page: a spouse beneficiary, a minor child, an estate, trust or charity,
 * deaths before 2020, an eligible beneficiary choosing the 10-year rule, several beneficiaries, and
 * Roth IRAs (an inherited Roth has no RMDs in years one to nine).
 */
import { irsSingleLifeExpectancy, usRmdStartAge } from "@glideworth/core";
import { money, pctInput } from "../format";
import { num, str } from "../state";
import type { ChartSpec, Values, ViewModel } from "../types";

const m = (x: number) => money(x, "USD");

/** The date the sources below were read. */
export const READ_ON = "9 December 2026";

export const SOURCES = {
  usc401:
    "https://www.govinfo.gov/content/pkg/USCODE-2024-title26/html/USCODE-2024-title26-subtitleA-chap1-subchapD-partI-subpartA-sec401.htm",
  td10001: "https://www.govinfo.gov/content/pkg/FR-2024-07-19/html/2024-14542.htm",
  notice202435: "https://www.irs.gov/pub/irs-drop/n-24-35.pdf",
  pub590b: "https://www.irs.gov/publications/p590b",
} as const;

/** 26 U.S.C. 401(a)(9)(H)(i): distributed by the end of the 10th calendar year after the year of death. */
export const TEN_YEARS = 10;
/** The 10-year rule applies to deaths after 31 December 2019 (SECURE Act §401(b)). */
export const FIRST_DEATH_YEAR = 2020;
/** Notice 2024-35: no excise tax for missed 10-year-rule annual RMDs in 2021 to 2024. */
export const WAIVED_THROUGH = 2024;

export type BeneficiaryType = "designated" | "eligible";

export interface InheritedInputs {
  died: number;
  ownerBorn: number;
  born: number;
  type: BeneficiaryType;
  year: number;
  balance: number;
  /** Yearly growth used only to project later years, as a fraction. */
  growth: number;
}

export function readInputs(v: Values): InheritedInputs {
  return {
    died: num(v, "died"),
    ownerBorn: num(v, "ownerBorn"),
    born: num(v, "born"),
    type: str(v, "type") as BeneficiaryType,
    year: num(v, "year"),
    balance: num(v, "balance"),
    growth: num(v, "growth") / 100,
  };
}

/** Calendar year in which the owner reached their RMD start age (the year their first RMD is for). */
export function ownerStartYear(ownerBorn: number): number {
  return ownerBorn + Math.ceil(usRmdStartAge(ownerBorn));
}

/**
 * Whether the owner died on or after their required beginning date, April 1 of the year after the
 * start-age year (26 U.S.C. 401(a)(9)(C)(i)). A death in that year itself is taken as on or after it;
 * the page says what changes if it was before April 1.
 */
export function diedAfterRbd(i: Pick<InheritedInputs, "died" | "ownerBorn">): boolean {
  return i.died >= ownerStartYear(i.ownerBorn) + 1;
}

export function rbdYearAmbiguous(i: Pick<InheritedInputs, "died" | "ownerBorn">): boolean {
  return i.died === ownerStartYear(i.ownerBorn) + 1;
}

/** Beneficiary's Single Life factor at their age in the year after the death, less one a year. */
export function beneficiaryLe(i: InheritedInputs, year: number): number {
  const first = i.died + 1;
  return irsSingleLifeExpectancy(Math.min(120, Math.max(0, first - i.born))) - (year - first);
}

/** Owner's Single Life factor at their age in the year of death, less one for each later year. */
export function ownerLe(i: InheritedInputs, year: number): number {
  return (
    irsSingleLifeExpectancy(Math.min(120, Math.max(0, i.died - i.ownerBorn))) - (year - i.died)
  );
}

export function divisorFor(i: InheritedInputs, year: number): number {
  const b = beneficiaryLe(i, year);
  return diedAfterRbd(i) ? Math.max(b, ownerLe(i, year)) : b;
}

/** Last year money can stay in the account under the 10-year rule. */
export const lastYear = (i: InheritedInputs) => i.died + TEN_YEARS;

export type RowKind = "rmd" | "none" | "waived" | "all";

export interface InheritedRow {
  year: number;
  age: number;
  divisor: number | null;
  prior: number;
  rmd: number;
  closing: number;
  kind: RowKind;
}

/** The RMD for one year from the balance at the end of the year before. */
export function rmdFor(
  i: InheritedInputs,
  year: number,
  prior: number,
): { rmd: number; divisor: number | null; kind: RowKind } {
  if (prior <= 0) return { rmd: 0, divisor: null, kind: "none" };
  const d = divisorFor(i, year);
  if (i.type === "designated") {
    if (year >= lastYear(i)) return { rmd: prior, divisor: null, kind: "all" };
    if (!diedAfterRbd(i)) return { rmd: 0, divisor: null, kind: "none" };
    if (d <= 1) return { rmd: prior, divisor: d, kind: "all" };
    if (year <= WAIVED_THROUGH) return { rmd: 0, divisor: d, kind: "waived" };
    return { rmd: prior / d, divisor: d, kind: "rmd" };
  }
  if (d <= 1) return { rmd: prior, divisor: d, kind: "all" };
  return { rmd: prior / d, divisor: d, kind: "rmd" };
}

const MAX_ROWS = 80;

/** This year's RMD and the projected schedule after it: RMD taken, the rest grows for a year. */
export function schedule(i: InheritedInputs): InheritedRow[] {
  const rows: InheritedRow[] = [];
  let prior = i.balance;
  for (let y = i.year; rows.length < MAX_ROWS; y++) {
    const r = rmdFor(i, y, prior);
    const closing = Math.max(0, prior - r.rmd) * (1 + i.growth);
    rows.push({
      year: y,
      age: y - i.born,
      divisor: r.divisor,
      prior,
      rmd: r.rmd,
      closing,
      kind: r.kind,
    });
    if (r.kind === "all" || closing <= 0.005) break;
    prior = closing;
  }
  return rows;
}

const fmtDiv = (d: number | null) => (d === null ? "–" : d.toFixed(1));

export async function runInheritedRmd(v: Values): Promise<ViewModel> {
  const i = readInputs(v);
  const rows = schedule(i);
  const now = rows[0]!;
  const after = diedAfterRbd(i);
  const ten = i.type === "designated";
  const end = rows[rows.length - 1]!;

  const headline =
    now.kind === "rmd"
      ? `Your ${i.year} RMD is ${m(now.rmd)}: ${m(i.balance)} divided by ${fmtDiv(now.divisor)}.${ten ? ` Whatever is left must be out by 31 December ${lastYear(i)}.` : ""}`
      : now.kind === "all"
        ? `In ${i.year} the whole ${m(i.balance)} must come out${ten ? `: it is the last year of the 10-year rule` : ": the life expectancy has run down to one year"}.`
        : now.kind === "waived"
          ? `No penalty applies if you skip the ${i.year} RMD: the IRS waived 10-year-rule annual RMDs through ${WAIVED_THROUGH}. From ${WAIVED_THROUGH + 1} they are due, and the account must be empty by 31 December ${lastYear(i)}.`
          : `No RMD is due in ${i.year}. ${after ? "" : "The owner died before their required beginning date, so there are no yearly RMDs: "}the account must be empty by 31 December ${lastYear(i)}.`;

  const chart: ChartSpec = {
    id: "inherited-rmd-schedule",
    kind: "bar",
    title: "Required distributions by year",
    summary: `At ${pctInput(i.growth * 100)}% growth a year, the RMDs from ${i.year} total ${m(rows.reduce((s, r) => s + r.rmd, 0))}${end.kind === "all" ? `, ending with ${m(end.rmd)} in ${end.year}` : ""}.`,
    xLabel: "Year",
    yLabel: "Required distribution",
    x: rows.map((r) => r.year),
    series: [
      { label: "Required distribution", values: rows.map((r) => r.rmd), tone: 1, style: "solid" },
    ],
    currency: "USD",
    table: {
      caption: "Required distributions, projected",
      columns: [
        "Year",
        "Your age",
        "Divisor",
        "Balance at the end of the year before",
        "RMD",
        "Balance at the end of the year",
      ],
      rows: rows.map((r) => [
        String(r.year),
        String(r.age),
        fmtDiv(r.divisor),
        m(r.prior),
        r.kind === "waived"
          ? `${m(0)} (waived)`
          : r.kind === "all"
            ? `${m(r.rmd)} (all)`
            : m(r.rmd),
        m(r.kind === "all" ? 0 : r.closing),
      ]),
    },
  };

  const warnings: string[] = [];
  if (rbdYearAmbiguous(i))
    warnings.push(
      `The owner died in ${i.died}, the year of their required beginning date (1 April). This assumes they died on or after 1 April. If they died before it, ${ten ? "there are no yearly RMDs in years one to nine" : "only your own life expectancy counts"}.`,
    );
  if (i.type === "eligible" && i.born - i.ownerBorn > TEN_YEARS)
    warnings.push(
      `You were born more than ${TEN_YEARS} years after the owner, so you are an eligible designated beneficiary only if you are disabled or chronically ill. Otherwise the 10-year rule applies.`,
    );

  return {
    tool: "inherited-rmd",
    headline,
    announce: `RMD for ${i.year}: ${m(now.rmd)}.`,
    figures: [
      {
        label: `RMD for ${i.year}`,
        value: m(now.rmd),
        detail: now.kind === "waived" ? "Waived for this year" : `From ${m(i.balance)}`,
      },
      {
        label: "Divisor",
        value: fmtDiv(now.divisor),
        detail:
          now.divisor === null
            ? "No life expectancy used"
            : after && ownerLe(i, i.year) > beneficiaryLe(i, i.year)
              ? "The owner’s remaining life expectancy"
              : "Your life expectancy",
      },
      {
        label: ten ? "Empty by" : "Rule",
        value: ten ? `31 Dec ${lastYear(i)}` : "Life expectancy",
        detail: ten ? "10-year rule" : "Eligible designated beneficiary",
      },
      {
        label: "Owner had started RMDs",
        value: after ? "Yes" : "No",
        detail: `Required beginning date 1 April ${ownerStartYear(i.ownerBorn) + 1}`,
      },
    ],
    table: chart.table,
    charts: [chart],
    method: [
      `Divisors from the IRS Single Life Table (26 CFR 1.401(a)(9)-9(b)): your factor at age ${i.died + 1 - i.born} in ${i.died + 1}, less one for each later year${after ? `, or the owner’s remaining life expectancy (factor at age ${i.died - i.ownerBorn} in ${i.died}, less one a year) if longer, because the owner died on or after their required beginning date` : ""} (Treas. Reg. §1.401(a)(9)-5(d), T.D. 10001).`,
      ten
        ? `10-year rule: everything out by the end of the tenth year after the year of death (26 U.S.C. 401(a)(9)(H)(i)); yearly RMDs in years one to nine when the owner had reached their required beginning date (Treas. Reg. §1.401(a)(9)-5(d)(1), T.D. 10001), with no excise tax for ${WAIVED_THROUGH} and earlier (IRS Notice 2024-35).`
        : "Eligible designated beneficiary (26 U.S.C. 401(a)(9)(E)(ii)): RMDs over life expectancy for as long as money remains.",
      `The owner’s RMD start age is ${String(usRmdStartAge(i.ownerBorn)).replace(".5", "½")} for someone born in ${i.ownerBorn} (SECURE 2.0, as core holds it); the required beginning date is 1 April of the year after they reach it (26 U.S.C. 401(a)(9)(C)). Sources read ${READ_ON}.`,
      `Later years assume ${pctInput(i.growth * 100)}% growth a year and that each RMD is taken in full. Tax on the distributions is not included.`,
    ],
    warnings,
  };
}
