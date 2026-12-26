/**
 * Planning defaults reads nested server settings (spending, effective tax rate). On a full page load
 * those are absent until the workspace query resolves. The page must render anyway: a direct load,
 * a reload, or a deep link must not hit the route error boundary.
 */
import { UserSettings } from "@glideworth/core";
import { createSampleDocument } from "@glideworth/core/samples";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setDemoModeForTests } from "../src/lib/demo";
import { createAppRouter } from "../src/router";
import { useUi } from "../src/stores/ui";
import { json } from "./cloud-helpers";

const posthog = vi.hoisted(() => ({ capture: vi.fn() }));
vi.mock("@posthog/react", async (original) => ({
  ...(await original<typeof import("@posthog/react")>()),
  usePostHog: () => posthog,
}));

const doc = createSampleDocument();
/** Distinct from the schema default (true), so the test sees the server's value, not a placeholder. */
const SIGNED_IN_SETTINGS = UserSettings.parse({
  spending: { includeMortgage: false },
  autoProgressSnapshots: false,
});

function installBrowserShims() {
  window.matchMedia ??= ((q: string) => ({
    matches: false,
    media: q,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    onchange: null,
    dispatchEvent: () => false,
  })) as never;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
  Element.prototype.scrollTo ??= () => undefined;
  Element.prototype.scrollIntoView ??= () => undefined;
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => undefined;
}

/** Open a route the way a full page load does: empty cache, no earlier client navigation. */
async function openFresh(path: string) {
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  await router.load();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  installBrowserShims();
  localStorage.clear();
  sessionStorage.clear();
  posthog.capture.mockClear();
});

afterEach(() => {
  cleanup();
  setDemoModeForTests(false);
  useUi.getState().setNavOpen(false);
  vi.unstubAllGlobals();
});

describe("planning defaults on a direct load", () => {
  it("renders the demo page before the sample household has loaded", async () => {
    setDemoModeForTests(true);
    await openFresh("/demo/settings/planning");
    expect(await screen.findByRole("heading", { name: "Planning defaults" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "This page hit a problem" })).toBeNull();
    const mortgage = await screen.findByRole("switch", { name: "Mortgage interest" });
    expect(mortgage.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("textbox", { name: "Inflation" })).toBeTruthy();
    expect(screen.getByRole("switch", { name: "Payroll taxes" }).getAttribute("aria-checked")).toBe(
      "true",
    );
  });

  it("renders the signed-in page before household settings have loaded", async () => {
    setDemoModeForTests(false);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input), "http://localhost");
        if (url.pathname === "/api/v1/auth/status")
          return json({
            authenticated: true,
            setupRequired: false,
            via: "key",
            user: { id: "owner", name: "Owner", role: "owner" },
          });
        if (url.pathname === "/api/v1/households")
          return json({ items: [doc.household], nextCursor: null, total: 1 });
        if (url.pathname === `/api/v1/households/${doc.household.id}/document`) return json(doc);
        if (url.pathname === "/api/v1/settings") return json(SIGNED_IN_SETTINGS);
        if (url.pathname === "/api/v1/me/preferences") return json({});
        if (url.pathname === "/api/v1/notifications") return json({ items: [], unread: 0 });
        return json({ items: [] });
      }),
    );
    await openFresh("/settings/planning");
    expect(await screen.findByRole("heading", { name: "Planning defaults" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "This page hit a problem" })).toBeNull();
    await waitFor(() =>
      expect(
        screen.getByRole("switch", { name: "Mortgage interest" }).getAttribute("aria-checked"),
      ).toBe("false"),
    );
    expect(
      screen.getByRole("switch", { name: "Automatic snapshots" }).getAttribute("aria-checked"),
    ).toBe("false");
    expect(screen.getByRole("textbox", { name: "Stock returns" })).toBeTruthy();
  });
});
