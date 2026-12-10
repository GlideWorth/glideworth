/**
 * When a milestone is reached, as every page writes it.
 *
 * A milestone set on a figure ("mortgage balance is 0", "25× spending") is checked on each year's
 * closing figures, so the projection knows the year it is reached, not the month: the engine dates it
 * to the year's last month by convention. Writing that as "Dec 2045" claimed a month the projection
 * never worked out (the mortgage's own schedule clears it in October), so such milestones are written
 * as the year alone. Milestones set on a date or an age keep their month.
 */
import type { Milestone, MilestoneResolution } from "@glideworth/core";
import { formatMonth } from "../../lib/format";

/** Whether the plan's definition makes this milestone one the projection dates by year only. */
export function datedByYear(def: Pick<Milestone, "criteria" | "combinator"> | undefined): boolean {
  if (!def) return false;
  const metric = def.criteria.some((c) => c.kind === "metric");
  if (!metric) return false;
  // "Any" of an age or a metric can be met on the age's month; "all" waits for the year-end check.
  return def.combinator === "all" || def.criteria.every((c) => c.kind === "metric");
}

/** Whether a resolved milestone was dated by year only (from the result, else from its definition). */
export function resolvedByYear(
  r: Pick<MilestoneResolution, "via"> | undefined,
  def?: Pick<Milestone, "criteria" | "combinator">,
): boolean {
  if (r?.via === "metric") return true;
  if (r?.via === "time") return false;
  return datedByYear(def);
}

/** "Mar 2041" for a milestone dated to the month, "2045" for one the projection dates by year. */
export function milestoneWhen(month: string, byYear: boolean, locale: string): string {
  return byYear ? month.slice(0, 4) : formatMonth(month, locale);
}
