import { type Actor, ChangeSet, Id, PatchOp, type Plan, PlanChange } from "@glideworth/core";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { changeSets } from "../db/schema.js";
import { ApiError, conflict, describeError, notFound } from "../errors.js";
import { newId, nowIso } from "../util.js";
import type { ServiceCtx } from "./context.js";
import type { PlansService } from "./plans.js";
import type { SimulationService } from "./simulation.js";

export const ChangeSetView = ChangeSet.extend({
  changes: z
    .array(PlanChange)
    .describe("Human-readable diff of what applying the change set would do."),
}).meta({ id: "ChangeSetView" });
export type ChangeSetView = z.infer<typeof ChangeSetView>;

export const ProposeBody = z
  .object({
    ops: z
      .array(PatchOp)
      .min(1)
      .max(200)
      .describe(
        "RFC 6902 operations; address array entities by id: /income/[id=salary]/amount/value.",
      ),
    summary: z.string().min(1).max(500).describe("One line: what this change does."),
    rationale: z.string().max(4000).optional(),
    baseVersion: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe("Plan version the ops were authored against (default: current)."),
    preview: z
      .boolean()
      .default(true)
      .describe("Run before/after simulations (set false to skip)."),
  })
  .meta({
    id: "ProposeChangeSet",
    examples: [
      {
        summary: "Raise travel budget to 15k/yr",
        rationale: "User asked to travel more in early retirement",
        baseVersion: 1,
        ops: [{ op: "replace", path: "/expenses/[id=exp-travel]/amount/value", value: 15000 }],
      },
    ],
  });

/** The same edits proposed to several plans of one household: one ordinary change set per plan. */
export const ProposeManyBody = ProposeBody.omit({ baseVersion: true })
  .extend({
    planIds: z
      .array(Id)
      .min(1)
      .max(50)
      .optional()
      .describe("Plans of this household to change. Omit for every active (non-archived) plan."),
  })
  .meta({
    id: "ProposeChangeSetGroup",
    examples: [
      {
        summary: "Add the 2027 deposit refund",
        ops: [
          {
            op: "add",
            path: "/income/-",
            value: {
              id: "inc-deposit-refund",
              name: "Deposit refund",
              type: "windfall",
              owner: "joint",
              amount: { value: 3461.5, basis: "nominal" },
              frequency: "once",
              range: { start: { kind: "date", date: "2027-01" }, end: { kind: "never" } },
            },
          },
        ],
      },
    ],
  });
export type ProposeManyBody = z.infer<typeof ProposeManyBody>;

const InheritedPlan = z.object({
  planId: Id,
  planName: z.string(),
  viaPlanId: Id.describe("The targeted plan this branch follows; it takes the change from there."),
});

export const ChangeSetGroupView = z
  .object({
    groupId: Id,
    householdId: Id,
    changeSets: z.array(ChangeSetView).describe("One per plan, in the household's plan order."),
    inherited: z
      .array(InheritedPlan)
      .optional()
      .describe(
        "Targeted branches that follow a targeted plan's latest version: they get no change set of their own and take the change when that plan's change set is applied.",
      ),
  })
  .meta({ id: "ChangeSetGroupView" });
export type ChangeSetGroupView = z.infer<typeof ChangeSetGroupView>;

/** Which change sets a multi-plan apply or discard acts on: a group id or an explicit list. */
export type ChangeSetSelection = { groupId: string } | { changeSetIds: string[] };

type Row = typeof changeSets.$inferSelect;

