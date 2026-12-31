/**
 * Deterministic, evidence-backed narrative for one year, built from the period's own numbers
 * (totals, ledger, milestones, warnings). Every sentence cites figures from the result; when
 * insights.explainProjection is available its findings are shown alongside.
 */
import type { PeriodResult, ProjectionResult, ValueBasis } from "@glideworth/core";
import { fundingNote, periodDates } from "../../lib/liquidity";
import { formatWarning } from "../../lib/warning-text";
import { conv, type EntityIndex } from "./model";
import { saleMoneySaved, savedExceptSales, soldAssetNames } from "./sale-money";

export interface NarrativeLine {
  tone: "neutral" | "positive" | "negative" | "warning";
  text: string;
}

export function ledgerByKind(p: PeriodResult, kind: string) {
  const label = new Map(p.ledgerNodes.map((n) => [n.id, n]));
  return p.ledger
    .filter((e) => e.kind === kind && e.amount > 0.005)
    .map((e) => ({
      ...e,
      fromLabel: label.get(e.from)?.label ?? e.from,
      toLabel: label.get(e.to)?.label ?? e.to,
      fromRef: label.get(e.from)?.refId,
      toRef: label.get(e.to)?.refId,
    }));
}

export function yearNarrative(
  result: ProjectionResult,
  i: number,
  basis: ValueBasis,
  index: EntityIndex,
  money: (v: number, compact?: boolean) => string,
  pct: (v: number) => string,
  locale = "en",
): NarrativeLine[] {
  const p = result.periods[i];
  if (!p) return [];
  const prev = i > 0 ? result.periods[i - 1] : undefined;
  // Everything below except net worth is money that moved during the year (a flow).
  const m = (v: number) => money(conv(p, v, basis, "flow"));
  const out: NarrativeLine[] = [];
  const T = p.totals;
  const name = (ref: string | undefined, fallback: string) =>
    (ref && (index.accounts.get(ref)?.name ?? index.assets.get(ref) ?? index.debts.get(ref))) ||
    fallback;

  out.push({
    tone: "neutral",
    text: `In ${periodDates(p, locale)} the household received ${m(T.income)} of income and spent ${m(T.spending)}. Taxes were ${m(T.taxes)}${T.income > 0 ? ` (an effective rate of ${pct(p.taxes.effectiveRate)})` : ""}.`,
  });
  const gap = fundingNote(result, basis, { locale, money }, p);
  if (gap) out.push({ tone: "negative", text: gap });
  if (T.shortfall > 0.005) {
    // A cash gap can exceed the unpaid expense lines, e.g. when tax is also due.
    const paid = p.expenses.reduce((sum, e) => sum + e.funded, 0);
    const unpaid = Math.max(0, T.expenses - paid);
    const affected = p.expenses.filter((e) => e.requested - e.funded > 0.005).map((e) => e.label);
    out.push({
      tone: "negative",
      text: `Expenses · ${m(T.expenses)} requested, ${m(paid)} paid, ${m(unpaid)} unpaid${affected.length ? ` (including ${joinNames(affected.slice(0, 3))})` : ""}.`,
    });
  }
  for (const e of p.expenses) {
    if (e.sourceKind === "asset-purchase" && e.funded > 0.005)
      out.push({ tone: "neutral", text: `${e.label} · ${m(e.funded)} paid toward the purchase.` });
  }

  const contrib = ledgerByKind(p, "contribution");
  // Money from selling a home or other asset is paid into accounts like a contribution, but it is
  // not saving: it is named on its own and left out of "was saved".
  const fromSale = saleMoneySaved(p);
  const saved = savedExceptSales(p);
  if (fromSale > 0.5) {
    const sold = soldAssetNames(p, (id) => index.assets.get(id) ?? "an asset");
    out.push({
      tone: "neutral",
      text: `${m(fromSale)} from selling ${sold.length ? joinNames(sold) : "an asset"} went into the household's accounts.`,
    });
  }
  if (saved > 0.5) {
    const top = [...contrib].sort((a, b) => b.amount - a.amount).slice(0, 3);
    out.push({
      tone: "positive",
      text: `${m(saved)} was saved${T.savingsRate !== null ? ` (savings rate ${pct(T.savingsRate)}${(T.oneOffInflows ?? 0) > 0.5 ? `, counting only the ${m(T.savedFromIncome ?? 0)} saved out of ${m(T.afterTaxIncome ?? 0)} after-tax income, not ${m(T.oneOffInflows ?? 0)} of one-off money` : ""})` : ""}${top.length && fromSale <= 0.5 ? `: ${top.map((e) => `${m(e.amount)} into ${name(e.toRef, e.toLabel)}`).join(", ")}` : ""}.`,
    });
  }
  const wd = ledgerByKind(p, "withdrawal");
  if (T.withdrawals > 0.5) {
    const top = [...wd].sort((a, b) => b.amount - a.amount).slice(0, 3);
    out.push({
      tone: "neutral",
      text: `To cover the gap, ${m(T.withdrawals)} was withdrawn${top.length ? ` — ${top.map((e) => `${m(e.amount)} from ${name(e.fromRef, e.fromLabel)}`).join(", ")}` : ""}${T.withdrawalRate !== null ? `, a withdrawal rate of ${pct(T.withdrawalRate)} of invested savings` : ""}.`,
    });
  }
  for (const id of p.milestonesReached) {
    const ms = result.milestones.find((x) => x.milestoneId === id);
    if (ms) out.push({ tone: "positive", text: `Milestone reached: ${index.milestoneLabel(ms)}.` });
  }
  for (const w of result.warnings
    .filter((x) => x.periodIndex === i && x.severity !== "info" && !(gap && x.code === "SHORTFALL"))
    .slice(0, 3))
    out.push({
      tone: "warning",
      text: formatWarning(result, w, basis, (v) => money(v, true)),
    });
  if (prev) {
    const d =
      conv(p, T.netWorth, basis, "stock") - conv(prev, prev.totals.netWorth, basis, "stock");
    const growth = p.accounts.reduce((s, a) => s + a.growth + a.dividends - a.fees, 0);
    out.push({
      tone: d >= 0 ? "positive" : "negative",
      text: `Net worth ${d >= 0 ? "rose" : "fell"} by ${money(Math.abs(d))}${basis === "real" ? " in today's money" : ""}; investments ${growth >= 0 ? "earned" : "lost"} ${m(Math.abs(growth))} after fees. Stocks returned ${pct(p.market.stocks)} and inflation was ${pct(p.market.inflation)}.`,
    });
  }
  return out;
}

/** " · household of 4 (automatic)" on the ACA credit line: the size the engine used this year. */
export function acaSizeNote(label: string, facts: Record<string, number>): string {
  const size = facts["us.acaHouseholdSize"];
  if (!size || !label.startsWith("ACA premium tax credit")) return "";
  return ` · household of ${size} (${facts["us.acaHouseholdSizeAuto"] ? "automatic" : "set by you"})`;
}

/** "Home", "Home and Car", "Home, Car and Boat". */
function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
