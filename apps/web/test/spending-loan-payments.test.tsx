/**
 * The plan editor's Spending section lists mortgage and loan payments from Current finances as
 * read-only rows and counts them in its "a year today" figure. The projection pays these on its
 * own (realAssets.ts loanPayments, runDebts), so before this they were missing from the section.
 */
import {
  buildSimulationInput,
  type GlideworthDocument,
  type Plan,
  simulate,
} from "@glideworth/core";
import { createSampleDocument } from "@glideworth/core/samples";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ScopeProvider } from "../src/features/plan-editor/components/form";
import { PlanIdContext } from "../src/features/plan-editor/components/plan-context";
import { EventsSection } from "../src/features/plan-editor/sections/events";
import { loadDocument, resetEditorStore } from "../src/features/plan-editor/state/doc-store";
import { addMonths, monthsToPayoff } from "../src/features/plan-editor/state/finance-math";
import { loanPaymentRows, loanPaymentsNow } from "../src/features/plan-editor/state/loan-payments";
import { timeContext } from "../src/features/plan-editor/state/resolve";

afterEach(() => {
  cleanup();
});

/** The sample household (USD): a Home with a $2,480/mo mortgage and a $410/mo car loan. */
const sample = (): GlideworthDocument => createSampleDocument();
const mainOf = (doc: GlideworthDocument) => doc.plans.find((p) => p.isMain)!;

function withPlan(doc: GlideworthDocument, fn: (p: Plan) => Plan): GlideworthDocument {
  return { ...doc, plans: doc.plans.map((p) => (p.isMain ? fn(p) : p)) };
}

function rows(doc: GlideworthDocument, withProjection = false) {
  const plan = mainOf(doc);
  const result = withProjection ? simulate(buildSimulationInput(doc, plan.id)) : null;
  return loanPaymentRows({
    plan,
    finances: doc.finances,
    base: doc.household.currency,
    rates: [...(doc.finances.fxRates ?? []), ...(plan.assumptions.fxRates ?? [])],
    tctx: timeContext(doc, plan, result),
    result,
  });
}

const yearOf = (m: number) => Math.floor(m / 12);

describe("loan payment rows", () => {
  it("lists a financed property's loan with its payment and the projected payoff year", () => {
    const doc = sample();
    const home = rows(doc, true).find((r) => r.itemId === "ra-home")!;
    expect(home).toMatchObject({
      source: "asset",
      name: "Home mortgage",
      kindLabel: "Mortgage",
      monthly: 2_480,
      payingNow: true,
      yearlyInBase: 29_760,
    });
    // The loan's own schedule (balance 342,000 at 5.75% paying 2,480) clears it in late 2045;
    // the projection agrees.
    const months = monthsToPayoff(342_000, 0.0575, 2_480, "monthly")!;
    const expected = Number(addMonths(doc.finances.asOf, months).slice(0, 4));
    expect(home.end?.kind).toBe("month");
    expect(yearOf((home.end as { month: number }).month)).toBe(expected);
  });

  it("lists a standalone debt", () => {
    const car = rows(sample(), true).find((r) => r.itemId === "debt-car")!;
    expect(car).toMatchObject({
      source: "debt",
      name: "Car loan",
      kindLabel: "Car finance",
      monthly: 410,
      payingNow: true,
      yearlyInBase: 4_920,
    });
    expect(car.end?.kind).toBe("month");
  });

  it("keeps a foreign-currency debt in its own currency and converts the yearly figure with the plan's rate", () => {
    let doc = sample();
    doc = {
      ...doc,
      finances: {
        ...doc.finances,
        debts: doc.finances.debts.map((d) => ({ ...d, currency: "EUR" })),
      },
    };
    doc = withPlan(doc, (p) => ({
      ...p,
      assumptions: {
        ...p.assumptions,
        fxRates: [{ from: "EUR", to: "USD", rate: 1.1, annualDrift: 0 }],
      },
    }));
    const car = rows(doc).find((r) => r.itemId === "debt-car")!;
    expect(car.currency).toBe("EUR");
    expect(car.monthly).toBe(410);
    expect(car.yearlyInBase).toBeCloseTo(410 * 12 * 1.1, 6);
  });

  it("leaves a foreign-currency debt with no exchange rate out of the total rather than counting it 1:1", () => {
    const doc = sample();
    const r = rows({
      ...doc,
      finances: {
        ...doc.finances,
        debts: doc.finances.debts.map((d) => ({ ...d, currency: "JPY" })),
      },
    });
    expect(r.find((x) => x.itemId === "debt-car")!.yearlyInBase).toBeNull();
    expect(loanPaymentsNow(r)).toBe(29_760);
  });

  it("uses the plan's payment override for a debt", () => {
    const doc = withPlan(sample(), (p) => ({
      ...p,
      debtSettings: {
        "debt-car": { monthlyPaymentOverride: { value: 600, basis: "nominal" } },
      },
    }));
    const car = rows(doc, true).find((r) => r.itemId === "debt-car")!;
    expect(car.monthly).toBe(600);
    expect(car.yearlyInBase).toBe(7_200);
  });

  it("shows an item the plan leaves out, but does not count it", () => {
    const doc = withPlan(sample(), (p) => ({ ...p, excludedIds: [...p.excludedIds, "ra-home"] }));
    const r = rows(doc, true);
    const home = r.find((x) => x.itemId === "ra-home")!;
    expect(home.excluded).toBe(true);
    expect(home.payingNow).toBe(false);
    expect(loanPaymentsNow(r)).toBe(4_920);
  });

  it("says when a payment never clears the loan", () => {
    const doc = sample();
    const r = rows({
      ...doc,
      finances: {
        ...doc.finances,
        realAssets: doc.finances.realAssets.map((a) =>
          a.loan
            ? { ...a, loan: { ...a.loan, monthlyPayment: { value: 1_000, basis: "nominal" } } }
            : a,
        ),
      },
    });
    expect(r.find((x) => x.itemId === "ra-home")!.end).toEqual({ kind: "never" });
  });

  it("skips archived items and repaid loans", () => {
    const doc = sample();
    const r = rows({
      ...doc,
      finances: {
        ...doc.finances,
        realAssets: doc.finances.realAssets.map((a) => ({ ...a, archived: true })),
        debts: doc.finances.debts.map((d) => ({ ...d, balance: 0 })),
      },
    });
    expect(r).toEqual([]);
  });
});

