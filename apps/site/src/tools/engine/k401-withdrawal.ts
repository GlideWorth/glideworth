/**
 * 401(k) withdrawal calculator: what a one-off withdrawal from a traditional 401(k) costs in US federal
 * tax, what the plan withholds, and what you keep; or, the other way round, how much to take out to
 * end up with a sum in hand.
 *
 * Engine use: the federal income tax the withdrawal adds is the engine's US federal plug-in
 * (`usFederalJurisdiction`) through core's `incrementalTax`, on top of the other income entered (see
 * us-tax.ts for the shared choices: federal only, no IRMAA, the year's published table). The 59½ age
 * and the 10% rate are read from core (`US_FIXED`, cited there). The rule of 55 is the exception the
 * rule-of-55 check explains (its sources are in rule-of-55.ts). The withholding rate is not in core and
 * carries its official sources here, read on 2026-12-09:
 *
 * - 26 U.S.C. 3405(c), United States Code 2024 edition (govinfo): (c)(1)(B) for an eligible rollover
 *   distribution "the payor of such distribution shall withhold from such distribution an amount equal
 *   to 20 percent of such distribution"; (c)(2) not when the distributee elects under 401(a)(31)(A)
 *   to have it paid directly to an eligible retirement plan (a direct rollover):
 *   https://www.govinfo.gov/content/pkg/USCODE-2024-title26/html/USCODE-2024-title26-subtitleC-chap24-sec3405.htm
 * - IRS Publication 575 (2025), Pension and Annuity Income: "Rollovers", "Withholding requirements"
 *   ("the payer must withhold 20% of it") and its example ("You receive an eligible rollover
 *   distribution of $10,000 ... The payer withholds $2,000, so you actually receive $8,000"), which
 *   the tests reproduce; "Tax on Early Distributions" (10% before age 59½):
 *   https://www.irs.gov/publications/p575
 * - IRS Topic no. 413, Rollovers from retirement plans, "Withholding" (last reviewed 8 October 2026):
 *   https://www.irs.gov/taxtopics/tc413
 *
 * What the calculator leaves out, stated on the page: state and local tax; Roth 401(k) money; after-tax
 * contributions (basis); hardship withdrawals, required minimum distributions and periodic payments,
 * which are not eligible rollover distributions and are withheld under other rules; exceptions to the
 * 10% other than the rule of 55; and the credit the withholding gives against tax on other income.
 */
import { type FilingStatus, US_FIXED } from "@glideworth/core";
import { money, pct } from "../format";
import { num, str } from "../state";
import type { ChartSpec, Table, Values, ViewModel } from "../types";
import { extraTax, FILING_LABELS, sourceNotes, usTaxInput } from "./us-tax";

const m = (x: number) => money(x, "USD");

/** The date the withholding sources above were read. */
export const READ_ON = "9 December 2026";
/** 26 U.S.C. 3405(c)(1)(B): 20 percent of an eligible rollover distribution paid to you. */
export const WITHHOLDING_RATE = 0.2;
/** 26 U.S.C. 72(t)(2)(A)(i), as core holds it. */
export const ACCESS_AGE = US_FIXED.retirementAccessAge;
/** 26 U.S.C. 72(t)(1), as core holds it. */
export const PENALTY_RATE = US_FIXED.earlyWithdrawalPenalty;

export const SOURCES = {
  usc3405:
    "https://www.govinfo.gov/content/pkg/USCODE-2024-title26/html/USCODE-2024-title26-subtitleC-chap24-sec3405.htm",
  topic413: "https://www.irs.gov/taxtopics/tc413",
  pub575: "https://www.irs.gov/publications/p575",
} as const;

/** "59.5" → "59½". */
export const accessLabel = String(ACCESS_AGE).replace(".5", "½");

/** Whether the 10% applies: 59½ or older, under 59½, or under 59½ but within the rule of 55. */
export type Access = "over" | "under" | "rule55";
export type Mode = "gross" | "net";

export interface K401Inputs {
  year: number;
  status: FilingStatus;
  ages: number[];
  access: Access;
  mode: Mode;
  /** Gross withdrawal (mode 'gross') or the sum wanted in hand after all federal tax (mode 'net'). */
  amount: number;
  /** Other ordinary income in the year: wages, pension, interest. */
  other: number;
}

export function readInputs(v: Values): K401Inputs {
  const status = str(v, "status") as FilingStatus;
  return {
    year: Number(str(v, "year")),
    status,
    ages: status === "married-joint" ? [num(v, "age"), num(v, "age2")] : [num(v, "age")],
    access: str(v, "access") as Access,
    mode: str(v, "mode") as Mode,
    amount: num(v, "amount"),
    other: num(v, "other"),
  };
}

