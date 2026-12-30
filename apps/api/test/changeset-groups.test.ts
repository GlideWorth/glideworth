/* oxlint-disable typescript/no-explicit-any -- tests probe arbitrary JSON responses */
/**
 * One edit proposed to several plans of a household and applied as one: one ordinary change set per plan sharing
 * a group id, all or nothing when proposing, one transaction when applying, and never a plan of another
 * household. Synthetic sample data only.
 */
import { createSampleDocument } from "@glideworth/core/samples";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMcpServer } from "../src/mcp/server.js";
import { type Harness, READ_KEY, setup } from "./helpers.js";

const actor = { kind: "user" as const, label: "test" };
const HH = "hh-sample";
const REFUND = {
  op: "add" as const,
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
};
const MORE_TRAVEL = {
  op: "replace" as const,
  path: "/expenses/[id=exp-travel]/amount/value",
  value: 20000,
};

let h: Harness;
let mcp: Client | undefined;
beforeEach(() => {
  h = setup();
});
afterEach(async () => {
  await mcp?.close().catch(() => {});
  mcp = undefined;
  h.close();
});

/** plan-main plus two copies (one archived): three active plans, one archived. */
function household() {
  const p = h.services.plans;
  const copy = p.duplicate("plan-main", { name: "Copy" }, actor);
  const lean = p.duplicate("plan-main", { name: "Lean" }, actor);
  const old = p.duplicate("plan-main", { name: "Old" }, actor);
  p.setArchived(old.id, true, undefined, actor);
  const active = p.list({ householdId: HH, status: "active" }).map((x) => x.id);
  expect(active).not.toContain(old.id);
  return { copy: copy.id, lean: lean.id, old: old.id, active };
}

/** Plan versions and bodies, to show nothing changed. */
const snapshot = () => JSON.stringify(h.services.plans.list({}).map((p) => [p.id, p.version, p]));

const proposeRest = (body: object) =>
  h.call(`/api/v1/households/${HH}/change-sets`, {
    method: "POST",
    body: { ops: [REFUND], summary: "Deposit refund", ...body },
  });

async function connect(): Promise<Client> {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const server = createMcpServer({
    services: h.services,
    scopes: ["read", "simulate", "write"],
    canWrite: true,
    actor: { kind: "mcp", label: "mcp-test" },
  });
  await server.connect(b);
  mcp = new Client({ name: "t", version: "0" });
  await mcp.connect(a);
  return mcp;
}
async function tool(name: string, args: Record<string, unknown>): Promise<any> {
  const res = (await mcp!.callTool({ name, arguments: args })) as {
    content: { text: string }[];
    isError?: boolean;
  };
  const text = res.content[0]!.text;
  if (res.isError && !text.startsWith("{")) return { isError: true, text };
  const body = JSON.parse(text);
  return res.isError ? { isError: true, ...body } : body;
}

