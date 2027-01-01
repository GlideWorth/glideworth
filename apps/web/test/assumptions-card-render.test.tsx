/** The dashboard card appears when the person's preference says so, and dismissing it saves to the server. */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AssumptionsCard } from "../src/features/dashboard/assumptions-card";
import { buildSetupDocument, defaultAnswers } from "../src/features/onboarding/build-document";
import type { Workspace } from "../src/lib/workspace";
import { mockFetch } from "./cloud-helpers";

vi.mock("@tanstack/react-router", async (importOriginal) =>
  (await import("./cloud-helpers")).routerMock(importOriginal as never),
);

const NOW = new Date(Date.UTC(2026, 10, 15));
const doc = buildSetupDocument(
  {
    ...defaultAnswers("GB", NOW),
    includeStatePension: true,
    you: { name: "Robin", birthMonth: "1985-04" },
    accounts: [],
    salary: { me: 50_000, partner: 0 },
    spending: { essential: 2_000, discretionary: 0, frequency: "monthly" },
    retirementAge: 63,
    lifeExpectancy: 92,
    planName: "Plan",
  },
  { now: NOW },
);

function renderCard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  qc.setQueryData(["workspace"], { source: "api", doc } as unknown as Workspace);
  return render(
    <QueryClientProvider client={qc}>
      <AssumptionsCard doc={doc} plan={doc.plans[0]!} />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe("assumptions card", () => {
  it("is hidden unless the person's preference is 'show'", async () => {
    const api = mockFetch({ "GET /api/v1/me/preferences": {} });
    renderCard();
    await waitFor(() => expect(api.calls.length).toBeGreaterThan(0));
    expect(screen.queryByRole("heading", { name: "Assumptions we made for you" })).toBeNull();
  });

  it("keeps one assumption, hides it under review history and lets the user undo", async () => {
    const api = mockFetch({
      "GET /api/v1/me/preferences": { assumptionsCard: "show" },
      "PATCH /api/v1/me/preferences": ({ body }) => ({
        assumptionsCard: "show",
        ...(body as object),
      }),
    });
    renderCard();
    fireEvent.click(
      await screen.findByRole("button", { name: "Keep Investment return and inflation" }),
    );
    await waitFor(() =>
      expect(api.last("PATCH /api/v1/me/preferences")?.body).toMatchObject({
        assumptionReviews: [{ reviewed: true }],
      }),
    );
    expect(screen.getByRole("button", { name: "Keep When you retire" })).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Keep Investment return and inflation" }),
    ).toBeNull();
    fireEvent.click(screen.getByText("Reviewed (1)"));
    fireEvent.click(
      await screen.findByRole("button", { name: "Review again Investment return and inflation" }),
    );
    expect(
      await screen.findByRole("button", { name: "Keep Investment return and inflation" }),
    ).toBeTruthy();
  });

  it("lists the plan's assumptions and saves the dismissal to the server", async () => {
    const api = mockFetch({
      "GET /api/v1/me/preferences": { assumptionsCard: "show" },
      "PATCH /api/v1/me/preferences": ({ body }) => ({ ...(body as object) }),
    });
    renderCard();
    await screen.findByRole("heading", { name: "Assumptions we made for you" });
    expect(screen.getByText(/Until Robin is 92/)).toBeTruthy();
    expect(screen.getByText(/Robin stops work at 63/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Lower or remove it/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Done, hide this" }));
    await waitFor(() =>
      expect(api.last("PATCH /api/v1/me/preferences")?.body).toEqual({
        assumptionsCard: "dismissed",
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("heading", { name: "Assumptions we made for you" })).toBeNull(),
    );
  });
});
