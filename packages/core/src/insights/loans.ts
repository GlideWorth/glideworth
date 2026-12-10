/**
 * Loans the projection never pays off: a debt, or a loan on a property or other asset, that owes more
 * at the end of the plan than it does today. This happens when the monthly payment is lower than the
 * interest the loan charges, so the balance grows every month. Read from the projection, so it
 * reflects what the engine really did (payment start and end dates, plan overrides, forgiveness, a
 * term end that pays the balance off, sale of the asset).
 *
 * The audit turns each one into a finding, and the web app's verdict adds a note for it.
 */
import { type ProjectionResult, type SimulationInput, toBasis } from "../engine/types.js";

export interface UnpaidLoan {
  /** The debt's id, or the asset's id for a loan on an asset. */
  id: string;
  kind: "debt" | "asset-loan";
  /** The debt's name, or the asset's name for a loan on an asset. */
  name: string;
  /** Currency of the balances: the item's own (the household's when the item has none). */
  currency: string;
  /** Balance today, in the item's currency. */
  startBalance: number;
  /** Balance at the end of the plan, in the item's currency (future money). */
  endBalance: number;
  /** `endBalance` in today's money (deflated by the plan's inflation). */
  endBalanceReal: number;
  /** Calendar year of the plan's last period. */
  endYear: number;
  /** Index of the plan's last period. */
  periodIndex: number;
}

/**
 * The amount by which a balance must grow to count: one unit of currency or 0.1%, whichever is more,
 * so rounding never flags a loan whose balance only holds steady (an interest-only loan).
 */
const grew = (start: number, end: number) => end > start + Math.max(1, start * 0.001);

/** Loans in the projection whose balance at the end of the plan is higher than today's. */
export function unpaidLoans(input: SimulationInput, result: ProjectionResult): UnpaidLoan[] {
  const last = result.periods.at(-1);
  if (!last) return [];
  const sc = input.plan.startingConditions;
  const fin = sc.kind === "snapshot" ? sc.finances : input.finances;
  const base = input.household.currency;
  const out: UnpaidLoan[] = [];
  const add = (
    x: Omit<UnpaidLoan, "endBalanceReal" | "endYear" | "periodIndex" | "currency"> & {
      currency: string | undefined;
    },
  ) => {
    if (!grew(x.startBalance, x.endBalance)) return;
    out.push({
      ...x,
      currency: x.currency ?? base,
      endBalanceReal: toBasis(x.endBalance, last, "real"),
      endYear: last.year,
      periodIndex: last.index,
    });
  };
  for (const d of last.debts) {
    const def = fin.debts.find((x) => x.id === d.debtId);
    if (!def) continue;
    add({
      id: def.id,
      kind: "debt",
      name: def.name,
      currency: def.currency,
      startBalance: def.balance,
      endBalance: d.closingOriginal ?? d.closing,
    });
  }
  for (const a of last.realAssets) {
    const def = fin.realAssets.find((x) => x.id === a.assetId);
    if (!def?.loan || !a.owned) continue;
    add({
      id: def.id,
      kind: "asset-loan",
      name: def.name,
      currency: def.currency,
      startBalance: def.loan.balance,
      endBalance: a.loanBalanceOriginal ?? a.loanBalance,
    });
  }
  return out;
}
