import { buildSimulationInput, createBranch, type PatchOp, simulate } from "@glideworth/core";
import { createSampleDocument } from "@glideworth/core/samples";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Comparison } from "../src/features/dashboard/decision/compare";
import type { DecisionMessage } from "../src/features/dashboard/decision/decision.worker";
import { decisionOptions } from "../src/features/dashboard/decision/options";
import { RetirementDecision } from "../src/features/dashboard/decision/retirement-decision";
import { saveDecision } from "../src/features/dashboard/decision/save";
import { loadDemoDocument } from "../src/features/demo/demo-data";
import { resetEditorStore } from "../src/features/plan-editor/state/doc-store";
import { DEMO_KEYS, setDemoModeForTests } from "../src/lib/demo";
import type { Workspace } from "../src/lib/workspace";
import { useUi } from "../src/stores/ui";
import { mockFetch } from "./cloud-helpers";
import { JARGON, plainText } from "./jargon";

vi.mock("@tanstack/react-router", async (original) =>
  (await import("./cloud-helpers")).routerMock(original as never),
);

const doc = createSampleDocument();
const plan = doc.plans[0]!;
const input = buildSimulationInput(doc, plan.id);
const result = simulate(input);
const decision = decisionOptions(input, result);
if (typeof decision === "string") throw new Error(decision);
const data: Comparison = {
  scenarios: 100,
  seed: 18,
  weak: 20,
  weakYears: 5,
  endMonth: "2080-10",
  notes: [],
  flexStart: decision.flexStart,
  cuts: { affected: 23, medianMonthly: 225, medianMonths: 24, longestMonths: 48 },
  rows: decision.options.map((v) => ({
    ...v,
    funded: 85,
    medianEnd: 128_436,
    essentialsShort: 7,
    essentialsShortInWeakMarkets: 3,
  })),
};
const patch = data.rows.find((row) => row.choice === "later")!.patch;

const workers: FakeWorker[] = [];
class FakeWorker {
  constructor() {
    workers.push(this);
  }
  onmessage?: (event: { data: DecisionMessage }) => void;
  onerror?: () => void;
  terminate = vi.fn();
  postMessage = vi.fn();
  finish() {
    act(() => {
      this.onmessage?.({ data: { kind: "options", comparison: data } });
      this.onmessage?.({
        data: {
          kind: "done",
          spending: { target: 0.85, planned: 12, later: 379, uncertainty: 25 },
        },
      });
    });
  }
}

function cache(source: Workspace["source"]) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  client.setQueryData<Workspace>(["workspace"], { source, doc });
  return client;
}

function mount() {
  const qc = cache("sample");
  const tree = (i = input) => (
    <QueryClientProvider client={qc}>
      <RetirementDecision input={i} result={result} />
    </QueryClientProvider>
  );
  const view = render(tree());
  return { ...view, qc, update: (i: typeof input) => view.rerender(tree(i)) };
}

function click(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
}

beforeEach(() => {
  setDemoModeForTests(true);
  workers.length = 0;
  vi.stubGlobal("Worker", FakeWorker);
});
afterEach(() => {
  cleanup();
  useUi.getState().setReadOnly(false);
  useUi.getState().setHideAmounts(false);
  resetEditorStore();
  localStorage.removeItem(DEMO_KEYS.doc);
  setDemoModeForTests(false);
  vi.unstubAllGlobals();
});