/** `arrayPath#id` for every id that occurs more than once in the same list. */
function duplicateIds(root: unknown): Set<string> {
  const out = new Set<string>();
  const walk = (v: unknown, path: string): void => {
    if (Array.isArray(v)) {
      const seen = new Set<string>();
      v.forEach((el, i) => {
        const id =
          el && typeof el === "object" && typeof (el as { id?: unknown }).id === "string"
            ? (el as { id: string }).id
            : undefined;
        if (id !== undefined) {
          if (seen.has(id)) out.add(`${path}#${id}`);
          seen.add(id);
        }
        walk(el, `${path}/${id !== undefined ? `[id=${id}]` : i}`);
      });
    } else if (v && typeof v === "object")
      for (const [k, child] of Object.entries(v)) walk(child, `${path}/${k}`);
  };
  walk(root, "");
  return out;
}

export class ChangeSetsService {
  constructor(
    private readonly ctx: ServiceCtx,
    private readonly plans: PlansService,
    private readonly sim: SimulationService,
  ) {}

  private view(r: Row): ChangeSetView {
    return r.body as ChangeSetView;
  }

  private row(id: string): Row {
    const r = this.ctx.db.select().from(changeSets).where(eq(changeSets.id, id)).get();
    if (!r) throw notFound("change set", id);
    return r;
  }

  get(id: string): ChangeSetView {
    return this.view(this.row(id));
  }

  list(f: { planId?: string | undefined; status?: string | undefined } = {}): ChangeSetView[] {
    const conds = [];
    if (f.planId) conds.push(eq(changeSets.planId, f.planId));
    if (f.status) conds.push(eq(changeSets.status, f.status as Row["status"]));
    return this.ctx.db
      .select()
      .from(changeSets)
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(desc(changeSets.createdAt))
      .all()
      .map((r) => this.view(r));
  }

  /** Validate and preview a set of edits without applying them. */
  propose(planId: string, body: z.infer<typeof ProposeBody>, actor: Actor): ChangeSetView {
    const plan = this.plans.get(planId);
    const baseVersion = body.baseVersion ?? plan.version;
    if (baseVersion !== plan.version)
      throw conflict(
        `ops were authored against version ${baseVersion} but the plan is at ${plan.version}; re-read the plan and propose again`,
        { baseVersion, currentVersion: plan.version },
        "VERSION_CONFLICT",
      );
    const { diff, preview } = this.sim.preview(planId, body.ops, body.preview);
    const cs: ChangeSetView = {
      id: newId("cs"),
      planId,
      baseVersion,
      ops: body.ops,
      summary: body.summary,
      ...(body.rationale ? { rationale: body.rationale } : {}),
      status: "proposed",
      createdBy: actor,
      createdAt: nowIso(),
      ...(preview ? { preview } : {}),
      changes: diff.changes,
    };
    this.ctx.db
      .insert(changeSets)
      .values({
        id: cs.id,
        planId,
        baseVersion,
        status: "proposed",
        body: cs as never,
        createdAt: cs.createdAt,
      })
      .run();
    return cs;
  }

  private save(cs: ChangeSetView): void {
    this.ctx.db
      .update(changeSets)
      .set({ status: cs.status, body: cs as never, appliedAt: cs.appliedAt ?? null })
      .where(eq(changeSets.id, cs.id))
      .run();
  }

  /** Apply atomically: fails with 409 CHANGESET_CONFLICT if the plan moved since the proposal. */
  apply(id: string, actor: Actor): { changeSet: ChangeSetView; plan: Plan } {
    const cs = this.get(id);
    if (cs.status !== "proposed")
      throw conflict(
        `change set is ${cs.status}, not proposed`,
        { status: cs.status },
        "CHANGESET_NOT_PROPOSED",
      );
    const current = this.plans.get(cs.planId);
    if (current.version !== cs.baseVersion) {
      this.save({ ...cs, status: "conflict" });
      const parentId = this.onlyRematerialisedSince(current, cs.baseVersion);
      if (parentId)
        throw conflict(
          `plan moved from version ${cs.baseVersion} to ${current.version} only because it is a branch that follows plan ${parentId}, which changed. If that change was this same edit, this plan already has it: check with get_plan and leave this change set (it is now marked conflict). Otherwise propose it again`,
          {
            baseVersion: cs.baseVersion,
            currentVersion: current.version,
            followsPlanId: parentId,
          },
          "CHANGESET_CONFLICT",
        );
      throw conflict(
        `plan moved from version ${cs.baseVersion} to ${current.version} since this change set was proposed; propose it again`,
        { baseVersion: cs.baseVersion, currentVersion: current.version },
        "CHANGESET_CONFLICT",
      );
    }
    let plan!: Plan;
    let applied!: ChangeSetView;
    this.ctx.db.transaction(() => {
      plan = this.plans.write(cs.planId, (p) => this.ctx.deps.applyPlanPatch(p, cs.ops), {
        actor,
        expectedVersion: cs.baseVersion,
        message: cs.summary,
        changeSetId: cs.id,
      });
      applied = { ...cs, status: "applied", appliedAt: nowIso() };
      this.save(applied);
    });
    return { changeSet: applied, plan };
  }

