import { describe, expect, it } from "vitest";
import { bannerFor } from "../src/features/cloud/billing-state";
import {
  deferredChanceState,
  replaceShareLink,
  revokePrompt,
  shareLinksGate,
} from "../src/features/share/share-links";

describe("share list updates", () => {
  it("names the link in the revoke confirmation", () => {
    expect(revokePrompt({ label: "For Pat" })).toEqual({
      title: "Revoke “For Pat”?",
      description: "Anyone who has “For Pat” loses access immediately.",
    });
    expect(revokePrompt({ label: "  " }).title).toBe("Revoke “Untitled link”?");
    expect(revokePrompt({ label: null }).title).toBe("Revoke “Untitled link”?");
  });

  it("replaces the matching link and leaves the others", () => {
    const items = [
      { id: "a", status: "active" },
      { id: "b", status: "active" },
    ];
    expect(replaceShareLink(items, { id: "a", status: "revoked" })).toEqual([
      { id: "a", status: "revoked" },
      { id: "b", status: "active" },
    ]);
  });

  it("an owner whose trial ended is not called a viewer", () => {
    const banner = bannerFor(
      { level: "read_only", reason: "trial_expired", changesAt: null },
      null,
      true,
    );
    const gate = shareLinksGate({ canWrite: false, role: "owner", planReadOnly: true }, banner);
    expect(gate).toMatchObject({ kind: "read-only", cta: "Subscribe" });
    if (gate !== "open" && gate.kind === "read-only") {
      expect(gate.text).toMatch(/^Your free trial has ended, so this workspace is read-only\./);
      expect(gate.text).not.toMatch(/Viewer/);
    }
  });

  it("a real viewer is still told they cannot create share links", () => {
    const banner = bannerFor(
      { level: "read_only", reason: "trial_expired", changesAt: null },
      null,
      false,
    );
    expect(shareLinksGate({ canWrite: false, role: "viewer", planReadOnly: false }, null)).toEqual({
      kind: "viewer",
    });
    expect(shareLinksGate({ canWrite: false, role: "viewer", planReadOnly: true }, banner)).toEqual(
      { kind: "viewer" },
    );
  });

  it("an editor with a writable plan can open the list", () => {
    expect(shareLinksGate({ canWrite: true, role: "editor", planReadOnly: false }, null)).toBe(
      "open",
    );
  });

  it("stops saying the run is in progress when the job cannot be read", () => {
    expect(deferredChanceState({ status: undefined, isError: false })).toBe("running");
    expect(deferredChanceState({ status: "running", isError: false })).toBe("running");
    expect(deferredChanceState({ status: undefined, isError: true })).toBe("unknown");
    expect(deferredChanceState({ status: "succeeded", isError: false })).toBe("added");
    expect(deferredChanceState({ status: "failed", isError: false })).toBe("failed");
    expect(deferredChanceState({ status: "cancelled", isError: true })).toBe("failed");
  });
});