export interface K401Result {
  gross: number;
  incomeTax: number;
  penalty: number;
  withheld: number;
  /** Tax and penalty the withdrawal adds, less what the plan withheld: positive is owed at filing. */
  dueAtFiling: number;
  /** Gross less income tax and the additional tax: what the withdrawal is worth after federal tax. */
  keep: number;
  /** Paid to you on the day: gross less the 20% withheld. */
  cheque: number;
}

/** The figures for one gross withdrawal, from the federal plug-in. */
export function costOf(i: K401Inputs, gross: number, access: Access = i.access): K401Result {
  const base = usTaxInput({
    year: i.year,
    status: i.status,
    ages: i.ages,
    income: [{ id: "other", character: "pension", amount: i.other }],
  });
  const incomeTax = Math.max(0, extraTax(base, gross));
  const penalty = access === "under" ? PENALTY_RATE * gross : 0;
  const withheld = WITHHOLDING_RATE * gross;
  return {
    gross,
    incomeTax,
    penalty,
    withheld,
    dueAtFiling: incomeTax + penalty - withheld,
    keep: gross - incomeTax - penalty,
    cheque: gross - withheld,
  };
}

/** The gross withdrawal that leaves `want` after federal income tax and the additional tax. */
export function grossFor(i: K401Inputs, want: number): number {
  if (want <= 0) return 0;
  let lo = want;
  let hi = want * 2;
  while (costOf(i, hi).keep < want) hi *= 2;
  for (let k = 0; k < 60 && hi - lo > 0.005; k++) {
    const mid = (lo + hi) / 2;
    if (costOf(i, mid).keep < want) lo = mid;
    else hi = mid;
  }
  return Math.round(hi * 100) / 100;
}

export function k401Withdrawal(v: Values) {
  const i = readInputs(v);
  const gross = i.mode === "net" ? grossFor(i, i.amount) : i.amount;
  const r = costOf(i, gross);
  const other: Access = i.access === "under" ? "over" : "under";
  const alt = costOf(i, gross, other);
  return { inputs: i, r, alt, altAccess: other };
}

const STEPS = 20;