  /**
   * The same ops proposed to several plans of one household, all or nothing: one ordinary change set per plan
   * (history, conflicts and revert stay per plan), sharing a `groupId`. When the ops fail on any plan nothing is
   * stored and the error lists every failing plan with its reason. Targeted branches that follow a targeted
   * plan's latest version are left out (`inherited`): applying the parent re-materialises them with the change.
   */
  proposeMany(
    target: { householdId?: string | undefined; planIds?: string[] | undefined },
    body: ProposeManyBody,
    actor: Actor,
  ): ChangeSetGroupView {
    const householdId = target.householdId ?? this.plans.get(target.planIds?.[0] ?? "").householdId;
    this.plans.households.get(householdId);
    const all = this.plans.list({ householdId });
    const byId = new Map(all.map((p) => [p.id, p]));
    let targets: Plan[];
    if (target.planIds) {
      const ids = [...new Set(target.planIds)];
      const missing = ids.filter((id) => !byId.has(id));
      // One answer for a plan that does not exist and one of another household: nothing about it is revealed.
      if (missing.length)
        throw new ApiError(
          404,
          "NOT_FOUND",
          `no plan ${missing.map((id) => `'${id}'`).join(", ")} in household '${householdId}'`,
          { householdId, planIds: missing },
        );
      targets = ids.map((id) => byId.get(id) as Plan);
    } else targets = all.filter((p) => p.status === "active");
    if (!targets.length)
      throw new ApiError(400, "VALIDATION", `household '${householdId}' has no active plans`);

    const targetIds = new Set(targets.map((p) => p.id));
    const inherited: z.infer<typeof InheritedPlan>[] = [];
    const direct: Plan[] = [];
    for (const p of targets) {
      const via = this.followedTarget(p, targetIds, byId);
      if (via) inherited.push({ planId: p.id, planName: p.name, viaPlanId: via });
      else direct.push(p);
    }

    const failures: { planId: string; planName: string; code: string; message: string }[] = [];
    const prepared: { plan: Plan; cs: ChangeSetView }[] = [];
    const groupId = newId("csg");
    for (const plan of direct) {
      try {
        const { diff, preview, patched } = this.sim.preview(plan.id, body.ops, body.preview);
        const before = duplicateIds(plan);
        const dup = [...duplicateIds(patched)].filter((d) => !before.has(d));
        if (dup.length)
          throw conflict(
            `this plan already has ${dup
              .map((d) => {
                const [list, id] = d.split("#");
                return `an item '${id}' in ${list}`;
              })
              .join(", ")}; the add would duplicate it (use a new id, or replace instead)`,
            { duplicates: dup },
            "DUPLICATE_ID",
          );
        prepared.push({
          plan,
          cs: {
            id: newId("cs"),
            planId: plan.id,
            baseVersion: plan.version,
            ops: body.ops,
            summary: body.summary,
            ...(body.rationale ? { rationale: body.rationale } : {}),
            status: "proposed",
            createdBy: actor,
            createdAt: nowIso(),
            ...(preview ? { preview } : {}),
            groupId,
            changes: diff.changes,
          },
        });
      } catch (err) {
        const d = describeError(err);
        failures.push({ planId: plan.id, planName: plan.name, code: d.code, message: d.message });
      }
    }
    if (failures.length)
      throw new ApiError(
        422,
        "CHANGESET_PLANS_FAILED",
        `the ops do not apply to ${failures.length} of ${direct.length} plans, so nothing was proposed: ${failures
          .map((f) => `${f.planName} (${f.planId}): ${f.message}`)
          .join("; ")}. Drop those plans (planIds) or fix the ops.`,
        { failures },
      );
    this.ctx.db.transaction(() => {
      for (const { cs } of prepared)
        this.ctx.db
          .insert(changeSets)
          .values({
            id: cs.id,
            planId: cs.planId,
            baseVersion: cs.baseVersion,
            status: "proposed",
            body: cs as never,
            createdAt: cs.createdAt,
          })
          .run();
    });
    return {
      groupId,
      householdId,
      changeSets: prepared.map((p) => p.cs),
      ...(inherited.length ? { inherited } : {}),
    };
  }

