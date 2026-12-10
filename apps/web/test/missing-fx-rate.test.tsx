/**
 * Bug hunt finding 8: setting an income or expense to a currency with no exchange rate gave no
 * warning in its sheet, and every analysis page then showed "Simulation failed" with the engine's
 * raw message. The sheet now asks for the rate inline (as the account sheet does), and the pages
 * say what is missing with a button to where the rate is entered.
 */
import { buildSimulationInput, simulate } from "@glideworth/core";
import { createSampleDocument } from "@glideworth/core/samples";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ErrorState, missingFxRateInfo } from "../src/components/charts/states";
import { MissingFxRate } from "../src/features/crossborder/fields";
import {
  loadDocument,
  resetEditorStore,
  useEditorStore,
} from "../src/features/plan-editor/state/doc-store";
import { SimulationError } from "../src/workers/sim-client";

afterEach(() => cleanup());

/** The sample with its first expense paid in EUR and no EUR rate anywhere. */
function eurExpenseDoc() {
  const doc = createSampleDocument();
  const plan = doc.plans[0]!;
  plan.expenses[0] = { ...plan.expenses[0]!, currency: "EUR" };
  doc.finances.fxRates = [];
  plan.assumptions.fxRates = undefined;
  return doc;
}

function engineError(): unknown {
  const doc = eurExpenseDoc();
  try {
    simulate(buildSimulationInput(doc, doc.plans[0]!.id));
  } catch (e) {
    return e;
  }
  throw new Error("expected the engine to refuse a plan with no EUR rate");
}

describe("missing exchange rate on analysis pages", () => {
  it("recognises the engine's error, directly and after the worker boundary", () => {
    const e = engineError();
    expect(missingFxRateInfo(e)).toEqual({ currency: "EUR", base: "USD" });
    const fromWorker = new SimulationError({
      name: "ScenarioError",
      message: (e as Error).message,
    });
    expect(missingFxRateInfo(fromWorker)).toEqual({ currency: "EUR", base: "USD" });
    expect(missingFxRateInfo(new Error("something else"))).toBeNull();
  });

  it("says what is missing in plain words and links to the exchange rates", async () => {
    const e = engineError();
    const router = createRouter({
      routeTree: createRootRoute({
        component: () => <ErrorState error={e} title="Simulation failed" />,
      }),
      history: createMemoryHistory({ initialEntries: ["/results"] }),
    });
    await router.load();
    render(<RouterProvider router={router} />);
    const link = await screen.findByRole("link", { name: "Add the EUR rate" });
    expect(link.getAttribute("href")).toBe("/finances#exchange-rates");
    expect(screen.queryByText(/Simulation failed/)).toBeNull();
    expect(screen.queryByText(/FX rates table/)).toBeNull();
    expect(screen.getByText(/Add a EUR exchange rate to see this/)).toBeTruthy();
  });
});

describe("missing exchange rate in an income or expense sheet", () => {
  beforeEach(() => {
    resetEditorStore();
    loadDocument(eurExpenseDoc(), "sample");
  });

  it("asks for the rate and saves it to the household's table", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MissingFxRate currency="EUR" />
      </QueryClientProvider>,
    );
    expect(screen.getByText(/No EUR → USD exchange rate yet/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("USD per EUR"), { target: { value: "1.08" } });
    fireEvent.click(screen.getByRole("button", { name: "Save rate" }));
    const rates = useEditorStore.getState().draft!.finances.fxRates;
    expect(rates).toEqual([{ from: "EUR", to: "USD", rate: 1.08, annualDrift: 0 }]);
    expect(screen.queryByText(/No EUR → USD exchange rate yet/)).toBeNull();
  });

  it("stays quiet for the household currency and for a pair the plan already has", () => {
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <MissingFxRate currency={undefined} />
        <MissingFxRate currency="USD" />
        <MissingFxRate
          currency="EUR"
          planRates={[{ from: "USD", to: "EUR", rate: 0.92, annualDrift: 0 }]}
        />
      </QueryClientProvider>,
    );
    expect(container.textContent).toBe("");
  });
});