describe("proposing one edit to several plans (REST)", () => {
  it("every active plan when planIds is omitted, archived plans left out, nothing applied", async () => {
    const { old, active } = household();
    const before = snapshot();
    const r = await proposeRest({});
    expect(r.status).toBe(201);
    expect(r.json.householdId).toBe(HH);
    expect(r.json.groupId).toMatch(/^csg_/);
    expect(r.json.changeSets.map((c: any) => c.planId).sort()).toEqual([...active].sort());
    expect(r.json.changeSets.map((c: any) => c.planId)).not.toContain(old);
    for (const cs of r.json.changeSets) {
      expect(cs).toMatchObject({ status: "proposed", groupId: r.json.groupId });
      expect(cs.changes[0].description).toMatch(/Deposit refund/);
      expect(cs.preview.after.endNetWorthReal).toBeGreaterThan(cs.preview.before.endNetWorthReal);
      // Each is an ordinary change set of its plan.
      const listed = await h.call(`/api/v1/plans/${cs.planId}/change-sets`);
      expect(listed.json.items.map((x: any) => x.id)).toEqual([cs.id]);
    }
    expect(snapshot()).toBe(before);
    const got = await h.call(`/api/v1/change-set-groups/${r.json.groupId}`);
    expect(got.status).toBe(200);
    expect(got.json.changeSets).toHaveLength(active.length);
  });

  it("an explicit list, which may name an archived plan", async () => {
    const { copy, old } = household();
    const r = await proposeRest({ planIds: [copy, old] });
    expect(r.status).toBe(201);
    expect(r.json.changeSets.map((c: any) => c.planId)).toEqual([copy, old]);
  });

  it("is all or nothing: an op that fails on one plan stores nothing and names that plan", async () => {
    const { copy, lean } = household();
    h.services.plans.patch(
      lean,
      [{ op: "remove", path: "/expenses/[id=exp-travel]" }],
      undefined,
      actor,
    );
    const before = snapshot();
    const r = await proposeRest({ planIds: ["plan-main", copy, lean], ops: [MORE_TRAVEL] });
    expect(r.status).toBe(422);
    expect(r.json.error.code).toBe("CHANGESET_PLANS_FAILED");
    expect(r.json.error.message).toContain(`Lean (${lean})`);
    expect(r.json.error.details.failures).toEqual([
      expect.objectContaining({ planId: lean, planName: "Lean", code: "PATCH_CONFLICT" }),
    ]);
    expect(h.services.changeSets.list({})).toEqual([]);
    expect(snapshot()).toBe(before);
  });

  it("an add with an item id a plan already has fails for that plan instead of duplicating it", async () => {
    const { copy } = household();
    h.services.plans.patch(copy, [REFUND as any], undefined, actor);
    const r = await proposeRest({ planIds: ["plan-main", copy] });
    expect(r.status).toBe(422);
    expect(r.json.error.details.failures).toEqual([
      expect.objectContaining({ planId: copy, code: "DUPLICATE_ID" }),
    ]);
    expect(r.json.error.details.failures[0].message).toContain(
      "already has an item 'inc-deposit-refund' in /income",
    );
    expect(h.services.changeSets.list({})).toEqual([]);
  });

  it("never reaches a plan of another household", async () => {
    household();
    const sample = createSampleDocument();
    expect(
      (
        await h.call("/api/v1/households", {
          method: "POST",
          body: {
            household: { ...sample.household, id: "hh-other", name: "Other" },
            finances: sample.finances,
          },
        })
      ).status,
    ).toBe(201);
    const foreign = h.services.plans.create(
      {
        ...h.services.plans.get("plan-main"),
        id: "plan-other",
        householdId: "hh-other",
        isMain: false,
      },
      actor,
    ).id;
    const before = snapshot();
    const r = await proposeRest({ planIds: ["plan-main", foreign] });
    expect(r.status).toBe(404);
    expect(r.json.error.message).toBe(`no plan 'plan-other' in household '${HH}'`);
    // All plans of the other household: only its own.
    const other = await h.call(`/api/v1/households/hh-other/change-sets`, {
      method: "POST",
      body: { ops: [REFUND], summary: "x", preview: false },
    });
    expect(other.json.changeSets.map((c: any) => c.planId)).toEqual([foreign]);
    await h.call(`/api/v1/change-set-groups/${other.json.groupId}/discard`, { method: "POST" });
    expect(
      h.services.plans.get("plan-main").income.some((i) => i.id === "inc-deposit-refund"),
    ).toBe(false);
    expect(snapshot()).toBe(before);
  });

  it("a read-only key cannot propose, apply or discard a group", async () => {
    household();
    const g = (await proposeRest({})).json.groupId;
    const before = snapshot();
    for (const [path, body] of [
      [`/api/v1/households/${HH}/change-sets`, { ops: [REFUND], summary: "x" }],
      [`/api/v1/change-set-groups/${g}/apply`, undefined],
      [`/api/v1/change-set-groups/${g}/discard`, undefined],
    ] as const)
      expect((await h.call(path, { method: "POST", key: READ_KEY, body })).status).toBe(403);
    expect(snapshot()).toBe(before);
  });
});

