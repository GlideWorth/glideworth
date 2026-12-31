/** The engine side of the Spending metric (the definition itself is in metrics.ts). */
import type { EngineContext, PeriodState } from "./context.js";
import {
  DEFAULT_SPENDING_DEFINITION,
  loanPaymentSpendingShare,
  type SpendingDefinition,
} from "./metrics.js";
import type { ExpenseLine } from "./types.js";

/**
 * Share of an expense line that counts as spending: 1, except a loan or debt payment under a
 * definition that leaves principal (or mortgages) out. Shared with the FI milestone's estimate.
 */
export function loanLineSpendingShare(
  ctx: EngineContext,
  e: Pick<ExpenseLine, "sourceKind" | "sourceId">,
  def: Pick<
    SpendingDefinition,
    "includeMortgage" | "includeMortgagePrincipal" | "includeConsumerDebtPrincipal"
  >,
): number {
  const id = e.sourceId.split(":")[1];
  if (e.sourceKind === "loan-payment") {
    const r = ctx.assets.find((x) => x.def.id === id);
    return loanPaymentSpendingShare(
      "loan-payment",
      def,
      r?.p.loanInterest ?? 0,
      r?.p.loanPayments ?? 0,
    );
  }
  if (e.sourceKind === "debt-payment") {
    const d = ctx.debts.find((x) => x.def.id === id);
    return loanPaymentSpendingShare("debt-payment", def, d?.p.interest ?? 0, d?.p.payments ?? 0);
  }
  return 1;
}

/**
 * The Spending metric (DEFAULT_SPENDING_DEFINITION in metrics.ts, or
 * SimulationOptions.spendingDefinition when given).
 */
export function spendingOf(
  ctx: EngineContext,
  ps: PeriodState,
  amount: "requested" | "funded",
): number {
  const def = ctx.options.spendingDefinition ?? DEFAULT_SPENDING_DEFINITION;
  let s = 0;
  for (const e of ps.expenseLines) {
    if (e.spendingType === "not-spending" || e[amount] <= 0) continue;
    s += e[amount] * loanLineSpendingShare(ctx, e, def);
  }
  if (def.includeTaxes) s += ps.taxes.total;
  return s;
}