describe("retirement comparison on the dashboard", () => {
  it("runs only on request, cancels immediately and rejects late replies and stale balances", () => {
    const view = mount();
    expect(workers).toHaveLength(0);
    click("Compare options");
    expect(workers[0]!.postMessage).toHaveBeenCalledWith(input);
    click("Cancel");
    expect(workers[0]!.terminate).toHaveBeenCalledOnce();
    click("Compare options");
    workers[0]!.finish();
    expect(screen.queryByText("As planned")).toBeNull();
    const edited = structuredClone(input);
    edited.finances.accounts[0]!.balance += 1;
    view.update(edited);
    expect(workers[1]!.terminate).toHaveBeenCalledOnce();
    workers[1]!.finish();
    expect(screen.queryByText("As planned")).toBeNull();
    click("Compare options");
    workers[2]!.finish();
    expect(screen.getByText("As planned")).toBeTruthy();
    // A branch can inherit edits while keeping the same plan version.
    const changed = structuredClone(edited);
    changed.plan.expenses[0]!.amount.value += 1;
    view.update(changed);
    expect(screen.queryByText("As planned")).toBeNull();
    click("Compare options");
    view.unmount();
    expect(workers[3]!.terminate).toHaveBeenCalledOnce();
  });

  it("presents the monthly difference, cut burden and essential shortfalls, and masks every amount", () => {
    const { container } = mount();
    click("Compare options");
    workers[0]!.finish();
    expect(container.textContent).toContain("About $367 more a month");
    expect(container.textContent).toContain("3 of 20 weak markets");
    expect(container.textContent).toContain("$225 a month for 2 years in total");
    expect(container.textContent).toContain("$128,436");
    for (const term of JARGON) expect(plainText(container), String(term)).not.toMatch(term);
    act(() => useUi.getState().setHideAmounts(true));
    expect(container.textContent).toContain("Monthly spending difference hidden");
    expect(container.textContent).toContain("amount hidden");
    expect(container.innerHTML).not.toMatch(/367|128,436|379|225|\$12|\$25/);
    act(() => useUi.getState().setReadOnly(true));
    expect(screen.queryByRole("button", { name: /Preview/ })).toBeNull();
  });

  it("lets the user preview, cancel, then save only the chosen patch as a local demo branch", async () => {
    const { calls } = mockFetch({});
    const { qc } = mount();
    click("Compare options");
    workers[0]!.finish();
    click("Preview flexible spending");
    expect(screen.getByRole("dialog").textContent).toContain("cut optional spending by 30%");
    click("Cancel");
    expect(qc.getQueryData<Workspace>(["workspace"])!.doc.plans).toHaveLength(doc.plans.length);
    click("Preview a year later");
    const panel = screen.getByRole("dialog");
    expect(panel.textContent).toContain("Move retirement from Mar 2041 to Mar 2042");
    expect(panel.textContent).toContain("this browser only");
    expect(localStorage.getItem(DEMO_KEYS.doc)).toBeNull();
    fireEvent.click(within(panel).getByRole("button", { name: "Save as branch" }));
    expect(await screen.findByRole("link", { name: "View branch" })).toBeTruthy();
    expect(calls).toEqual([]);
    const saved = loadDemoDocument();
    expect(saved.plans.slice(0, -1)).toEqual(doc.plans);
    const branch = saved.plans.at(-1)!;
    expect(branch.isMain).toBe(false);
    expect(branch.lineage?.parentPlanId).toBe(plan.id);
    expect(branch.milestones[0]!.criteria[0]).toMatchObject({ age: 58 });
    expect(branch.expenses).toEqual(plan.expenses);
    expect(branch.flexSpending).toEqual(plan.flexSpending);
  });

  it("uses one pinned branch request with a version precondition, and blocks stale submissions", async () => {
    setDemoModeForTests(false);
    const qc = cache("api");
    const { calls } = mockFetch({
      [`POST /api/v1/plans/${plan.id}/branches`]: ({ body }) =>
        createBranch(plan, {
          id: "created",
          pin: true,
          ...(body as { name: string; patch: PatchOp[] }),
        }),
    });
    await expect(saveDecision(qc, input, patch, "Another year")).resolves.toBe("created");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.body).toMatchObject({
      name: "Another year",
      pinParentVersion: true,
      patch: [{ op: "test", path: "/version", value: plan.version }, ...patch],
    });
    const stale = structuredClone(input);
    stale.plan.version++;
    await expect(saveDecision(qc, stale, patch, "Another year")).rejects.toThrow(
      /workspace changed/,
    );
    expect(calls).toHaveLength(1);
  });

  it("explains unsupported plans and worker failures without revealing underlying data", () => {
    const view = mount();
    click("Compare options");
    act(() => workers[0]!.onerror?.());
    expect(screen.getByRole("alert").textContent).toContain("background workers");
    click("Try again");
    const unsupported = structuredClone(input);
    unsupported.plan.income = [];
    view.update(unsupported);
    expect(screen.getByText(/Link the end of your pay/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Compare options" })).toBeNull();
    expect(workers[1]!.terminate).toHaveBeenCalledOnce();
  });
});