  /** The nearest plan in `targets` that `plan` follows (latest version, through following branches only). */
  /**
   * The parent plan id when every version a branch gained after `since` was written by re-materialisation (its
   * parent changed), so a conflict there usually means the same edit already reached it through the parent.
   */
  private onlyRematerialisedSince(plan: Plan, since: number): string | undefined {
    if (!plan.lineage || plan.lineage.parentVersion !== null) return undefined;
    const newer = this.plans.listVersions(plan.id).filter((v) => v.version > since);
    const bySystem = (a: unknown) =>
      typeof a === "object" &&
      a !== null &&
      (a as { kind?: unknown }).kind === "system" &&
      (a as { label?: unknown }).label === "branch re-materialised";
    return newer.length && newer.every((v) => bySystem(v.actor))
      ? plan.lineage.parentPlanId
      : undefined;
  }

  private followedTarget(
    plan: Plan,
    targets: Set<string>,
    byId: Map<string, Plan>,
  ): string | undefined {
    let cur: Plan | undefined = plan;
    const seen = new Set<string>();
    while (cur?.lineage && cur.lineage.parentVersion === null && !seen.has(cur.id)) {
      seen.add(cur.id);
      const parentId: string = cur.lineage.parentPlanId;
      if (targets.has(parentId)) return parentId;
      cur = byId.get(parentId) ?? this.plans.tryGet(parentId);
    }
    return undefined;
  }

  /** The change sets of a group (oldest first). */
  group(groupId: string): ChangeSetView[] {
    const rows = this.ctx.db
      .select()
      .from(changeSets)
      .where(sql`json_extract(${changeSets.body}, '$.groupId') = ${groupId}`)
      .orderBy(changeSets.createdAt, changeSets.id)
      .all()
      .map((r) => this.view(r));
    if (!rows.length) throw notFound("change set group", groupId);
    return rows;
  }

  private select(sel: ChangeSetSelection): ChangeSetView[] {
    if ("groupId" in sel) return this.group(sel.groupId);
    const ids = [...new Set(sel.changeSetIds)];
    if (!ids.length) throw new ApiError(400, "VALIDATION", "changeSetIds is empty");
    return ids.map((id) => this.get(id));
  }

