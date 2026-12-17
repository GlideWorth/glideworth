/**
 * Signed-in calculator hand-off (issue #57). The marketing calculators link to
 * `/signup#from=tool&…` (formerly a query). A person who already has an account is sent to the dashboard; the inputs
 * must still be offered there, and the existing plan must not be changed.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CalculatorHandoffBanner,
  HandoffOffer,
  HandoffApplied,
} from "../src/features/cloud/handoff-notice";
import {
  clearHandoff,
  parseHandoff,
  readHandoff,
  stashHandoff,
} from "../src/features/cloud/handoff";
import type { SessionState } from "../src/lib/auth";
import type { Workspace } from "../src/lib/workspace";
import { mockFetch, signedIn } from "./cloud-helpers";

vi.mock("@tanstack/react-router", async (importOriginal) =>
  (await import("./cloud-helpers")).routerMock(importOriginal as never),
);

const FIRE =
  "?from=tool&tool=fire&age=30&spend=40000&wr=4&balance=50000&save=20000&ret=5&tax=0&hy=30&stocks=60&timing=mid&cur=USD&v=1";

function workspace(over: Partial<Workspace> = {}): Workspace {
  return {
    source: "api",
    doc: { plans: [], household: { people: [] } },
    ...over,
  } as Workspace;
}

/** Household data is in the cache before the banner mounts, the way the dashboard already has it. */
function renderBanner(session: SessionState = signedIn(), ws: Workspace | null = workspace()) {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Infinity, gcTime: Infinity, refetchOnWindowFocus: false },
    },
  });
  qc.setQueryData(["session"], session);
  if (ws) qc.setQueryData(["workspace"], ws);
  return render(
    <QueryClientProvider client={qc}>
      <CalculatorHandoffBanner />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  clearHandoff();
  mockFetch({});
});
afterEach(() => {
  cleanup();
  clearHandoff();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("signed-in calculator hand-off", () => {
  it("offers the FIRE inputs on the dashboard and does not touch the current plan", () => {
    stashHandoff(parseHandoff(FIRE)!);
    const api = mockFetch({});
    renderBanner();
    const offer = screen.getByRole("region", { name: "Calculator inputs" });
    expect(offer.textContent).toMatch(/FIRE calculator/);
    expect(offer.textContent).toMatch(/age 30/);
    expect(offer.textContent).toMatch(/\$40,000/);
    expect(offer.textContent).toMatch(/\$50,000/);
    expect(offer.textContent).toMatch(/USD/);
    expect(offer.textContent).toMatch(/unchanged/);
    expect(offer.textContent).toMatch(/Nothing is replaced until you finish and confirm/);
    const start = screen.getByRole("link", { name: /Start a new plan/ });
    expect(start.getAttribute("href")).toBe("/welcome/setup");
    // Opening setup is a navigation, not a write. The stored inputs stay until setup finishes.
    fireEvent.click(start);
    expect(readHandoff()?.values).toMatchObject({
      age: "30",
      spend: "40000",
      balance: "50000",
      cur: "USD",
    });
    expect(api.calls.filter((c) => c.method !== "GET")).toEqual([]);
  });

  it("drops the offer when the person keeps their current plan", () => {
    stashHandoff(parseHandoff(FIRE)!);
    renderBanner();
    fireEvent.click(screen.getByRole("button", { name: "Keep my current plan" }));
    expect(readHandoff()).toBeNull();
    expect(screen.queryByRole("region", { name: "Calculator inputs" })).toBeNull();
  });

  it("stays quiet for a new account, and tells a viewer the inputs were not applied", () => {
    stashHandoff(parseHandoff("?from=tool&tool=coast-fire&v=1&cur=USD&age=35&balance=150000")!);
    renderBanner(signedIn(), workspace({ firstRun: true, source: "sample" }));
    expect(screen.queryByRole("region", { name: "Calculator inputs" })).toBeNull();

    cleanup();
    stashHandoff(parseHandoff(FIRE)!);
    renderBanner(signedIn("viewer"));
    expect(screen.getByRole("region", { name: "Calculator inputs" }).textContent).toMatch(
      /not applied/,
    );
    expect(screen.queryByRole("link", { name: /Start a new plan/ })).toBeNull();
  });

  it("shows nothing when no calculator inputs were kept", () => {
    renderBanner();
    expect(screen.queryByRole("region", { name: "Calculator inputs" })).toBeNull();
  });

  it("reads a hand-off that is still on the dashboard URL", () => {
    window.history.replaceState(null, "", `/${FIRE}`);
    renderBanner();
    expect(screen.getByRole("region", { name: "Calculator inputs" }).textContent).toMatch(
      /\$40,000/,
    );
    expect(readHandoff()?.values.balance).toBe("50000");
    // Kept in this browser, then taken off the address bar so a later visit does not bring it back.
    expect(window.location.search).toBe("");
  });
});

describe("calculator input review", () => {
  it("shows the exact ACA figures separately from the matching setup fields", () => {
    const h = parseHandoff(
      "#from=tool&v=1&tool=aca-subsidy&size=3&year=2026&magi=45678&bench=1520&plan=820",
    )!;
    const decline = vi.fn();
    render(<HandoffOffer handoff={h} onDismiss={decline} />);
    const offer = screen.getByRole("region", { name: "Your calculator inputs" });
    expect(offer.textContent).toContain("United States");
    expect(offer.textContent).toContain("USD");
    expect(screen.getByRole("link", { name: /Start guided setup/ }).getAttribute("href")).toBe(
      "/welcome/setup",
    );
    const review = screen.getByText(/inputs that won’t transfer/);
    fireEvent.click(review);
    expect(review.closest("details")?.textContent).toContain("Monthly plan premium before credits");
    expect(review.closest("details")?.textContent).toContain("$820");
    expect(review.closest("details")?.textContent).toContain("$45,678");
    fireEvent.click(screen.getByRole("button", { name: "No thanks" }));
    expect(decline).toHaveBeenCalledOnce();
  });

  it("shows setup assumptions and offers a blank start", () => {
    const h = parseHandoff(
      "#from=tool&v=1&tool=uk-drawdown&region=sct&pot=156789&sp=120.75&income=28345",
    )!;
    const reset = vi.fn();
    render(<HandoffApplied handoff={h} onReset={reset} />);
    const summary = screen.getByRole("note");
    expect(summary.textContent).toContain("Scotland");
    expect(summary.textContent).toContain("£28,345 a year spending");
    expect(summary.textContent).toContain("£156,789 in SIPP");
    expect(summary.textContent).toContain("£120.75");
    expect(summary.textContent).toContain("State Pension per week");
    fireEvent.click(screen.getByRole("button", { name: /Start from scratch/ }));
    expect(reset).toHaveBeenCalledOnce();
  });

  it("keeps an existing plan unchanged when a signed-in user opens a fragment", () => {
    const api = mockFetch({});
    window.history.replaceState(
      null,
      "",
      "/?tab=plan#from=tool&v=1&tool=uae-gratuity&cur=AED&wage=12345&years=5.5",
    );
    renderBanner();
    expect(window.location.hash).toBe("");
    expect(window.location.search).toBe("?tab=plan");
    expect(screen.getByRole("region", { name: "Calculator inputs" }).textContent).toContain("5.5");
    expect(readHandoff()?.tool).toBe("uae-gratuity");
    expect(api.calls.filter((c) => c.method !== "GET")).toEqual([]);
  });
});
