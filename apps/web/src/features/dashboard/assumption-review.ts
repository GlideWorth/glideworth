import {
  ACCOUNT_TYPE_INFO,
  annualAssetFlows,
  type GlideworthDocument,
  type Plan,
  type UserPreferences,
} from "@glideworth/core";
import { householdMark } from "../../lib/household-mark";
import { US_FILING_LABELS, taxAssumption } from "../taxes/tax-assumption";
import { assumptionsMadeForYou, type AssumptionItem, type Formatters } from "./assumptions-made";

export type Receipt = NonNullable<UserPreferences["assumptionReviews"]>[number];
export const sourceLabel: Record<Receipt["source"], string> = {
  entered: "Your input",
  default: "Default",
  estimate: "Estimate",
  example: "Example",
  changed: "Changed",
  unknown: "Plan setting",
};
type Row = Omit<AssumptionItem, "id"> & {
  id: AssumptionItem["id"] | "tax" | "basis" | "asset" | "loan" | "debt";
};
export interface Review extends Row {
  receipt: Receipt;
}

// Matching is based on the model inputs. Formatting, rounding, masking and an unrelated plan edit
// must neither acknowledge a changed assumption nor bring back a reminder the person has kept.
function review(row: Row, doc: GlideworthDocument, plan: Plan, history: Receipt[]): Review {
  const intent = row.action.intent;
  const key = householdMark(
    { household: doc.household.id, plan: plan.id, section: row.id },
    intent,
  );
  const value = householdMark({ key }, row.inputs);
  const previous = history.find((item) => item.key === key);
  const receipt: Receipt =
    previous?.value === value
      ? previous
      : { key, value, source: previous ? "changed" : "unknown", reviewed: false };
  return { ...row, receipt };
}

export function updateReviews(history: Receipt[] = [], ...changes: Receipt[]): Receipt[] {
  const keys = new Set(changes.map((r) => r.key));
  return [...history.filter((r) => !keys.has(r.key)), ...changes].slice(-512);
}