describe("applying and discarding a group (REST)", () => {
  it("applies every plan, each history row naming its own change set", async () => {
    const { active } = household();
    const p = (await proposeRest({})).json;
    const r = await h.call(`/api/v1/change-set-groups/${p.groupId}/apply`, { method: "POST" });
    expect(r.status).toBe(200);
    expect(r.json.applied).toHaveLength(active.length);
    for (const cs of p.changeSets) {
      const plan = h.services.plans.get(cs.planId);
      expect(plan.version).toBe(cs.baseVersion + 1);
      expect(plan.income.filter((i) => i.id === "inc-deposit-refund")).toHaveLength(1);
      const [latest] = h.services.plans.listVersions(cs.planId);
      expect(latest).toMatchObject({ version: cs.baseVersion + 1, changeSetId: cs.id });
      expect(h.services.changeSets.get(cs.id).status).toBe("applied");
    }
    // Applying again: nothing is proposed any more.
    const again = await h.call(`/api/v1/change-set-groups/${p.groupId}/apply`, { method: "POST" });
    expect(again.json.error.code).toBe("CHANGESET_NOT_PROPOSED");
  });

  it("a conflict on one plan applies nothing anywhere and names the plan", async () => {
    const { lean } = household();
    const p = (await proposeRest({})).json;
    h.services.plans.patch(
      lean,
      [{ op: "replace", path: "/name", value: "Lean (edited)" }],
      undefined,
      actor,
    );
    const before = snapshot();
    const r = await h.call(`/api/v1/change-set-groups/${p.groupId}/apply`, { method: "POST" });
    expect(r.status).toBe(409);
    expect(r.json.error.code).toBe("CHANGESET_CONFLICT");
    expect(r.json.error.message).toContain(`Lean (edited) (${lean}) moved from version`);
    expect(r.json.error.details.conflicts).toEqual([
      expect.objectContaining({ planId: lean, planName: "Lean (edited)" }),
    ]);
    expect(snapshot()).toBe(before);
    for (const cs of p.changeSets)
      expect(h.services.changeSets.get(cs.id).status).toBe(
        cs.planId === lean ? "conflict" : "proposed",
      );
  });

  it("a failure inside the transaction rolls back the plans already written", async () => {
    const { copy, lean } = household();
    const p = (await proposeRest({ planIds: ["plan-main", copy, lean] })).json;
    const before = snapshot();
    const write = h.services.plans.write.bind(h.services.plans);
    let n = 0;
    h.services.plans.write = ((id: string, ...rest: [any, any]) => {
      if (++n === 3) throw new Error("disk full");
      return write(id, ...rest);
    }) as typeof h.services.plans.write;
    const r = await h.call(`/api/v1/change-set-groups/${p.groupId}/apply`, { method: "POST" });
    expect(r.status).toBe(500);
    h.services.plans.write = write;
    expect(snapshot()).toBe(before);
    for (const cs of p.changeSets) expect(h.services.changeSets.get(cs.id).status).toBe("proposed");
  });

  it("discards the group", async () => {
    household();
    const p = (await proposeRest({})).json;
    const before = snapshot();
    const r = await h.call(`/api/v1/change-set-groups/${p.groupId}/discard`, { method: "POST" });
    expect(r.status).toBe(200);
    expect(r.json.changeSets.map((c: any) => c.status)).toEqual(
      p.changeSets.map(() => "discarded"),
    );
    expect(snapshot()).toBe(before);
    const apply = await h.call(`/api/v1/change-set-groups/${p.groupId}/apply`, { method: "POST" });
    expect(apply.json.error.code).toBe("CHANGESET_NOT_PROPOSED");
    expect(
      (await h.call(`/api/v1/change-set-groups/csg_nope/apply`, { method: "POST" })).status,
    ).toBe(404);
  });

  it("a branch following a targeted plan takes the change from it, once", async () => {
    household();
    const p = h.services.plans;
    const follows = p.createBranch("plan-main", { name: "Follows main" }, actor);
    const pinned = p.createBranch("plan-main", { name: "Pinned", pinParentVersion: true }, actor);
    const prop = (await proposeRest({})).json;
    expect(prop.inherited).toEqual([
      { planId: follows.id, planName: "Follows main", viaPlanId: "plan-main" },
    ]);
    expect(prop.changeSets.map((c: any) => c.planId)).toContain(pinned.id);
    expect(prop.changeSets.map((c: any) => c.planId)).not.toContain(follows.id);
    const r = await h.call(`/api/v1/change-set-groups/${prop.groupId}/apply`, { method: "POST" });
    expect(r.status).toBe(200);
    for (const id of [follows.id, pinned.id, "plan-main"])
      expect(
        p.get(id).income.filter((i) => i.id === "inc-deposit-refund"),
        id,
      ).toHaveLength(1);
  });
});

