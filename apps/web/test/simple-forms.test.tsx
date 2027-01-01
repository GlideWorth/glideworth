import { useState } from "react";
/**
 * Item forms in Simple view: name, amount, how often, currency, starts and ends up front; every
 * other field inside "More options", which counts the hidden settings that differ from a new item's
 * defaults and opens itself while a hidden field has an error. Detailed shows every field as before.
 */
import { createSampleDocument } from "@glideworth/core/samples";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { JARGON } from "./jargon";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  changedHidden,
  hiddenHasError,
  sameValue,
} from "../src/features/plan-editor/components/more-options";
import { ScopeProvider } from "../src/features/plan-editor/components/form";
import { timeContext } from "../src/features/plan-editor/state/resolve";
import { PlanIdContext } from "../src/features/plan-editor/components/plan-context";
import { EventSheet, useAddEvent } from "../src/features/plan-editor/sections/events";
import { FlowSheet } from "../src/features/plan-editor/sections/flows";
import { newExpense, newFlow, newIncome } from "../src/features/plan-editor/state/defaults";
import {
  editPlan,
  loadDocument,
  resetEditorStore,
  useEditorStore,
} from "../src/features/plan-editor/state/doc-store";
import { NO_ISSUES } from "../src/features/plan-editor/state/validation";

let view: "simple" | "detailed" = "simple";
vi.mock("../src/lib/view-mode", () => ({
  useViewMode: () => ({ mode: view, chosen: true, setMode: () => {} }),
}));

afterEach(() => cleanup());
beforeEach(() => {
  resetEditorStore();
  loadDocument(createSampleDocument(), "sample");
});

const draft = () => useEditorStore.getState().draft!;
const plan = () => draft().plans.find((p) => p.isMain)!;
const ctx = () => ({ household: draft().household, finances: draft().finances });

function addExpense(change: (e: ReturnType<typeof newExpense>) => object = (e) => e): string {
  const e = { ...newExpense("travel", ctx()), name: "Trips" };
  const made = change(e) as typeof e;
  editPlan(plan().id, (p) => ({ ...p, expenses: [...p.expenses, made] }), "Add");
  return made.id;
}

function show(node: React.ReactNode) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PlanIdContext.Provider value={plan().id}>{node}</PlanIdContext.Provider>
    </QueryClientProvider>,
  );
}

const SHOWN = ["Name", "Amount", "How often", "Currency"];
const HIDDEN = ["Type", "Owner", "Rises with", "Notes"];

describe("Simple view: spending and income forms", () => {
  it("shows name, amount, how often, currency, starts and ends; the rest is folded", () => {
    view = "simple";
    const id = addExpense();
    show(<EventSheet kind="expense" id={id} onClose={() => {}} />);
    for (const name of SHOWN) expect(screen.getAllByLabelText(name).length).toBeGreaterThan(0);
    expect(screen.getByRole("combobox", { name: "Starts: reference" })).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Ends: reference" })).toBeTruthy();
    for (const name of HIDDEN) expect(screen.queryByLabelText(name)).toBeNull();
    expect(screen.queryByText("Repeat this event")).toBeNull();

    const more = screen.getByRole("button", { name: /^More options/ });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    // A new item has nothing changed from its defaults.
    expect(more.textContent).not.toMatch(/changed/);
    fireEvent.click(more);
    expect(more.getAttribute("aria-expanded")).toBe("true");
    for (const name of HIDDEN) expect(screen.getAllByLabelText(name).length).toBeGreaterThan(0);
    expect(screen.getByText("Repeat this event")).toBeTruthy();
  });

  it("says how many hidden settings differ from a new item's", () => {
    view = "simple";
    const id = addExpense((e) => ({
      ...e,
      notes: "Two trips a year",
      recurrence: {
        yearsBetween: 2,
        scalingRate: 0,
        until: { kind: "planEnd", offsetMonths: 0 },
        keepLast: false,
      },
    }));
    show(<EventSheet kind="expense" id={id} onClose={() => {}} />);
    expect(screen.getByRole("button", { name: /^More options/ }).textContent).toContain(
      "2 settings changed",
    );
  });

  it("opens itself when a hidden field has an error", () => {
    view = "simple";
    const id = addExpense((e) => ({
      ...e,
      recurrence: {
        yearsBetween: -1,
        scalingRate: 0,
        until: { kind: "planEnd", offsetMonths: 0 },
        keepLast: false,
      },
    }));
    show(<EventSheet kind="expense" id={id} onClose={() => {}} />);
    const more = screen.getByRole("button", { name: /^More options/ });
    expect(more.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Open because a field below needs fixing.")).toBeTruthy();
    expect(screen.getByText("Repeat this event")).toBeTruthy();
  });

  it("a one-off shows when it happens and no end", () => {
    view = "simple";
    const id = addExpense((e) => ({
      ...e,
      frequency: "once",
      range: { ...e.range, end: { kind: "never" } },
    }));
    show(<EventSheet kind="expense" id={id} onClose={() => {}} />);
    expect(screen.getByRole("combobox", { name: "Happens: reference" })).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Ends: reference" })).toBeNull();
  });

  it("folding changes no stored value", () => {
    view = "simple";
    const id = addExpense((e) => ({ ...e, notes: "Kept" }));
    const before = structuredClone(plan().expenses.find((e) => e.id === id));
    show(<EventSheet kind="expense" id={id} onClose={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /^More options/ }));
    fireEvent.click(screen.getByRole("button", { name: /^More options/ }));
    expect(plan().expenses.find((e) => e.id === id)).toEqual(before);
  });
});

