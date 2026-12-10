/**
 * Loan payments the projection makes on its own: mortgages and loans on property, and standalone
 * debts from Current finances. The plan editor lists them, read-only, under Spending so its yearly
 * figure shows everything that goes out, not only the expenses typed into the plan.
 */
import type {
  CurrentFinances,
  FxRate,
  Plan,
  ProjectionResult,
  RealAssetType,
} from "@glideworth/core";
import { toBase } from "../../../lib/fx-math";
import { monthsToPayoff } from "./finance-math";
import { DEBT_TYPES_LABEL } from "./labels";
import { resolveRef, type TimeContext } from "./resolve";

/** When the payments stop: a month, or never at this payment. Null when it cannot be told. */
export type LoanEnd = { kind: "month"; month: number } | { kind: "never" } | null;

export interface LoanPaymentRow {
  /** The asset or debt the loan belongs to (where it is edited). */
  itemId: string;
  source: "asset" | "debt";
  /** "Home mortgage", "Car loan", or the debt's own name. */
  name: string;
  /** "Mortgage", "Credit card", ... */
  kindLabel: string;
  /** Scheduled monthly payment, in `currency` (undefined = the household's). */
  monthly: number;
  currency: string | undefined;
  /** The plan leaves this item out (Plan editor → Property & debts). */
  excluded: boolean;
  /** First payment month when it is after the plan starts (a student loan repaid later). */
  startsAt: number | null;
  /** Paid at the plan start: counted in the "a year today" figure. */
  payingNow: boolean;
  end: LoanEnd;
  /** A year of payments in the household currency; null when no exchange rate converts it. */
  yearlyInBase: number | null;
}

const PROPERTY: ReadonlySet<RealAssetType> = new Set<RealAssetType>([
  "house",
  "rental-property",
  "commercial-property",
  "land",
  "building",
]);

/** Below this the balance counts as repaid (rounding in the projection). */
const CLEARED = 0.5;

/** The finances a plan starts from: its fixed snapshot, or the live Current finances. */
export function planFinances(plan: Plan, live: CurrentFinances): CurrentFinances {
  return plan.startingConditions.kind === "snapshot" ? plan.startingConditions.finances : live;
}

/** The first projected month the balance is cleared (repaid, or the property sold). */
function projectedPayoff(
  result: ProjectionResult | null,
  closing: (p: ProjectionResult["periods"][number]) => number | undefined,
): number | null {
  if (!result) return null;
  for (const p of result.periods) {
    const b = closing(p);
    if (b !== undefined && b <= CLEARED) {
      const [y, m] = p.startMonth.split("-").map(Number);
      return y! * 12 + (m! - 1) + p.months - 1;
    }
  }
  return null;
}

/**
 * When payments stop. The live projection's payoff comes first (it sees overpayments, sales and
 * write-offs); then a fixed term end; then the loan's own schedule from today.
 */
function loanEnd(opts: {
  balance: number;
  apr: number;
  compounding: "daily" | "monthly" | "annually";
  monthly: number;
  from: number;
  projected: number | null;
  termEnd: number | null;
  paymentsEnd: number | null;
}): LoanEnd {
  const stop = (m: number): LoanEnd => ({
    kind: "month",
    month: opts.paymentsEnd !== null ? Math.min(m, opts.paymentsEnd) : m,
  });
  if (opts.projected !== null) return stop(opts.projected);
  if (opts.termEnd !== null) return stop(opts.termEnd);
  const months = monthsToPayoff(opts.balance, opts.apr, opts.monthly, opts.compounding);
  if (months !== null) return stop(opts.from + months);
  return opts.paymentsEnd !== null ? stop(opts.paymentsEnd) : { kind: "never" };
}

export function loanPaymentRows(opts: {
  plan: Plan;
  finances: CurrentFinances;
  base: string;
  rates: readonly FxRate[];
  tctx: TimeContext;
  /** The live projection of this plan, when there is one. */
  result: ProjectionResult | null;
}): LoanPaymentRow[] {
  const { plan, finances, base, rates, tctx } = opts;
  const result = opts.result && opts.result.meta.planId === plan.id ? opts.result : null;
  const excluded = new Set(plan.excludedIds);
  const yearly = (monthly: number, currency: string | undefined) =>
    toBase(monthly * 12, currency, base, rates);
  const rows: LoanPaymentRow[] = [];

  for (const a of finances.realAssets) {
    const loan = a.loan;
    if (a.archived || !loan || loan.balance <= 0) continue;
    const monthly = loan.monthlyPayment.value;
    const projected = projectedPayoff(result, (p) => {
      const r = p.realAssets.find((x) => x.assetId === a.id);
      return r ? (r.loanBalanceOriginal ?? r.loanBalance) : undefined;
    });
    const out = excluded.has(a.id);
    rows.push({
      itemId: a.id,
      source: "asset",
      name: `${a.name} ${PROPERTY.has(a.type) ? "mortgage" : "loan"}`,
      kindLabel: PROPERTY.has(a.type) ? "Mortgage" : "Loan",
      monthly,
      currency: a.currency,
      excluded: out,
      startsAt: null,
      payingNow: !out && monthly > 0,
      end: loanEnd({
        balance: loan.balance,
        apr: loan.interest.apr,
        compounding: loan.interest.compounding,
        monthly,
        from: tctx.start,
        projected: out ? null : projected,
        termEnd: loan.termEnd ? resolveRef(loan.termEnd, tctx) : null,
        paymentsEnd: null,
      }),
      yearlyInBase: yearly(monthly, a.currency),
    });
  }

  for (const d of finances.debts) {
    if (d.archived || d.balance <= 0) continue;
    const b = { ...d.behaviour, ...(plan.debtSettings[d.id] ?? {}) };
    const monthly = (b.monthlyPaymentOverride ?? d.monthlyPayment).value;
    const start = resolveRef(b.paymentsStart, tctx);
    const end = b.paymentsEnd ? resolveRef(b.paymentsEnd, tctx) : null;
    const forgiven = b.forgiveness ? resolveRef(b.forgiveness.at, tctx) : null;
    const out = excluded.has(d.id);
    const startsLater = start === null || start > tctx.start;
    const projected = projectedPayoff(result, (p) => {
      const r = p.debts.find((x) => x.debtId === d.id);
      return r ? (r.closingOriginal ?? r.closing) : undefined;
    });
    rows.push({
      itemId: d.id,
      source: "debt",
      name: d.name,
      kindLabel: DEBT_TYPES_LABEL[d.type] ?? "Loan",
      monthly,
      currency: d.currency,
      excluded: out,
      startsAt: startsLater ? start : null,
      payingNow: !out && monthly > 0 && !startsLater && (end === null || end > tctx.start),
      end: loanEnd({
        balance: d.balance,
        apr: d.interest.apr,
        compounding: d.interest.compounding,
        monthly,
        from: startsLater && start !== null ? start : tctx.start,
        projected: out ? null : projected,
        termEnd: forgiven,
        paymentsEnd: end,
      }),
      yearlyInBase: yearly(monthly, d.currency),
    });
  }
  return rows;
}

/** A year of the loan payments made at the plan start, in the household currency. */
export function loanPaymentsNow(rows: readonly LoanPaymentRow[]): number {
  return rows.reduce((s, r) => s + (r.payingNow ? (r.yearlyInBase ?? 0) : 0), 0);
}
