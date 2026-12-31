import type { MonteCarloResult, MonteCarloSettings } from "@glideworth/core";

type Timing = Pick<
  MonteCarloResult,
  "successDefinition" | "failureYearHistogram" | "years" | "ages"
>;
type Trial = MonteCarloResult["trialSummaries"][number];

// A restored run may have its objective only in the saved settings. Never use the next run's controls.
export function resultWithGoal(run?: {
  result: MonteCarloResult;
  settings?: Pick<MonteCarloSettings, "success">;
}) {
  const result = run?.result;
  if (!result || result.successDefinition || !run?.settings?.success) return result;
  return { ...result, successDefinition: run.settings.success };
}

export function missedYear(mc: Timing, trial: Trial) {
  if (trial.success || mc.successDefinition?.kind === "end-floor") return null;
  return (
    trial.failureYear ??
    (mc.successDefinition?.kind === "all-funded" ? trial.firstShortfallYear : null)
  );
}

export function trialOutcome(mc: Timing, trial: Trial) {
  if (trial.success) return "Succeeded";
  if (mc.successDefinition?.kind === "end-floor") return "Missed the final balance target";
  const year = missedYear(mc, trial);
  return year == null ? "Goal missed" : `Goal missed in ${year}`;
}

export function failureTiming(mc: Timing, primaryId?: string) {
  // The engine groups and ranks missed final targets by first depletion, or plan end.
  if (mc.successDefinition?.kind === "end-floor")
    return "The balance target is checked only at plan end. Failure categories use the first year liquid savings reached zero or less, or the final year if they never did. A missed target can still mean all spending was funded.";
  const rows = mc.failureYearHistogram;
  const first = rows?.[0];
  if (!first || !rows) return null;
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  if (!total) return null;
  const index = mc.years?.indexOf(first.year) ?? -1;
  // period.open computes age at bounds.start (engine/phases.ts).
  const age = primaryId ? mc.ages?.[primaryId]?.[index] : undefined;
  const ageText =
    typeof age === "number" && Number.isFinite(age)
      ? ` (primary person age ${Math.floor(age)} at period start)`
      : "";
  const label =
    mc.successDefinition?.kind === "all-funded" ? "Earliest spending gap" : "Earliest missed goal";
  const headline = `${label} in ${first.year}${ageText}.`;
  const next = rows[1];
  if (!next)
    return `${headline} ${total === 1 ? "One trial missed the goal." : `All ${total} unsuccessful trials first missed the goal then.`}`;
  const when =
    rows.length === 2 ? `in ${next.year}` : `between ${next.year} and ${rows.at(-1)!.year}`;
  return `${headline} ${first.count} of ${total} unsuccessful trials first missed the goal then. The other ${total - first.count} first missed it ${when}.`;
}