describe("one change set per plan, applied one by one (the pre-group pattern)", () => {
  it("a branch that already took the edit from its parent says so instead of 'propose it again'", async () => {
    const p = h.services.plans;
    const follows = p.createBranch("plan-main", { name: "Follows main" }, actor);
    const cs = h.services.changeSets;
    const onMain = cs.propose(
      "plan-main",
      { ops: [REFUND], summary: "Deposit refund", preview: false },
      actor,
    );
    const onBranch = cs.propose(
      follows.id,
      { ops: [REFUND], summary: "Deposit refund", preview: false },
      actor,
    );
    cs.apply(onMain.id, actor);
    let err: any;
    try {
      cs.apply(onBranch.id, actor);
    } catch (e) {
      err = e;
    }
    expect(err?.code).toBe("CHANGESET_CONFLICT");
    expect(err.details).toMatchObject({ followsPlanId: "plan-main" });
    expect(err.message).toMatch(/branch that follows plan plan-main/);
    expect(err.message).toMatch(/already has it/);
    // The branch got the edit once, through its parent.
    expect(p.get(follows.id).income.filter((i) => i.id === "inc-deposit-refund")).toHaveLength(1);
    expect(cs.get(onBranch.id).status).toBe("conflict");
  });

  it("a plan someone else edited keeps the plain 'propose it again' conflict", async () => {
    const cs = h.services.changeSets;
    const first = cs.propose(
      "plan-main",
      { ops: [REFUND], summary: "Deposit refund", preview: false },
      actor,
    );
    const second = cs.propose(
      "plan-main",
      { ops: [MORE_TRAVEL], summary: "Travel", preview: false },
      actor,
    );
    cs.apply(first.id, actor);
    let err: any;
    try {
      cs.apply(second.id, actor);
    } catch (e) {
      err = e;
    }
    expect(err?.code).toBe("CHANGESET_CONFLICT");
    expect(err.details?.followsPlanId).toBeUndefined();
    expect(err.message).toMatch(/propose it again/);
  });
});

