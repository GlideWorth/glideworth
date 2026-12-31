import { withdrawalAccess, parseMonth, buildSimulationInput, simulate } from "@glideworth/core";
import { createSampleDocument, createUkSampleDocument } from "@glideworth/core/samples";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AccountBehaviourEditor } from "../src/features/finances/account-behaviour";
import { ScopeProvider } from "../src/features/plan-editor/components/form";
import { PlanIdContext } from "../src/features/plan-editor/components/plan-context";
import { EventSheet } from "../src/features/plan-editor/sections/events";
import { newIncome } from "../src/features/plan-editor/state/defaults";
import {
  editHousehold,
  loadDocument,
  resetEditorStore,
  useEditorStore,
} from "../src/features/plan-editor/state/doc-store";
import { timeContext } from "../src/features/plan-editor/state/resolve";

vi.mock("../src/lib/view-mode", () => ({ useViewMode: () => ({ mode: "simple" }) }));
afterEach(() => {
  cleanup();
  resetEditorStore();
});

function show(doc: ReturnType<typeof createSampleDocument>, node: React.ReactNode) {
  const plan = doc.plans[0]!;
  loadDocument(doc, "sample");
  const client = new QueryClient();
  client.setQueryData(["workspace"], { doc, source: "sample" });
  render(
    <QueryClientProvider client={client}>
      <PlanIdContext.Provider value={plan.id}>
        <ScopeProvider
          value={{
            people: doc.household.people,
            accounts: [],
            milestones: plan.milestones,
            tctx: timeContext(doc, plan),
          }}
        >
          {node}
        </ScopeProvider>
      </PlanIdContext.Provider>
    </QueryClientProvider>,
  );
}

it.each([false, true])("shows the first eligible period with fiscal alignment %s", (fiscal) => {
  for (const age of [57, 58, 60])
    for (const later of [false, true]) {
      const doc = createUkSampleDocument();
      doc.household.people[0]!.birthMonth = "1977-01";
      doc.plans[0]!.assumptions.yearAlignment = fiscal
        ? { kind: "fiscal", startMonth: 4 }
        : { kind: "calendar" };
      const account = doc.finances.accounts.find((a) => a.id === "uk-workplace")!;
      const value = account.behaviour;
      value.earlyWithdrawal = { ...value.earlyWithdrawal, enabled: false, qualifiedAge: age };
      value.withdrawals = later
        ? { kind: "from", ref: { kind: "date", date: "2035-01", offsetMonths: 0 } }
        : { kind: "afterQualifiedAge" };
      // Leave just the workplace pension to meet the sample spending, with no salary.
      const plan = doc.plans[0]!;
      plan.income = [];
      plan.flows = [];
      doc.finances.accounts.forEach((a) => {
        a.balance = a === account ? 500000 : 0;
      });
      const result = simulate(buildSimulationInput(doc, plan.id));
      const firstDraw = result.periods.find((p) =>
        p.accounts.some((a) => a.accountId === account.id && a.withdrawals > 0),
      );
      expect(firstDraw?.startMonth).toBe(`${later ? 2035 : 2034}-${fiscal ? "04" : "01"}`);
      show(
        doc,
        <AccountBehaviourEditor
          account={account}
          type={account.type}
          value={value}
          inheritGrowth=""
          inheritDividend=""
          onChange={() => {}}
        />,
      );
      expect(
        screen.getByLabelText<HTMLInputElement>(/qualifying age/i, { selector: "input" }).disabled,
      ).toBe(true);
      const hint = screen.getByText(/First eligible period/).textContent;
      expect(hint).toContain(later ? "Selected date" : "UK minimum pension age");
      expect(hint).toContain(`Jan ${later ? 2035 : 2034}`);
      expect(hint).toContain(
        `First eligible period starts ${fiscal ? "Apr" : "Jan"} ${later ? 2035 : 2034}`,
      );
      cleanup();
      resetEditorStore();
    }
});

it("starts an age end date with the second earner", async () => {
  Element.prototype.scrollIntoView ??= () => undefined;
  const doc = createSampleDocument();
  doc.household.people[1]!.birthMonth = "1971-01";
  const salary = newIncome("salary", doc);
  salary.owner = doc.household.people[1]!.id;
  doc.plans[0]!.income.push(salary);
  show(doc, <EventSheet kind="income" id={salary.id} onClose={() => {}} />);
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Ends: reference" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: "Age" }));
  expect(
    useEditorStore.getState().draft!.plans[0]!.income.find((e) => e.id === salary.id)!.range.end,
  ).toMatchObject({ kind: "age", personId: salary.owner });
  const age = screen.getByLabelText("Ends: age");
  fireEvent.change(age, { target: { value: "62" } });
  fireEvent.blur(age);
  expect(screen.getByText(/Last active month.*Dec 2032/)).toBeTruthy();
  fireEvent.keyDown(screen.getByLabelText("Ends: person"), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: doc.household.people[0]!.name }));
  expect(
    useEditorStore.getState().draft!.plans[0]!.income.find((e) => e.id === salary.id)!.range.end,
  ).toMatchObject({ personId: doc.household.people[0]!.id, age: 62 });
});

