/**
 * The Results page's one-sentence verdict in Simple view, from figures the projection already has
 * (its summary and its periods). It adds no calculation of its own.
 */
import type { ProjectionResult, ValueBasis } from "@glideworth/core";
import { conv } from "./model";

export interface Verdict {
  tone: "positive" | "negative";
  /** One sentence: is every year's spending covered, and if not, from when. */
  headline: string;
  /** A second, smaller sentence with the numbers behind it. */
  detail: string;
}

export function resultsVerdict(
  result: ProjectionResult,
  basis: ValueBasis,
  money: (v: number) => string,
): Verdict | null {
  const last = result.periods.at(-1);
  if (!last) return null;
  const { success, firstShortfallYear, retirementYear } = result.summary;
  const left = money(conv(last, last.totals.netWorth, basis, "netWorth"));
  const inMoney = basis === "real" ? "in today's money" : "in future money";
  const stop = retirementYear !== null ? `You stop working in ${retirementYear}. ` : "";
  if (success || firstShortfallYear === null)
    return {
      tone: "positive",
      headline: "Every year's spending is covered.",
      detail: `${stop}You have ${left} at the end of ${last.year}, ${inMoney}.`,
    };
  const short = result.periods.filter((p) => p.status === "shortfall").length;
  return {
    tone: "negative",
    headline: `Your money runs short in ${firstShortfallYear}.`,
    detail: `${stop}Spending is not fully covered in ${
      short === 1 ? "one year" : `${short} years`
    } of the plan, starting in ${firstShortfallYear}. Those years are in red in the table.`,
  };
}
