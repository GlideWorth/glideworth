/**
 * Facts about milestones that several pages state: which milestone is "when you stop working", and
 * how old each person is when a milestone is reached. One definition here, so the dashboard, Plan in
 * brief, the plan editor and the API never disagree about them.
 */
import type { Milestone } from "../schema/milestones.js";
import type { MilestoneResolution, ProjectionResult } from "./types.js";

/**
 * The plan's retirement: the first milestone of kind `retirement` that belongs to the primary person
 * (or to no one in particular). Found by kind, never by id or name, so a renamed milestone or one
 * from an import still counts. This is the milestone the engine's `summary.retirementYear` is read
 * from.
 */
export function retirementMilestone<
  M extends Pick<Milestone, "id" | "kind"> & { personId?: string | undefined },
>(milestones: readonly M[], people: readonly { id: string; role?: string }[]): M | null {
  return (
    milestones.find(
      (m) =>
        m.kind === "retirement" &&
        (!m.personId || people.find((p) => p.id === m.personId)?.role === "primary"),
    ) ?? null
  );
}

/** How the plan's retirement resolved in a projection (null when the plan has none). */
export function retirementResolution(
  milestones: readonly Milestone[],
  people: readonly { id: string; role?: string }[],
  result: Pick<ProjectionResult, "milestones">,
): MilestoneResolution | null {
  const def = retirementMilestone(milestones, people);
  return def ? (result.milestones.find((m) => m.milestoneId === def.id) ?? null) : null;
}

/** A whole-years age: the exact age rounded down (57.9 is 57). */
export function wholeYears(age: number): number {
  return Math.floor(age + 1e-9);
}

/**
 * Each person's age when a milestone is reached, in whole years (rounded down: someone born in
 * October 1986 is 54 in March 2041). Empty when the milestone was not reached. People keep the order
 * given. `exact` is the unrounded age, for a figure that records its source.
 */
export function agesAtMilestone<P extends { id: string; name: string }>(
  resolution: Pick<MilestoneResolution, "status" | "month" | "ages"> | null | undefined,
  people: readonly P[],
): { personId: string; name: string; age: number; exact: number }[] {
  if (!resolution || resolution.status !== "reached" || !resolution.month) return [];
  return people.flatMap((p) => {
    const age = resolution.ages[p.id];
    return age === undefined
      ? []
      : [{ personId: p.id, name: p.name, age: wholeYears(age), exact: age }];
  });
}
