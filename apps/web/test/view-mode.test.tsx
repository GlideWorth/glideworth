/** Simple / Detailed: what each view lists, the Detailed fallback, and switching saves to the server. */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FOOTER_NAV, NAV, type NavItem } from "../src/components/layout/nav";
import { GO_TO } from "../src/components/layout/shortcuts";
import { TOUR } from "../src/components/layout/tour";
import { SECTIONS } from "../src/features/plan-editor/state/intent";
import { SETTINGS_SECTIONS } from "../src/features/settings/sections";
import { effectiveViewMode } from "../src/lib/view-mode";
import type { Workspace } from "../src/lib/workspace";
import { mockFetch } from "./cloud-helpers";

vi.mock("@tanstack/react-router", async (importOriginal) =>
  (await import("./cloud-helpers")).routerMock(importOriginal as never),
);

describe("navigation by view", () => {
  it("groups each destination once, in task order, with utilities in the footer", () => {
    const links = (items: NavItem[]) => items.map(({ label, to }) => [label, to]);
    expect(NAV.map(({ group, items }) => [group, links(items)])).toEqual([
      [
        "Overview",
        [
          ["Dashboard", "/"],
          ["Progress", "/progress"],
        ],
      ],
      [
        "Planning",
        [
          ["Current finances", "/finances"],
          ["My plans", "/plans"],
          ["Edit plan", "/plans/active"],
        ],
      ],
      [
        "Projections",
        [
          ["Results", "/results"],
          ["Cash flow", "/cashflow"],
          ["Taxes", "/taxes"],
          ["Estate", "/estate"],
        ],
      ],
      [
        "Analysis",
        [
          ["Chance of success", "/chance"],
          ["Compare plans", "/compare"],
          ["Insights", "/insights"],
          ["Custom charts", "/builder"],
        ],
      ],
      [
        "Reports",
        [
          ["Plan in brief", "/summary"],
          ["Full report", "/reports"],
        ],
      ],
    ]);
    expect(links(FOOTER_NAV)).toEqual([
      ["Import & export", "/import"],
      ["Settings", "/settings"],
    ]);
  });

  it("keeps the existing keys and follows the sidebar in shortcut help and the tour", () => {
    const pages = [...NAV.flatMap((g) => g.items), ...FOOTER_NAV];
    expect(GO_TO.map(({ key, to }) => [key, to])).toEqual([
      ["d", "/"],
      ["h", "/progress"],
      ["f", "/finances"],
      ["p", "/plans"],
      ["e", "/plans/active"],
      ["r", "/results"],
      ["o", "/cashflow"],
      ["t", "/taxes"],
      ["c", "/chance"],
      ["m", "/compare"],
      ["i", "/insights"],
      ["x", "/import"],
      ["s", "/settings"],
    ]);
    for (const { label, to } of GO_TO) expect(pages.find((p) => p.to === to)?.label).toBe(label);
    expect(TOUR.map((s) => s.anchors[0]).filter((a) => a?.startsWith('[data-tour="nav-'))).toEqual([
      ...NAV.map((g) => `[data-tour="nav-${g.group}"]`),
      '[data-tour="nav-data"]',
    ]);
  });

  it("keeps all settings and editor sections, including the timeline jump", () => {
    expect(SETTINGS_SECTIONS.some((s) => "simple" in s)).toBe(false);
    expect(SECTIONS.map((s) => s.label)).toEqual([
      "Timeline",
      "Milestones",
      "Income",
      "Expenses",
      "Savings and transfers",
      "Accounts",
      "Property & debts",
      "Withdrawals",
      "Assumptions",
      "Taxes",
      "Chance of success",
      "What-if",
      "Plan details",
    ]);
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