// ------------------------------------------------------------------------------- component

function renderSpending(doc: GlideworthDocument, kind: "expense" | "income" = "expense") {
  resetEditorStore();
  loadDocument(doc, "sample");
  const plan = mainOf(doc);
  const scope = {
    people: doc.household.people,
    dependents: doc.household.dependents,
    milestones: plan.milestones,
    accounts: [],
    tctx: timeContext(doc, plan),
  };
  const Harness = () => (
    <PlanIdContext.Provider value={plan.id}>
      <ScopeProvider value={scope}>
        <EventsSection kind={kind} onOpen={() => {}} />
      </ScopeProvider>
    </PlanIdContext.Provider>
  );
  const root = createRootRoute({ component: Harness });
  const finances = createRoute({ getParentRoute: () => root, path: "/finances" });
  const router = createRouter({
    routeTree: root.addChildren([finances]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  const client = new QueryClient();
  client.setQueryData(["workspace"], { doc, source: "sample" });
  return render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe("Spending section", () => {
  beforeEach(() => {
    resetEditorStore();
  });

  it("lists each loan payment as a read-only row linked to Current finances", async () => {
    renderSpending(sample());
    const list = await screen.findByRole("list", { name: /Loan payments · from Current finances/ });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    const home = items[0]!;
    expect(home.textContent).toContain("Home mortgage");
    expect(home.textContent).toContain("$2,480");
    expect(home.textContent).toMatch(/until 2045/);
    // Read-only: no on/off switch and no actions menu; one link to where it is edited.
    expect(within(home).queryByRole("switch")).toBeNull();
    expect(within(home).queryByRole("button", { name: /Actions for/ })).toBeNull();
    const link = within(home).getByRole("link", { name: "Edit Home mortgage in Current finances" });
    expect(link.getAttribute("href")).toBe("/finances");
    expect(items[1]!.textContent).toContain("Car loan");
  });

  it("adds the payments to the yearly figure and says so", async () => {
    const doc = sample();
    renderSpending(doc);
    const plan = mainOf(doc);
    // Expenses active today in the sample: living costs $5,200/mo and travel $9,000/yr.
    const expenses = plan.expenses
      .filter((e) => e.name === "Living expenses" || e.name === "Travel")
      .reduce((s, e) => s + e.amount.value * (e.frequency === "monthly" ? 12 : 1), 0);
    expect(expenses).toBe(71_400);
    const loans = (2_480 + 410) * 12;
    const heading = await screen.findByRole("heading", { name: /^Expenses/ });
    expect(heading.textContent).toContain(
      `$${(expenses + loans).toLocaleString("en-US")} a year today for the lines below, including $${loans.toLocaleString("en-US")} of loan payments`,
    );
  });

  it("shows a foreign-currency loan in its own currency", async () => {
    const doc = sample();
    renderSpending({
      ...doc,
      finances: {
        ...doc.finances,
        debts: doc.finances.debts.map((d) => ({ ...d, currency: "EUR" })),
        fxRates: [{ from: "EUR", to: "USD", rate: 1.1, annualDrift: 0 }],
      },
    });
    const list = await screen.findByRole("list", { name: /Loan payments/ });
    expect(within(list).getAllByRole("listitem")[1]!.textContent).toContain("€410");
  });

  it("marks a never-ending loan and an item left out of the plan in words", async () => {
    let doc = sample();
    doc = {
      ...doc,
      finances: {
        ...doc.finances,
        realAssets: doc.finances.realAssets.map((a) =>
          a.loan
            ? { ...a, loan: { ...a.loan, monthlyPayment: { value: 1_000, basis: "nominal" } } }
            : a,
        ),
      },
    };
    doc = withPlan(doc, (p) => ({ ...p, excludedIds: [...p.excludedIds, "debt-car"] }));
    renderSpending(doc);
    const list = await screen.findByRole("list", { name: /Loan payments/ });
    const [home, car] = within(list).getAllByRole("listitem");
    expect(home!.textContent).toContain("does not pay it off");
    expect(car!.textContent).toContain("left out of this plan");
    const heading = screen.getByRole("heading", { name: /^Expenses/ });
    expect(heading.textContent).toContain("including $12,000 of loan payments");
  });

  it("keeps expense rows as they were (switch and actions) and income without loan rows", async () => {
    renderSpending(sample());
    expect(await screen.findByRole("switch", { name: "Living expenses enabled" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Actions for Living expenses" })).toBeTruthy();
    cleanup();
    renderSpending(sample(), "income");
    await screen.findByRole("heading", { name: /^Income/ });
    expect(screen.queryByRole("list", { name: /Loan payments/ })).toBeNull();
    expect(screen.getByRole("heading", { name: /^Income/ }).textContent).not.toContain("loan");
  });
});