  /**
   * Apply several change sets as one: every one applies or none does. Nothing is written when any is not
   * proposed, or any plan moved since its proposal (those are marked `conflict`, as with a single apply, and
   * the error names their plans). The writes run in one transaction.
   */
  applyMany(
    sel: ChangeSetSelection,
    actor: Actor,
  ): { groupId?: string; applied: { changeSet: ChangeSetView; plan: Plan }[] } {
    const sets = this.select(sel);
    const notProposed = sets.filter((cs) => cs.status !== "proposed");
    if (notProposed.length)
      throw conflict(
        `${notProposed.map((cs) => `${cs.id} (plan ${cs.planId}) is ${cs.status}`).join("; ")}, not proposed; nothing was applied`,
        {
          changeSets: notProposed.map((cs) => ({
            id: cs.id,
            planId: cs.planId,
            status: cs.status,
          })),
        },
        "CHANGESET_NOT_PROPOSED",
      );
    const planIds = sets.map((cs) => cs.planId);
    if (new Set(planIds).size !== planIds.length)
      throw new ApiError(400, "VALIDATION", "two of these change sets are for the same plan");
    const current = new Map(sets.map((cs) => [cs.planId, this.plans.get(cs.planId)]));
    const moved = sets.filter((cs) => current.get(cs.planId)!.version !== cs.baseVersion);
    if (moved.length) {
      for (const cs of moved) this.save({ ...cs, status: "conflict" });
      throw conflict(
        `nothing was applied: ${moved
          .map(
            (cs) =>
              `${current.get(cs.planId)!.name} (${cs.planId}) moved from version ${cs.baseVersion} to ${current.get(cs.planId)!.version}`,
          )
          .join("; ")} since the proposal; propose again`,
        {
          conflicts: moved.map((cs) => ({
            changeSetId: cs.id,
            planId: cs.planId,
            planName: current.get(cs.planId)!.name,
            baseVersion: cs.baseVersion,
            currentVersion: current.get(cs.planId)!.version,
          })),
        },
        "CHANGESET_CONFLICT",
      );
    }
    // A branch following another plan here would be re-materialised by that plan's write, then conflict.
    const targets = new Set(planIds);
    const byId = new Map([...current.values()].map((p) => [p.id, p]));
    for (const cs of sets) {
      const via = this.followedTarget(current.get(cs.planId)!, targets, byId);
      if (via)
        throw conflict(
          `plan ${cs.planId} follows plan ${via}, which this apply also changes: it takes that change from its parent; leave ${cs.id} out (discard it)`,
          { changeSetId: cs.id, planId: cs.planId, viaPlanId: via },
          "CHANGESET_CONFLICT",
        );
    }
    const applied: { changeSet: ChangeSetView; plan: Plan }[] = [];
    this.ctx.db.transaction(() => {
      for (const cs of sets) {
        const plan = this.plans.write(cs.planId, (p) => this.ctx.deps.applyPlanPatch(p, cs.ops), {
          actor,
          expectedVersion: cs.baseVersion,
          message: cs.summary,
          changeSetId: cs.id,
        });
        const done: ChangeSetView = { ...cs, status: "applied", appliedAt: nowIso() };
        this.save(done);
        applied.push({ changeSet: done, plan });
      }
    });
    return { ...("groupId" in sel ? { groupId: sel.groupId } : {}), applied };
  }

  /** Discard every change set of the selection that is not applied; applied ones are left as they are. */
  discardMany(sel: ChangeSetSelection): { groupId?: string; changeSets: ChangeSetView[] } {
    const sets = this.select(sel);
    const out: ChangeSetView[] = [];
    this.ctx.db.transaction(() => {
      for (const cs of sets) {
        if (cs.status === "applied" || cs.status === "discarded") {
          out.push(cs);
          continue;
        }
        const next = { ...cs, status: "discarded" as const };
        this.save(next);
        out.push(next);
      }
    });
    return { ...("groupId" in sel ? { groupId: sel.groupId } : {}), changeSets: out };
  }

  discard(id: string): ChangeSetView {
    const cs = this.get(id);
    if (cs.status === "applied")
      throw conflict(
        "an applied change set cannot be discarded; restore a plan version instead",
        undefined,
        "CHANGESET_NOT_PROPOSED",
      );
    const next = { ...cs, status: "discarded" as const };
    this.save(next);
    return next;
  }
}