describe("Detailed view is unchanged", () => {
  it("income and spending forms show every field with no fold", () => {
    view = "detailed";
    const id = addExpense();
    show(<EventSheet kind="expense" id={id} onClose={() => {}} />);
    for (const name of [...SHOWN, ...HIDDEN])
      expect(screen.getAllByLabelText(name).length).toBeGreaterThan(0);
    expect(screen.getByText("Repeat this event")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^More options/ })).toBeNull();
    expect(screen.getByText("Expense · Travel", { exact: false })).toBeTruthy();
  });

  it("the saving form shows every field with no fold", () => {
    view = "detailed";
    const fl = plan().flows.find((f) => f.kind === "contribution")!;
    show(<FlowSheet id={fl.id} onClose={() => {}} />);
    expect(screen.getAllByLabelText("Owner").length).toBeGreaterThan(0);
    expect(screen.getByText("Always fund")).toBeTruthy();
    expect(screen.getByText("Employer contributes")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^More options/ })).toBeNull();
  });
});

describe("Simple view: saving form", () => {
  it("keeps the account, how much and the dates up front; folds the rest", () => {
    view = "simple";
    const fl = plan().flows.find((f) => f.kind === "contribution")!;
    show(<FlowSheet id={fl.id} onClose={() => {}} />);
    expect(screen.getAllByLabelText("Name").length).toBeGreaterThan(0);
    expect(screen.getByRole("combobox", { name: "Account" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "How much" })).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Starts: reference" })).toBeTruthy();
    expect(screen.queryByText("Always fund")).toBeNull();
    expect(screen.queryByText("Employer contributes")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^More options/ }));
    expect(screen.getByText("Always fund")).toBeTruthy();
    expect(screen.getByText("Employer contributes")).toBeTruthy();
  });
});

describe("plain words in the Simple forms", () => {
  it("spending, income and saving forms show no unexplained jargon", () => {
    view = "simple";
    const fl = plan().flows.find((f) => f.kind === "contribution")!;
    const income = plan().income[0]!;
    for (const node of [
      <EventSheet key="e" kind="expense" id={addExpense()} onClose={() => {}} />,
      <EventSheet key="i" kind="income" id={income.id} onClose={() => {}} />,
      <FlowSheet key="f" id={fl.id} onClose={() => {}} />,
    ]) {
      show(node);
      const text = screen.getByRole("dialog").textContent ?? "";
      for (const term of JARGON) expect(text, String(term)).not.toMatch(term);
      cleanup();
    }
  });
});

describe("what counts as changed", () => {
  it("compares stored values, ignoring key order and absent keys", () => {
    expect(sameValue({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 })).toBe(true);
    expect(sameValue({ a: 1, b: undefined }, { a: 1 })).toBe(true);
    expect(sameValue([1, 2], [2, 1])).toBe(false);
  });

  it("counts hidden fields only, down into a partly shown object", () => {
    const d = newIncome("salary", ctx(), plan());
    const item = {
      ...d,
      name: "Other name",
      amount: { value: 1, basis: "nominal" as const },
      owner: "joint",
      range: { ...d.range, start: { kind: "never" as const }, endInclusive: !d.range.endInclusive },
    };
    const shown = ["name", "amount", "range.start", "range.end"];
    expect(changedHidden(item, d, shown).sort()).toEqual(["owner", "range.endInclusive"]);
  });

  it("a new saving flow has nothing changed", () => {
    const d = newFlow("contribution", ctx(), plan());
    expect(changedHidden({ ...d, id: "other" }, d, ["name"])).toEqual([]);
  });

  it("an error on a shown field does not force the fold open", () => {
    const issues = (path: string) => ({ ...NO_ISSUES, all: [{ path, message: "x" }], count: 1 });
    expect(hiddenHasError(issues("amount.value"), ["amount"])).toBe(false);
    expect(hiddenHasError(issues("recurrence.yearsBetween"), ["amount"])).toBe(true);
  });
});

