/** Simple / Detailed: what each view lists, the Detailed fallback, and switching saves to the server. */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DATA_NAV,
  footerItemFor,
  hiddenInSimple,
  NAV,
  navFor,
  SETTINGS_NAV,
} from "../src/components/layout/nav";
import { SECTIONS, SIMPLE_SECTIONS } from "../src/features/plan-editor/state/intent";
import { sectionsForMode, sectionsInView } from "../src/features/settings/sections";
import { effectiveViewMode } from "../src/lib/view-mode";
import type { Workspace } from "../src/lib/workspace";
import { mockFetch } from "./cloud-helpers";

vi.mock("@tanstack/react-router", async (importOriginal) =>
  (await import("./cloud-helpers")).routerMock(importOriginal as never),
);

const paths = (mode: "simple" | "detailed") =>
  navFor(mode).flatMap((g) => g.items.map((i) => i.to));

describe("navigation by view", () => {
  it("Detailed is exactly today's menu", () => {
    expect(navFor("detailed")).toBe(NAV);
    expect(footerItemFor(DATA_NAV, "detailed")).toBe(DATA_NAV);
    expect(footerItemFor(SETTINGS_NAV, "detailed")).toBe(SETTINGS_NAV);
  });

  it("Simple lists the essentials with plainer labels and hides the advanced pages", () => {
    expect(paths("simple")).toEqual([
      "/",
      "/summary",
      "/finances",
      "/plans",
      "/plans/active",
      "/results",
      "/chance",
      "/insights",
    ]);
    const labels = navFor("simple").flatMap((g) => g.items.map((i) => i.label));
    expect(labels).toContain("Your plan");
    expect(labels).toContain("What you have now");
    expect(labels).not.toContain("Plan editor");
    for (const hidden of [
      "/progress",
      "/cashflow",
      "/taxes",
      "/compare",
      "/reports",
      "/estate",
      "/builder",
    ]) {
      expect(paths("simple")).not.toContain(hidden);
      expect(hiddenInSimple(hidden)).toBe(true);
    }
    expect(footerItemFor(DATA_NAV, "simple")).toBeNull();
    expect(footerItemFor(SETTINGS_NAV, "simple")).toBe(SETTINGS_NAV);
    // A direct link to a hidden page is recognised (the page offers "Switch to Detailed"); shown pages are not.
    expect(hiddenInSimple("/import")).toBe(true);
    expect(hiddenInSimple("/taxes/2031")).toBe(true);
    for (const shown of ["/", "/results", "/plans/plan-main", "/settings/keys"])
      expect(hiddenInSimple(shown)).toBe(false);
  });

  it("Simple settings keep the basics; developer and advanced sections are Detailed-only", () => {
    const ids = (m: "selfhost" | "cloud", v: "simple" | "detailed") =>
      sectionsInView(m, v).map((s) => s.id);
    expect(ids("selfhost", "detailed")).toEqual(sectionsForMode("selfhost").map((s) => s.id));
    expect(ids("selfhost", "simple")).toEqual([
      "profile",
      "appearance",
      "planning",
      "people",
      "data",
      "about",
    ]);
    // Hosted keeps account, security, workspace, members and billing.
    expect(ids("cloud", "simple")).toEqual([
      "account",
      "security",
      "workspace",
      "members",
      "billing",
      "profile",
      "appearance",
      "planning",
      "data",
      "about",
    ]);
    for (const hidden of ["keys", "webhooks", "ai", "apps", "audit", "checkins", "sharing"])
      expect(ids("selfhost", "simple")).not.toContain(hidden);
  });

  it("Simple plan editor: milestones, income, spending, assumptions, what-if, details", () => {
    expect([...SIMPLE_SECTIONS.keys()]).toEqual([
      "milestones",
      "income",
      "expenses",
      "assumptions",
      "whatif",
      "details",
    ]);
    expect(SIMPLE_SECTIONS.get("expenses")).toBe("Spending");
    for (const id of SIMPLE_SECTIONS.keys()) expect(SECTIONS.some((s) => s.id === id)).toBe(true);
  });

  it("someone who has not chosen sees Detailed (existing users keep today's app)", () => {
    expect(effectiveViewMode(undefined)).toBe("detailed");
    expect(effectiveViewMode("simple")).toBe("simple");
  });
});

describe("switching view", () => {
  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it("the sidebar toggle starts on Detailed when nothing is stored and saves Simple to the server", async () => {
    const { ViewModeToggle } = await import("../src/components/layout/app-shell");
    const api = mockFetch({
      "GET /api/v1/me/preferences": {},
      "PATCH /api/v1/me/preferences": ({ body }) => ({ ...(body as object) }),
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    qc.setQueryData(["workspace"], { source: "api", doc: {} } as unknown as Workspace);
    render(
      <QueryClientProvider client={qc}>
        <ViewModeToggle collapsed={false} />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(api.calls.length).toBeGreaterThan(0));
    const detailed = screen.getByRole("radio", { name: "Detailed" });
    const simple = screen.getByRole("radio", { name: "Simple" });
    expect(detailed.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(simple);
    await waitFor(() =>
      expect(api.last("PATCH /api/v1/me/preferences")?.body).toEqual({ viewMode: "simple" }),
    );
    await waitFor(() => expect(simple.getAttribute("aria-checked")).toBe("true"));
    // Only the preference is written: no plan, household or settings request.
    expect(api.calls.every((c) => c.path === "/api/v1/me/preferences")).toBe(true);
  });

  it("a Detailed-only page opened from a link offers one click back to Detailed", async () => {
    const { DetailedOnlyNote } = await import("../src/components/layout/app-shell");
    const api = mockFetch({
      "GET /api/v1/me/preferences": { viewMode: "simple" },
      "PATCH /api/v1/me/preferences": ({ body }) => ({ viewMode: "simple", ...(body as object) }),
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    qc.setQueryData(["workspace"], { source: "api", doc: {} } as unknown as Workspace);
    render(
      <QueryClientProvider client={qc}>
        <DetailedOnlyNote what="This page" />
      </QueryClientProvider>,
    );
    expect(screen.getByRole("note").textContent).toMatch(/This page is part of Detailed view/);
    fireEvent.click(screen.getByRole("button", { name: "Switch to Detailed" }));
    await waitFor(() =>
      expect(api.last("PATCH /api/v1/me/preferences")?.body).toEqual({ viewMode: "detailed" }),
    );
  });
});