describe("the MCP tools", () => {
  it("allPlans: one call proposes, the shared changes once and each plan's before/after", async () => {
    const { active } = household();
    await connect();
    const out = await tool("propose_change_set", {
      allPlans: true,
      ops: [REFUND],
      summary: "Deposit refund",
    });
    expect(out.isError).toBeUndefined();
    expect(Object.keys(out)).toEqual(["groupId", "status", "summary", "changes", "plans", "next"]);
    expect(out.changes).toEqual([expect.stringContaining("Deposit refund")]);
    expect(out.plans).toHaveLength(active.length);
    expect(Object.keys(out.plans[0])).toEqual([
      "changeSetId",
      "planId",
      "planName",
      "baseVersion",
      "before",
      "after",
    ]);
    expect(out.plans.map((x: any) => x.planName)).toContain("Lean");
    const applied = await tool("apply_change_set", { groupId: out.groupId });
    expect(applied.status).toBe("applied");
    expect(applied.plans).toHaveLength(active.length);
    for (const id of active)
      expect(h.services.plans.get(id).income.some((i) => i.id === "inc-deposit-refund")).toBe(true);
  });

  it("changes that differ by plan are listed per plan", async () => {
    const { copy } = household();
    h.services.plans.patch(
      copy,
      [{ op: "replace", path: "/expenses/[id=exp-travel]/amount/value", value: 1 }],
      undefined,
      actor,
    );
    await connect();
    const out = await tool("propose_change_set", {
      planIds: ["plan-main", copy],
      ops: [MORE_TRAVEL],
      summary: "More travel",
    });
    expect(out.changes).toBeUndefined();
    expect(out.plans[0].changes).not.toEqual(out.plans[1].changes);
  });

  it("reports each independent proposal's status after a batch decision", async () => {
    const { copy, lean } = household();
    await connect();
    const ids = [];
    for (const planId of [copy, lean, "plan-main"]) {
      const proposal = await tool("propose_change_set", {
        planId,
        ops: [REFUND],
        summary: "Refund",
      });
      ids.push(proposal.id);
    }
    await tool("apply_change_set", { changeSetIds: ids.slice(0, 2) });
    for (const [index, planId] of [copy, lean, "plan-main"].entries()) {
      expect(await tool("get_change_set", { changeSetId: ids[index] })).toMatchObject({
        id: ids[index],
        planId,
        status: index === 2 ? "proposed" : "applied",
      });
    }
    await tool("discard_change_set", { changeSetId: ids[2] });
    expect(await tool("get_change_set", { changeSetId: ids[2] })).toMatchObject({
      status: "discarded",
    });
  });

  it("planIds with changeSetIds apply and discard", async () => {
    const { copy, lean } = household();
    await connect();
    const a = await tool("propose_change_set", {
      planIds: [copy, lean],
      ops: [REFUND],
      summary: "x",
    });
    const ids = a.plans.map((x: any) => x.changeSetId);
    const d = await tool("discard_change_set", { changeSetIds: ids });
    expect(d.changeSets.map((c: any) => c.status)).toEqual(["discarded", "discarded"]);
    const b = await tool("propose_change_set", {
      planIds: [copy, lean],
      ops: [REFUND],
      summary: "x",
    });
    const ap = await tool("apply_change_set", {
      changeSetIds: b.plans.map((x: any) => x.changeSetId),
    });
    expect(ap.plans.map((x: any) => x.planId)).toEqual([copy, lean]);
  });

  it("a conflict and a failing plan come back named; giving two targets is refused", async () => {
    const { copy, lean } = household();
    await connect();
    const both = await tool("propose_change_set", {
      planId: "plan-main",
      planIds: [copy],
      ops: [REFUND],
      summary: "x",
    });
    expect(both.error).toMatchObject({ code: "VALIDATION" });
    const p = await tool("propose_change_set", {
      planIds: [copy, lean],
      ops: [REFUND],
      summary: "x",
    });
    h.services.plans.patch(
      copy,
      [{ op: "replace", path: "/name", value: "Copy 2" }],
      undefined,
      actor,
    );
    const r = await tool("apply_change_set", { groupId: p.groupId });
    expect(r.error.code).toBe("CHANGESET_CONFLICT");
    expect(r.error.message).toContain(`Copy 2 (${copy})`);
    expect(r.error.hint).toContain("discard_change_set");
    expect(h.services.plans.get(lean).income.some((i) => i.id === "inc-deposit-refund")).toBe(
      false,
    );
    const dup = await tool("propose_change_set", {
      planIds: [lean, lean],
      ops: [MORE_TRAVEL, MORE_TRAVEL],
      summary: "x",
    });
    expect(dup.plans).toHaveLength(1);
    h.services.plans.patch(
      lean,
      [{ op: "remove", path: "/expenses/[id=exp-travel]" }],
      undefined,
      actor,
    );
    const fail = await tool("propose_change_set", {
      allPlans: true,
      ops: [MORE_TRAVEL],
      summary: "x",
    });
    expect(fail.error.code).toBe("CHANGESET_PLANS_FAILED");
    expect(fail.error.details.failures.map((f: any) => f.planName)).toEqual(["Lean"]);
    expect(fail.error.hint).toContain("planIds");
  });

  it("a single planId behaves and answers as before", async () => {
    await connect();
    const out = await tool("propose_change_set", {
      planId: "plan-main",
      ops: [MORE_TRAVEL],
      summary: "More travel",
    });
    expect(Object.keys(out)).toEqual([
      "id",
      "planId",
      "baseVersion",
      "status",
      "summary",
      "changes",
      "before",
      "after",
      "next",
    ]);
    expect(h.services.changeSets.get(out.id).groupId).toBeUndefined();
    const noPlan = await tool("propose_change_set", {
      ops: [MORE_TRAVEL],
      summary: "default plan",
    });
    expect(noPlan.planId).toBe("plan-main");
    expect(await tool("apply_change_set", { changeSetId: out.id })).toEqual({
      changeSetId: out.id,
      status: "applied",
      planId: "plan-main",
      newVersion: 2,
    });
    expect(await tool("discard_change_set", { changeSetId: noPlan.id })).toEqual({
      changeSetId: noPlan.id,
      status: "discarded",
    });
  });
});