function pension(country?: string, currency?: string, rate?: number, override?: number) {
  const doc = createUkSampleDocument();
  const event = newIncome("pension", doc);
  event.country = country;
  event.currency = currency;
  event.amount.value = 30000;
  doc.finances.fxRates =
    rate === undefined ? [] : [{ from: "USD", to: "GBP", rate, annualDrift: 0 }];
  const plan = doc.plans[0]!;
  plan.assumptions.fxRates =
    override === undefined ? [] : [{ from: "GBP", to: "USD", rate: override, annualDrift: 0 }];
  plan.income.push(event);
  show(doc, <EventSheet kind="income" id={event.id} onClose={() => {}} />);
}
it("updates the base amount as the household rate changes and returns to its original value", () => {
  pension("US", "USD", 0.8);
  expect(screen.getByLabelText("Source country")).toBeTruthy();
  for (const [rate, amount] of [
    [0.8, 24000],
    [0.7, 21000],
    [0.8, 24000],
  ] as const) {
    act(() =>
      editHousehold(
        (h) => ({
          ...h,
          finances: { ...h.finances, fxRates: [{ from: "USD", to: "GBP", rate, annualDrift: 0 }] },
        }),
        "Change rate",
      ),
    );
    const hint = screen.getByText(/1 USD =/).textContent;
    expect(hint).toContain(`1 USD = ${rate} GBP`);
    expect(hint).toContain("30,000");
    expect(hint).toContain(amount.toLocaleString("en-GB"));
    expect(hint).toContain("Household rate");
    expect(screen.getByText(/no separate United States tax line/)).toBeTruthy();
  }
});
it("keeps a domestic source with a foreign denomination and inverse override", () => {
  pension(undefined, "USD", 0.7, 1.25);
  expect(screen.getByText(/1 USD = 0.8 GBP/).textContent).toContain("This plan only");
  expect(screen.getByLabelText("Source country").textContent).toContain("United Kingdom");
});
it("explains a foreign source even when paid in pounds", () => {
  pension("US");
  expect(screen.getByText(/no separate United States tax line/)).toBeTruthy();
  expect(screen.queryByText(/1 USD =/)).toBeNull();
});
it.each([undefined, 0])("offers no conversion at rate %s", (rate) => {
  pension(undefined, "USD", rate);
  expect(screen.getByLabelText("GBP per USD")).toBeTruthy();
  expect(screen.queryByText(/Household rate/)).toBeNull();
});

it("names exemptions and stores the selected jurisdiction", async () => {
  Element.prototype.scrollIntoView ??= () => undefined;
  pension("US", "USD", 0.8);
  fireEvent.click(screen.getByRole("button", { name: /^More options/ }));
  fireEvent.keyDown(screen.getByLabelText("Exempt in"), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: /^US state income tax/ }));
  expect(useEditorStore.getState().draft!.plans[0]!.income.at(-1)!.tax.exemptIn).toEqual([
    "us-state",
  ]);
  expect(screen.getByText(/^US state income tax/)).toBeTruthy();
});
it("does not fall back to a household rate when a plan override is zero", () => {
  pension("US", "USD", 0.8, 0);
  expect(screen.getByText(/Enter a positive USD exchange rate/)).toBeTruthy();
  expect(screen.queryByText(/1 USD =/)).toBeNull();
});

it("shows a temporary closure and respects an enabled age rule", () => {
  const doc = createUkSampleDocument();
  const plan = doc.plans[0]!;
  plan.assumptions.yearAlignment = { kind: "fiscal", startMonth: 4 };
  doc.household.people[0]!.birthMonth = "1972-01";
  const account = doc.finances.accounts.find((a) => a.id === "uk-workplace")!;
  account.behaviour.withdrawals = { kind: "afterQualifiedAge" };
  const preview = () =>
    withdrawalAccess(doc.household, account, plan.assumptions, timeContext(doc, plan));
  expect(preview()).toMatchObject({
    first: parseMonth("2027-04"),
    paused: parseMonth("2028-04"),
    resumed: parseMonth("2029-04"),
  });
  account.behaviour.earlyWithdrawal = { enabled: true, qualifiedAge: 60, penaltyRate: 0.1 };
  expect(preview()).toMatchObject({ first: parseMonth("2032-04"), paused: null });
});
