/** The engine side of the Spending metric (the definition itself is in metrics.ts). */
import type { EngineContext } from "./context.js";
import { loanPaymentSpendingShare, type SpendingDefinition } from "./metrics.js";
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