export function reviewItems(
  doc: GlideworthDocument,
  plan: Plan,
  f: Formatters,
  history: Receipt[] = [],
): Review[] {
  const rows: Row[] = assumptionsMadeForYou(doc, plan, f);
  const tax = plan.tax;
  rows.push({
    id: "tax",
    title: "How taxes are estimated",
    text:
      taxAssumption(tax, f.percent) +
      ". " +
      (tax.mode === "flat"
        ? "Location-based brackets are off."
        : doc.household.location.country === "US" && tax.mode === "estimate"
          ? "US filing status is " +
            US_FILING_LABELS[tax.filingStatus] +
            ". Check that it fits your household."
          : "Check your filing status and the rules included."),
    inputs: [
      doc.household.location,
      tax.mode,
      tax.mode === "flat" ? tax.flat : tax.mode === "custom" ? tax.custom : tax.jurisdictions,
      tax.filingStatus,
    ],
    action: { label: "Review taxes", intent: { kind: "section", section: "taxes" } },
  });
  // A snapshot must never point a person at the live household to change a frozen amount.
  if (plan.startingConditions.kind === "live") {
    const active = (item: { archived: boolean; id: string }) =>
      !item.archived && !plan.excludedIds.includes(item.id);
    const money = (amount: number, currency?: string) =>
      currency && currency !== doc.household.currency
        ? (f.moneyIn?.(amount, currency) ?? `${currency} ${amount}`)
        : f.money(amount);
    for (const a of doc.finances.accounts.filter(active)) {
      const info = ACCOUNT_TYPE_INFO[a.type];
      if (!info.tracksCostBasis && !info.tracksContributionBasis) continue;
      const cost = info.tracksCostBasis;
      const amount = cost ? a.costBasis : a.contributionBasis;
      const title = cost ? "Purchase cost" : "Contribution basis";
      rows.push({
        id: "basis",
        title: f.hidden ? title : a.name + " · " + title,
        inputs: [
          a.type,
          a.currency ?? doc.household.currency,
          amount,
          amount === undefined && cost ? a.balance : null,
        ],
        text:
          amount === undefined
            ? cost
              ? "No purchase cost entered. The projection uses the opening balance."
              : "No contribution basis entered. The projection uses zero."
            : `${title} of ${money(amount, a.currency)}. Check this against your records before relying on withdrawal taxes.`,
        action: {
          label: "Check basis",
          intent: { kind: "open-finance-item", item: "account", id: a.id },
        },
      });
    }
    for (const asset of doc.finances.realAssets.filter(active)) {
      const behaviour = { ...asset.behaviour, ...plan.realAssetSettings[asset.id] };
      const { rent, ...costs } = annualAssetFlows({ ...asset, behaviour });
      const total = Object.values(costs).reduce((sum, v) => sum + v, 0);
      const action: Row["action"] = {
        label: "Check property or asset",
        intent: { kind: "open-finance-item", item: "asset", id: asset.id },
      };
      rows.push({
        id: "asset",
        title: f.hidden
          ? "Purchase and running costs"
          : asset.name + " · Purchase and running costs",
        action,
        inputs: [
          asset.currentValue,
          asset.currency ?? doc.household.currency,
          asset.purchasePrice,
          costs,
          rent,
        ],
        text:
          (asset.purchasePrice === undefined
            ? "Purchase price unknown. The model starts from current value."
            : `Purchase price ${money(asset.purchasePrice, asset.currency)}.`) +
          ` Running costs ${money(total, asset.currency)} a year before loan payments at today’s value.` +
          (rent ? ` Rent after vacancy ${money(rent, asset.currency)} a year.` : ""),
        note: plan.realAssetSettings[asset.id]
          ? "This plan has asset overrides. Review them in the plan editor."
          : "Check for costs already counted in spending.",
      });
      if (asset.loan) rows.push(loanRow(asset.loan, asset.name, asset.currency, "loan", action));
    }
    function loanRow(
      loan: {
        balance: number;
        interest: { apr: number };
        monthlyPayment: { value: number; basis: string };
      },
      name: string,
      currency: string | undefined,
      id: "loan" | "debt",
      action: Row["action"],
    ): Row {
      return {
        id,
        title: f.hidden ? "Repayments" : name + " · Repayments",
        action,
        inputs: [
          currency ?? doc.household.currency,
          loan.balance,
          loan.interest,
          loan.monthlyPayment,
        ],
        text: `${money(loan.balance, currency)} outstanding at ${f.percent(loan.interest.apr, 2)} APR. Monthly payment ${money(loan.monthlyPayment.value, currency)} in ${loan.monthlyPayment.basis === "real" ? "today’s" : "future"} money.`,
      };
    }
    for (const debt of doc.finances.debts.filter(active))
      rows.push(
        loanRow(debt, debt.name, debt.currency, "debt", {
          label: "Check repayments",
          intent: { kind: "open-finance-item", item: "debt", id: debt.id },
        }),
      );
  }
  return rows.map((row) => review(row, doc, plan, history));
}

// Capture origins at creation, never by matching a later balance to a preset.
const noDisplay: Formatters = { money: () => "", percent: () => "", moneyIn: () => "" };
export function setupReviews(
  doc: GlideworthDocument,
  entered: {
    retirement: boolean;
    length: boolean;
    partner: boolean;
    mix?: boolean;
    estimateHandoff?: boolean;
  },
): Receipt[] {
  return reviewItems(doc, doc.plans[0]!, noDisplay).map(({ id, action, receipt }) => {
    const intent = action.intent;
    const holding =
      intent.kind === "open-finance-item"
        ? doc.finances.accounts.find((x) => x.id === intent.id)
        : undefined;
    const chosen =
      id === "basis"
        ? !entered.estimateHandoff &&
          (holding?.costBasis !== undefined || holding?.contributionBasis !== undefined)
        : id === "shares"
          ? entered.mix
          : id === "length"
            ? entered.length
            : id === "retirement" &&
              (action.intent.kind === "open-item" && action.intent.item === "income"
                ? entered.partner
                : entered.retirement);
    const estimate =
      id === "basis" || id === "tax" || (id === "pension" && action.intent.kind === "open-item");
    return { ...receipt, source: chosen ? "entered" : estimate ? "estimate" : "default" };
  });
}

/** Current-finance additions affect live plans, never snapshots. */
export function newFinanceReviews(doc: GlideworthDocument, id: string): Receipt[] {
  return doc.plans
    .filter((p) => p.status === "active" && p.startingConditions.kind === "live")
    .flatMap((plan) =>
      reviewItems(doc, plan, noDisplay)
        .filter(
          ({ action }) => action.intent.kind === "open-finance-item" && action.intent.id === id,
        )
        .map(({ receipt }): Receipt => ({
          ...receipt,
          source: "default",
        })),
    );
}
