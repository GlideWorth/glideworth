/**
 * The share-links page tells a trial-expired owner the workspace is read-only, and keeps the
 * viewer sentence for a real viewer (issue #275).
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ShareLinksPanel } from "../src/features/share/share-links";
import type { Workspace } from "../src/lib/workspace";
import { mockFetch, signedIn } from "./cloud-helpers";

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await (await import("./cloud-helpers")).routerMock(importOriginal as never)),
}));

const workspace = {
  source: "api",
  doc: {
    settings: { locale: "en-US", displayCurrency: "USD" },
    household: { locale: "en-US", currency: "USD" },
    plans: [],
  },
} as unknown as Workspace;

function show(session: ReturnType<typeof signedIn>) {
  mockFetch({
    "GET /api/v1/me": {
      keyId: "k1",
      name: "dev",
      scopes: ["read"],
      userId: "u1",
      userName: "Ada",
      role: session.kind === "authenticated" ? (session.user?.role ?? "owner") : "owner",
    },
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  qc.setQueryData(["session"], session);
  qc.setQueryData(["workspace"], workspace);
  return render(
    <QueryClientProvider client={qc}>
      <ShareLinksPanel />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("share links by role and trial", () => {
  it("an owner whose trial has ended gets the read-only notice and a Subscribe link", async () => {
    show(signedIn("owner", { level: "read_only", reason: "trial_expired" }));
    expect(
      await screen.findByText(/Your free trial has ended, so this workspace is read-only/),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: "Subscribe" }).getAttribute("href")).toBe(
      "/settings/$section",
    );
    expect(screen.queryByText(/Viewers cannot create share links/)).toBeNull();
  });

  it("an editor in a read-only workspace is not called a viewer, and is not offered Subscribe", async () => {
    show(signedIn("editor", { level: "read_only", reason: "trial_expired" }));
    expect(await screen.findByText(/ask the workspace owner to subscribe/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Subscribe" })).toBeNull();
    expect(screen.queryByText(/Viewers cannot create share links/)).toBeNull();
  });

  it("a viewer keeps the viewer message", async () => {
    show(signedIn("viewer"));
    expect(await screen.findByText(/Viewers cannot create share links/)).toBeTruthy();
    expect(screen.queryByText(/free trial has ended/)).toBeNull();
  });
});
