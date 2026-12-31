/* oxlint-disable typescript/no-explicit-any -- tests probe arbitrary JSON responses */
/** Per-person preferences: each signed-in person keeps their own, a viewer included, apart from household settings. */
import { afterEach, describe, expect, it } from "vitest";
import { browser } from "./browser.js";
import { type Harness, setup } from "./helpers.js";

let h: Harness;
afterEach(() => h?.close());
const A = "/api/v1/auth";
const P = "/api/v1/me/preferences";

describe("my preferences", () => {
  it("are kept per person and never touch the shared household settings", async () => {
    h = setup();
    const owner = browser(h.app);
    expect(
      (
        await owner.req(`${A}/setup`, {
          method: "POST",
          body: { passphrase: "owner pass one two" },
        })
      ).status,
    ).toBe(201);
    const inv = await owner.req("/api/v1/users", {
      method: "POST",
      body: { name: "Pat", role: "viewer" },
    });
    const viewer = browser(h.app);
    await viewer.req(`${A}/accept`, {
      method: "POST",
      body: { token: inv.json.invite.token, passphrase: "viewer pass three four" },
    });

    expect((await owner.req(P)).json).toEqual({});
    const before = (await owner.req("/api/v1/settings")).json;

    const set = await owner.req(P, { method: "PATCH", body: { assumptionsCard: "show" } });
    expect(set.status, set.text).toBe(200);
    expect(set.json).toEqual({ assumptionsCard: "show" });

    const reviews = [{ key: "11.abc", value: "18.xyz", source: "estimate", reviewed: true }];
    const keep = await owner.req(P, { method: "PATCH", body: { assumptionReviews: reviews } });
    expect(keep.status, keep.text).toBe(200);
    expect((await owner.req(P)).json.assumptionReviews).toEqual(reviews);
    expect((await viewer.req(P)).json).toEqual({});
    expect((await owner.req("/api/v1/settings")).json).toEqual(before);
    await owner.req(P, { method: "PATCH", body: { assumptionReviews: null } });

    // A viewer may change their own preferences; the owner's stay as they were.
    const v = await viewer.req(P, { method: "PATCH", body: { assumptionsCard: "dismissed" } });
    expect(v.status, v.text).toBe(200);
    expect((await owner.req(P)).json).toEqual({ assumptionsCard: "show" });
    expect((await viewer.req(P)).json).toEqual({ assumptionsCard: "dismissed" });

    // null removes a preference (JSON Merge Patch).
    expect((await owner.req(P, { method: "PATCH", body: { assumptionsCard: null } })).json).toEqual(
      {},
    );
    expect((await owner.req("/api/v1/settings")).json).toEqual(before);
  });

  it("keeps the Simple / Detailed view per person, next to other preferences", async () => {
    h = setup();
    const owner = browser(h.app);
    await owner.req(`${A}/setup`, { method: "POST", body: { passphrase: "owner pass one two" } });
    await owner.req(P, { method: "PATCH", body: { assumptionsCard: "show" } });
    const r = await owner.req(P, { method: "PATCH", body: { viewMode: "simple" } });
    expect(r.json).toEqual({ assumptionsCard: "show", viewMode: "simple" });
    expect(
      (await owner.req(P, { method: "PATCH", body: { viewMode: "sideways" } })).status,
    ).toBeGreaterThanOrEqual(400);
    expect((await owner.req(P)).json.viewMode).toBe("simple");
  });

  it("remembers the plan editor's chart and time range per person", async () => {
    h = setup();
    const owner = browser(h.app);
    await owner.req(`${A}/setup`, { method: "POST", body: { passphrase: "owner pass one two" } });
    const r = await owner.req(P, {
      method: "PATCH",
      body: { planChart: "collapsed", planTimeRange: "whole" },
    });
    expect(r.json).toEqual({ planChart: "collapsed", planTimeRange: "whole" });
    expect(
      (await owner.req(P, { method: "PATCH", body: { planTimeRange: "forever" } })).status,
    ).toBeGreaterThanOrEqual(400);
    await owner.req(P, { method: "PATCH", body: { planChart: null } });
    expect((await owner.req(P)).json).toEqual({ planTimeRange: "whole" });
    for (const planTimeRange of ["next-5", "next-10", "next-15"]) {
      expect((await owner.req(P, { method: "PATCH", body: { planTimeRange } })).json).toEqual({
        planTimeRange,
      });
    }
  });

  it("rejects values outside the schema", async () => {
    h = setup();
    const owner = browser(h.app);
    await owner.req(`${A}/setup`, { method: "POST", body: { passphrase: "owner pass one two" } });
    const bad = await owner.req(P, { method: "PATCH", body: { assumptionsCard: "maybe" } });
    expect(bad.status).toBeGreaterThanOrEqual(400);
  });
});
