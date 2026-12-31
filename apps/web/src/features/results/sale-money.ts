import type { PeriodResult } from "@glideworth/core";

/**
 * The part of a year's money paid into accounts that came from selling a property or other real
 * asset. The engine counts every payment into an account as a contribution, so a home sold in the
 * last year (or sold to cover a shortfall) shows up as "saved" unless the pages take it out. This
 * splits it off so the Results table, the cash-flow chart and the year detail can name it.
 *
 * Sale proceeds that paid for spending never reached an account, so the share is capped at the
 * year's contributions.
 */
export function saleMoneySaved(p: PeriodResult): number {
  let proceeds = 0;
  for (const a of p.realAssets) proceeds += Math.max(0, a.saleProceeds ?? 0);
  return Math.min(Math.max(0, p.totals.contributions), proceeds);
}

/** What was saved this year, leaving out money from selling an asset. */
export function savedExceptSales(p: PeriodResult): number {
  return Math.max(0, p.totals.contributions - saleMoneySaved(p));
}

/** The names of the assets sold this year, for "from selling Home". */
export function soldAssetNames(p: PeriodResult, nameOf: (id: string) => string): string[] {
  return p.realAssets.filter((a) => (a.saleProceeds ?? 0) > 0.5).map((a) => nameOf(a.assetId));
}

/** Use recorded transfers. The end-of-year balance of a sold home is zero. */
export function saleBreakdowns(
  trace: import("@glideworth/core").ProjectionResult["trace"],
  periodIndex: number,
) {
  const counts = new Map<string, number>();
  return trace.flatMap((t) => {
    if (t.periodIndex !== periodIndex || (t.code !== "ASSET_SOLD" && t.code !== "ASSET_LIQUIDATED"))
      return [];
    const { value, fee, loan, net } = t.data ?? {};
    if (
      typeof value !== "number" ||
      typeof fee !== "number" ||
      typeof loan !== "number" ||
      typeof net !== "number"
    )
      return [];
    const assetId = t.refs[0];
    if (!assetId) return [];
    const sequence = (counts.get(assetId) ?? 0) + 1;
    counts.set(assetId, sequence);
    return [{ key: `${assetId}:${sequence}`, assetId, value, fee, loan, net }];
  });
}