it("previews a fixed yearly lump sum without resetting the amount or its basis", () => {
  view = "simple";
  const id = addExpense((e) => ({
    ...e,
    amount: { value: 1250, basis: "nominal" },
    change: { kind: "none" },
    range: {
      start: { kind: "date", date: "2027-01", offsetMonths: 0 },
      end: { kind: "date", date: "2027-02", offsetMonths: 0 },
      endInclusive: false,
    },
    frequency: "yearly",
  }));
  show(
    <ScopeProvider
      value={{
        people: draft().household.people,
        accounts: [],
        milestones: plan().milestones,
        tctx: timeContext(draft(), plan()),
      }}
    >
      <EventSheet kind="expense" id={id} onClose={() => {}} />
    </ScopeProvider>,
  );
  expect(screen.getByText(/prorated/i)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Yearly lump sum" }));
  const event = plan().expenses.find((e) => e.id === id)!;
  expect(event).toMatchObject({
    frequency: "once",
    amount: { value: 1250, basis: "nominal" },
    recurrence: { yearsBetween: 1 },
  });
  const count = screen.getByLabelText("Number of payments");
  fireEvent.change(count, { target: { value: "10" } });
  fireEvent.blur(count);
  expect(screen.getByText(/Next payment.*2028.*Final payment.*2036/)).toBeTruthy();
  expect(plan().expenses.find((e) => e.id === id)?.recurrence?.until).toEqual({
    kind: "date",
    date: "2027-01",
    offsetMonths: 120,
  });
});

it("shows the growth anchor and country-dependent deferral for a nominal state pension", () => {
  view = "detailed";
  const pension = {
    ...newIncome("state-pension", ctx()),
    country: "DE",
    amount: { value: 500, basis: "nominal" as const },
  };
  editPlan(plan().id, (p) => ({ ...p, income: [...p.income, pension] }), "Add pension");
  show(<EventSheet kind="income" id={pension.id} onClose={() => {}} />);
  expect(screen.getByText("Grow from today")).toBeTruthy();
  expect(screen.getByText(/Automatic where modelled/)).toBeTruthy();
  expect(screen.queryByText(/UK deferral|2025\/26/)).toBeNull();
  expect(screen.getByText(/No uplift.*policy delay/)).toBeTruthy();
});

it.each(["income", "expense"] as const)(
  "edits the %s copy after duplication, leaving the original alone",
  (kind) => {
    view = "simple";
    const field = kind === "income" ? "income" : "expenses";
    const original = plan()[field][0]!;
    function Editor() {
      const [id, setId] = useState(original.id);
      return <EventSheet kind={kind} id={id} onOpenCopy={setId} onClose={() => {}} />;
    }
    show(<Editor />);
    fireEvent.click(screen.getByRole("button", { name: "Duplicate" }));
    const name = screen.getByLabelText("Name") as HTMLInputElement;
    expect(name.value).toBe(original.name + " (copy)");
    fireEvent.change(name, { target: { value: "After leave" } });
    expect(plan()[field].at(-1)?.name).toBe("After leave");
    expect(plan()[field][0]).toEqual(original);
  },
);

it("keeps a valid name when the original is already at the schema limit", () => {
  view = "simple";
  const id = addExpense((e) => ({ ...e, name: "A".repeat(120) }));
  show(<EventSheet kind="expense" id={id} onClose={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "Duplicate" }));
  expect(plan().expenses.at(-1)!.name).toEqual("A".repeat(113) + " (copy)");
});

it.each([
  ["income", "inheritance"],
  ["income", "salary"],
  ["expense", "living"],
] as const)("never inserts sample money for a new %s %s", (kind, type) => {
  function Add() {
    const add = useAddEvent();
    return (
      <button type="button" onClick={() => add(kind, type)}>
        Create entry
      </button>
    );
  }
  show(<Add />);
  fireEvent.click(screen.getByRole("button", { name: "Create entry" }));
  const created = (kind === "income" ? plan().income : plan().expenses).at(-1)!;
  expect(created.type).toBe(type);
  expect(created.amount.value).toBe(0);
});

it.each(["contribution", "debtPaydown", "transfer"] as const)(
  "starts a new %s without a scheduled example payment",
  (kind) => {
    const flow = newFlow(kind, ctx(), plan());
    const method = flow.kind === "transfer" ? flow.amount : flow.method;
    expect(method).toMatchObject({ kind: "amount", amount: { value: 0 } });
  },
);
