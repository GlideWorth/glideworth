/**
 * What the Taxes page needs besides core's `projectedTaxYears`: whether the plan's tax set-up resolves to a
 * jurisdiction stack, the income types on offer, and the official sources behind the stack.
 */
import {
  type AnalyticsIncomeType,
  createDefaultTaxRegistry,
  type GlideworthDocument,
  type Plan,
  type TaxJurisdiction,
} from "@glideworth/core";

const registry = createDefaultTaxRegistry();

export type TaxStackResult = { ok: true; stack: TaxJurisdiction[] } | { ok: false; reason: string };

/** The plan's jurisdiction stack, or why there is none (unsupported country, stub). */
export function resolveTaxStack(doc: GlideworthDocument, plan: Plan): TaxStackResult {
  try {
    const stack = registry.resolveStack(plan.tax, doc.household.location);
    const stub = stack.find((j) => j.status === "stub");
    if (stub) return { ok: false, reason: `${stub.label} is not implemented yet.` };
    return { ok: true, stack };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : String(e) };
  }
}

export const MARGINAL_TYPES: { id: AnalyticsIncomeType; label: string }[] = [
  { id: "wage", label: "Employment" },
  { id: "self-employment", label: "Self-employment" },
  { id: "ordinary", label: "Other ordinary income" },
  { id: "pension", label: "Pension income" },
  { id: "interest", label: "Interest" },
  { id: "dividends", label: "Dividends" },
  { id: "capital-gains", label: "Capital gains" },
  { id: "rental", label: "Rental income" },
  { id: "social-security", label: "State benefits" },
];

export interface TaxSource {
  jurisdiction: string;
  label: string;
  years: string[];
  links: { url: string; note?: string }[];
}

/** Tax-data year(s) and official sources per jurisdiction in the stack. */
export function taxSources(stack: TaxJurisdiction[]): TaxSource[] {
  return stack.map((j) => {
    const srcs = j.sources ?? [];
    const years = [...new Set(srcs.map((s) => s.taxYear))];
    const seen = new Set<string>();
    const links: TaxSource["links"] = [];
    for (const s of srcs) {
      if (seen.has(s.url)) continue;
      seen.add(s.url);
      links.push({ url: s.url, ...(s.note ? { note: s.note } : {}) });
    }
    return { jurisdiction: j.id, label: j.label, years, links };
  });
}
