import { effectiveFlatRates, type TaxConfig } from "@glideworth/core";

export function taxAssumption(tax: TaxConfig, pct: (rate: number) => string) {
  if (tax.mode === "custom") return "Custom brackets";
  if (tax.mode !== "flat")
    return tax.jurisdictions.length ? "Selected tax jurisdictions" : "Estimated from location";
  const flat = tax.flat;
  const rates = effectiveFlatRates(flat);
  const bond = flat.bondDividends?.treatment;
  const items = [
    pct(rates.ordinary) +
      " ordinary income" +
      (flat.local ? " plus " + pct(flat.local) + " local" : ""),
    pct(rates.capitalGains) + " long-term gains",
    pct(flat.dividends) + " qualified dividends",
  ];
  if (bond === "rate" || bond === "dividends") {
    items.push(pct(bond === "rate" ? rates.bondRate : flat.dividends) + " bond dividends");
  }
  return "Flat rates of " + items.join(", ");
}

export const US_FILING_LABELS: Record<TaxConfig["filingStatus"], string> = {
  single: "Single",
  "married-joint": "Married, filing jointly",
  "married-separate": "Married, filing separately",
  "head-of-household": "Head of household",
  "qualifying-surviving-spouse": "Qualifying surviving spouse",
};