export async function runK401Withdrawal(v: Values): Promise<ViewModel> {
  const { inputs: i, r, alt } = k401Withdrawal(v);
  const status = FILING_LABELS[i.status];
  const under = i.access === "under";
  const lost = r.incomeTax + r.penalty;
  const share = r.gross > 0 ? lost / r.gross : 0;

  const top = Math.max(100_000, Math.ceil((r.gross * 2) / 10_000) * 10_000);
  const sizes = Array.from({ length: STEPS }, (_, k) => ((k + 1) * top) / STEPS);
  const curve = sizes.map((g) => costOf(i, g));
  const chart: ChartSpec = {
    id: "k401-withdrawal-share",
    kind: "line",
    title: "Share of the withdrawal lost to federal tax, by size",
    summary: `With ${m(i.other)} of other income, a withdrawal of ${m(sizes[0]!)} loses ${pct(curve[0]!.incomeTax / sizes[0]! + (under ? PENALTY_RATE : 0))} to federal tax${under ? " and the 10%" : ""}; one of ${m(top)} loses ${pct((curve[STEPS - 1]!.incomeTax + curve[STEPS - 1]!.penalty) / top)}. Larger withdrawals reach higher brackets.`,
    xLabel: "Withdrawal (thousands of dollars)",
    yLabel: "Share lost to tax",
    yUnit: "percent",
    x: sizes.map((g) => g / 1000),
    series: [
      {
        label: "Federal income tax",
        values: curve.map((c, k) => c.incomeTax / sizes[k]!),
        tone: 1,
        style: "solid",
      },
      ...(under
        ? [
            {
              label: "Income tax and the 10% additional tax",
              values: curve.map((c, k) => (c.incomeTax + c.penalty) / sizes[k]!),
              tone: 2 as const,
              style: "dashed" as const,
            },
          ]
        : []),
    ],
    hLines: [{ y: WITHHOLDING_RATE, label: "20% withheld by the plan" }],
    currency: "USD",
    table: {
      caption: "Federal tax on withdrawals of different sizes",
      columns: ["Withdrawal", "Income tax", "10% additional tax", "You keep", "Lost to tax"],
      rows: curve.map((c) => [
        m(c.gross),
        m(c.incomeTax),
        m(c.penalty),
        m(c.keep),
        pct((c.incomeTax + c.penalty) / c.gross),
      ]),
    },
  };

  const table: Table = {
    caption: `Your withdrawal, ${i.year}, ${status.toLowerCase()}`,
    columns: ["", "Amount"],
    rows: [
      ["Withdrawal from the 401(k)", m(r.gross)],
      ["Withheld by the plan (20%)", m(-r.withheld)],
      ["Paid to you on the day", m(r.cheque)],
      ["Federal income tax the withdrawal adds", m(r.incomeTax)],
      [`Additional tax on early distributions (${pct(PENALTY_RATE, 0)})`, m(r.penalty)],
      [
        r.dueAtFiling >= 0
          ? "Still to pay when you file (tax less withholding)"
          : "Back when you file (withholding less tax)",
        m(Math.abs(r.dueAtFiling)),
      ],
      ["You keep after federal tax", m(r.keep)],
    ],
  };

  const altLabel =
    i.access === "under"
      ? `At ${accessLabel} or older, or under the rule of 55, the same withdrawal would keep ${m(alt.keep)}: ${m(alt.keep - r.keep)} more.`
      : `Under ${accessLabel} without an exception, the same withdrawal would keep ${m(alt.keep)}: the 10% would cost ${m(alt.penalty)}.`;

  const headline =
    r.gross <= 0
      ? "Enter an amount to see the tax on it."
      : i.mode === "net"
        ? `To have ${m(i.amount)} after federal tax, take out ${m(r.gross)}. ${m(lost)} of it goes in tax${under ? `, ${m(r.penalty)} of that the 10% additional tax` : ""}.`
        : `Of ${m(r.gross)} taken out, you keep ${m(r.keep)} after federal tax: ${m(r.incomeTax)} of income tax${under ? ` and ${m(r.penalty)} of additional tax for taking it before ${accessLabel}` : ""}, ${pct(share)} in all.`;

  const warnings: string[] = [];
  if (r.dueAtFiling > 0.5)
    warnings.push(
      `The 20% the plan withholds is ${m(r.dueAtFiling)} less than the federal tax this withdrawal adds, so expect to pay that when you file, or raise your withholding or estimated payments.`,
    );
  if (under)
    warnings.push(
      `Before ${accessLabel}, the 10% may not apply if you left this employer in or after the year you turned 55 (the rule of 55) or another exception fits. Check with the rule of 55 page.`,
    );

  return {
    tool: "k401-withdrawal",
    headline,
    announce: `You keep ${m(r.keep)} of ${m(r.gross)}.`,
    figures: [
      {
        label: i.mode === "net" ? "Take out" : "You keep",
        value: m(i.mode === "net" ? r.gross : r.keep),
        detail:
          i.mode === "net" ? `To keep ${m(i.amount)} after tax` : `Of ${m(r.gross)} taken out`,
      },
      {
        label: "Federal income tax",
        value: m(r.incomeTax),
        detail: `On top of ${m(i.other)} of other income`,
      },
      {
        label: "10% additional tax",
        value: m(r.penalty),
        detail: under ? `Taken before ${accessLabel}` : "Does not apply",
      },
      {
        label: "Withheld by the plan",
        value: m(r.withheld),
        detail: `20%; you receive ${m(r.cheque)}`,
      },
      {
        label: r.dueAtFiling >= 0 ? "Still to pay at filing" : "Back at filing",
        value: m(Math.abs(r.dueAtFiling)),
        detail: "Tax added less withholding",
      },
    ],
    table,
    charts: [chart],
    method: [
      `The federal income tax the withdrawal adds is the engine’s US federal tax model (usFederalJurisdiction) for ${i.year}, filing ${status.toLowerCase()}: the tax with the withdrawal less the tax without it, on top of ${m(i.other)} of other ordinary income. The standard deduction, its additions for age and the senior deduction apply where they fit.`,
      `Figures from: ${sourceNotes(i.year).join("; ")}.`,
      `The 10% additional tax on distributions before ${accessLabel}: 26 U.S.C. 72(t)(1). The rule of 55: 72(t)(2)(A)(v), for a workplace plan of the employer you left in or after the year you turned 55.`,
      `Withholding of 20% on an eligible rollover distribution paid to you: 26 U.S.C. 3405(c)(1)(B) and IRS Publication 575, “Rollovers” (read ${READ_ON}). A direct rollover has none (3405(c)(2)).`,
      `${altLabel}`,
      "Federal tax only: no state or local tax. A traditional, pre-tax 401(k) with no after-tax contributions. Hardship withdrawals, required minimum distributions and periodic payments are withheld under other rules.",
    ],
    warnings,
  };
}