it("lists pins and applies one recurring receipt across six selected plans after a conflict, preserving the control", async () => {
  const plans = h.services.plans;
  const main = plans.createBranch("plan-main", { name: "Selected" }, actor);
  plans.setMain(main.id, undefined, actor);
  const pins = Array.from("ABCDE", (name) =>
    plans.createBranch(main.id, { name, pinParentVersion: true }, actor),
  );
  const ids = [main.id, ...pins.map((p) => p.id)];
  const control = plans.get("plan-main");
  await connect();
  const list = await tool("list_plans", { householdId: HH });
  for (const plan of [main, ...pins]) {
    const full = await tool("get_plan", { planId: plan.id, detail: "full" });
    expect(list.find((p: any) => p.id === plan.id)).toMatchObject({
      isMain: plan.id === main.id,
      branchOf: full.lineage.parentPlanId,
      parentVersion: full.lineage.parentVersion,
      startingConditions: "live",
    });
  }
  const receipt = {
    ...REFUND,
    value: {
      ...REFUND.value,
      change: { kind: "none" },
      recurrence: { yearsBetween: 1, until: { kind: "date", date: "2037-01" } },
    },
  };
  const propose = async () => (await proposeRest({ planIds: ids, ops: [receipt] })).json.groupId;
  const apply = (id: string) => h.call(`/api/v1/change-set-groups/${id}/apply`, { method: "POST" });
  const group = await propose();
  plans.patch(
    pins[3]!.id,
    [{ op: "replace", path: "/name", value: "Concurrent edit" }],
    undefined,
    actor,
  );
  const before = snapshot();
  expect((await apply(group)).status).toBe(409);
  expect(snapshot()).toBe(before);
  const fresh = await propose();
  expect((await apply(fresh)).status).toBe(200);
  expect((await apply(fresh)).json.error.code).toBe("CHANGESET_NOT_PROPOSED");
  expect(plans.get("plan-main")).toEqual(control);
  expect(plans.get(pins[3]!.id).name).toBe("Concurrent edit");
  for (const id of ids)
    expect(plans.get(id).income.filter((i) => i.id === receipt.value.id)).toHaveLength(1);
});
