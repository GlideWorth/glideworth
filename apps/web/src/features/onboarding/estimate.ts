import { z } from "zod";
import { countryDefaultsFor, countryInfo, regionRequired } from "../../lib/countries";
import { DEFAULT_PLAN_DEFAULTS } from "../../stores/prefs";
import { defaultAnswers, type SetupAnswers } from "./build-document";

export function estimateCountry(code: string) {
  return code !== "XX" && !!countryInfo(code);
}

const amount = z.number().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const Estimate = z
  .strictObject({
    country: z.string().refine(estimateCountry),
    region: z.string().optional(),
    age: z.int().min(16).max(100),
    retire: z.int().min(16).max(100),
    until: z.int().min(17).max(120),
    invested: amount,
    salary: amount,
    monthly: amount.min(0.01),
  })
  .refine((e) => e.retire >= e.age && e.until > e.retire)
  .refine(({ country, region }) =>
    region === undefined
      ? !regionRequired(country)
      : countryInfo(country)?.regions?.some((r) => r.value === region) === true,
  );
export type Estimate = z.infer<typeof Estimate>;

/** Both the preview and the saved plan pass these same answers through guided setup. */
export function estimateAnswers(e: Estimate, now: Date): SetupAnswers {
  const { inflation, stockReturn, bondReturn } = DEFAULT_PLAN_DEFAULTS;
  const birthMonth = `${now.getUTCFullYear() - e.age}-${now.toISOString().slice(5, 7)}`;
  return {
    ...defaultAnswers(e.country, now),
    region: e.region,
    you: { name: "You", birthMonth },
    accounts: [
      {
        key: "investments",
        name: "Investments",
        type: countryDefaultsFor(e.country, e.region).accountTypes.taxable,
        balance: e.invested,
        owner: "me",
      },
    ],
    salary: { me: e.salary, partner: 0 },
    spending: { essential: e.monthly, discretionary: 0, frequency: "monthly" },
    retirementAge: e.retire,
    lifeExpectancy: e.until,
    includeStatePension: false,
    investSurplus: true,
    assumptions: { inflation, stockReturn, bondReturn },
  };
}

// Verification links can open another tab. Only an explicit Continue writes this short-lived draft.
// Never store the document, a name, account identifiers, or any free-text fields here.
const KEY = "glideworth.estimate.v1";
const TTL = 24 * 60 * 60 * 1000;
const Draft = z.strictObject({ at: z.int(), estimate: Estimate });

export function forgetEstimate() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Browser storage may be unavailable.
  }
}

export function keepEstimate(estimate: Estimate): boolean {
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify({ at: Date.now(), estimate: Estimate.parse(estimate) }),
    );
    return true;
  } catch {
    return false;
  }
}

export function readEstimate(): Estimate | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const { at, estimate } = Draft.parse(JSON.parse(raw));
    const elapsed = Date.now() - at;
    if (elapsed >= 0 && elapsed < TTL) return estimate;
  } catch {
    // Expired, invalid or unavailable.
  }
  forgetEstimate();
  return null;
}
