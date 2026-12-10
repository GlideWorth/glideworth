/**
 * Items in their own currency are counted and shown in that currency: the plan editor's Income and
 * Expenses totals convert each item with the plan's exchange rates (as the projection does) and
 * leave out an item with no rate, and lists show an account, property or debt with its own symbol
 * rather than the household's.
 */
import type { GlideworthDocument, Plan } from "@glideworth/core";
import { createSampleDocument } from "@glideworth/core/samples";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ScopeProvider } from "../src/features/plan-editor/components/form";
import { PlanIdContext } from "../src/features/plan-editor/components/plan-context";
import { AccountsSection } from "../src/features/plan-editor/sections/accounts";
import { AssetsSection } from "../src/features/plan-editor/sections/assets";
import { EventsSection, eventsTotalNow } from "../src/features/plan-editor/sections/events";
import { loadDocument, resetEditorStore } from "../src/features/plan-editor/state/doc-store";
import { timeContext } from "../src/features/plan-editor/state/resolve";

afterEach(() => {
  cleanup();
});
beforeEach(() => {
  resetEditorStore();
});

const mainOf = (doc: GlideworthDocument) => doc.plans.find((p) => p.isMain)!;
const EUR = { from: "EUR", to: "USD", rate: 1.1, annualDrift: 0 };

/** The sample with Travel ($9,000 a year, running today) moved into euros. */
function travelInEuros(rates: GlideworthDocument["finances"]["fxRates"] = []): GlideworthDocument {
  const doc = createSampleDocument();
  return {
    ...doc,
    finances: { ...doc.finances, fxRates: rates },
    plans: doc.plans.map((p) =>
      p.isMain
        ? ({
            ...p,
            expenses: p.expenses.map((e) => (e.name === "Travel" ? { ...e, currency: "EUR" } : e)),
          } as Plan)
        : p,
    ),
  };
}

function renderSection(doc: GlideworthDocument, section: ReactNode) {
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
      <ScopeProvider value={scope}>{section}</ScopeProvider>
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

const loans = (2_480 + 410) * 12;

describe("Income and Expenses totals", () => {
  it("converts a foreign-currency item with the plan's rate", () => {
    const doc = travelInEuros([EUR]);
    const plan = mainOf(doc);
    const { total, unconverted } = eventsTotalNow("expense", plan.expenses, plan.income, {
      tctx: timeContext(doc, plan),
      base: "USD",
      rates: [EUR],
    });
    // Living expenses $62,400 + Travel €9,000 at 1.1 = $9,900.
    expect(total).toBeCloseTo(62_400 + 9_900, 6);
    expect(unconverted).toEqual([]);
  });

  it("converts with the inverse of a pair given the other way round, as the engine does", () => {
    const doc = travelInEuros();
    const plan = mainOf(doc);
    const { total } = eventsTotalNow("expense", plan.expenses, plan.income, {
      tctx: timeContext(doc, plan),
      base: "USD",
      rates: [{ from: "USD", to: "EUR", rate: 0.8, annualDrift: 0 }],
    });
    expect(total).toBeCloseTo(62_400 + 9_000 / 0.8, 6);
  });

  it("leaves an item with no exchange rate out of the total and lists it", () => {
    const doc = travelInEuros();
    const plan = mainOf(doc);
    const { total, unconverted } = eventsTotalNow("expense", plan.expenses, plan.income, {
      tctx: timeContext(doc, plan),
      base: "USD",
      rates: [],
    });
    expect(total).toBe(62_400);
    expect(unconverted).toEqual([{ currency: "EUR", amount: 9_000 }]);
  });

  it("shows the converted total in the heading", async () => {
    renderSection(travelInEuros([EUR]), <EventsSection kind="expense" onOpen={() => {}} />);
    const heading = await screen.findByRole("heading", { name: /^Expenses/ });
    expect(heading.textContent).toContain(
      `$${(62_400 + 9_900 + loans).toLocaleString("en-US")} a year today`,
    );
  });

  it("says plainly when an item is left out for want of a rate", async () => {
    renderSection(travelInEuros(), <EventsSection kind="expense" onOpen={() => {}} />);
    const heading = await screen.findByRole("heading", { name: /^Expenses/ });
    expect(heading.textContent).toContain(
      `$${(62_400 + loans).toLocaleString("en-US")} a year today`,
    );
    expect(heading.textContent).toContain(
      "€9,000 is not included: EUR has no exchange rate to USD",
    );
  });
});

describe("lists show an item's own currency", () => {
  it("shows a foreign-currency account with its own symbol on the Accounts tab", async () => {
    const doc = createSampleDocument();
    renderSection(
      {
        ...doc,
        finances: {
          ...doc.finances,
          accounts: doc.finances.accounts.map((a) =>
            a.id === "acc-brokerage" ? { ...a, currency: "GBP" } : a,
          ),
          fxRates: [{ from: "GBP", to: "USD", rate: 1.27, annualDrift: 0 }],
        },
      },
      <AccountsSection />,
    );
    const row = await screen.findByText(/Taxable brokerage.*164,000/);
    expect(row.textContent).toContain("£164,000");
    expect(row.textContent).not.toContain("$164,000");
  });

  it("shows a foreign-currency property, its loan and a debt with their own symbols", async () => {
    const doc = createSampleDocument();
    renderSection(
      {
        ...doc,
        finances: {
          ...doc.finances,
          realAssets: doc.finances.realAssets.map((r) => ({ ...r, currency: "EUR" })),
          debts: doc.finances.debts.map((d) => ({ ...d, currency: "EUR" })),
          fxRates: [EUR],
        },
      },
      <AssetsSection />,
    );
    const home = await screen.findByText(/loan €342,000/);
    expect(home.textContent).toMatch(/· €[\d,]+ · loan €342,000/);
    expect(screen.getByText(/^Debt · €/)).toBeTruthy();
  });
});
