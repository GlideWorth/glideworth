/** Simple / Detailed: what each view lists, the Detailed fallback, and switching saves to the server. */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NAV, navFor } from "../src/components/layout/nav";
import { SECTIONS, SIMPLE_LABELS } from "../src/features/plan-editor/state/intent";
import { SETTINGS_SECTIONS } from "../src/features/settings/sections";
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
  });

  // Simple view used to hide Progress, Cash flow, Taxes, Compare, Report, Estate, Custom charts and
  // Import & export. It now lists every page; overwhelming pages fold their details instead.
  it("Simple lists every page Detailed lists, in the same groups and order", () => {
    expect(paths("simple")).toEqual(paths("detailed"));
    expect(navFor("simple").map((g) => g.group)).toEqual(NAV.map((g) => g.group));
    for (const hidden of [
      "/progress",
      "/cashflow",
      "/taxes",
      "/compare",
      "/reports",
      "/estate",
      "/builder",
    ])
      expect(paths("simple")).toContain(hidden);
  });

  it("Simple swaps in a plainer label only where one helps", () => {
    const labels = navFor("simple").flatMap((g) => g.items.map((i) => i.label));
    expect(labels).toContain("Your plan");
    expect(labels).toContain("Ideas and checks");
    expect(labels).toContain("Current finances");
    expect(labels).not.toContain("Plan editor");
    const changed = navFor("simple")
      .flatMap((g) => g.items)
      .filter((i, k) => i.label !== NAV.flatMap((g) => g.items)[k]!.label);
    expect(changed.map((i) => i.to)).toEqual(["/plans/active", "/insights"]);
  });

  it("no settings section or plan-editor section is left out of Simple view", () => {
    expect(SETTINGS_SECTIONS.some((s) => "simple" in s)).toBe(false);
    expect([...SIMPLE_LABELS.keys()].every((id) => SECTIONS.some((s) => s.id === id))).toBe(true);
    expect(SIMPLE_LABELS.get("expenses")).toBe("Spending");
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
});
