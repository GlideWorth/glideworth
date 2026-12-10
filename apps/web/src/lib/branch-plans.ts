/**
 * Branch plans in the workspace document. The server stores a branch already resolved: its body is
 * the parent's plan with the branch's changes applied, and `lineage` only records where it came from.
 * The engine refuses a plan that still carries `lineage` (it cannot tell a resolved branch from a bare
 * patch), so the document is passed through here before a projection is built from it.
 */
import type { GlideworthDocument } from "@glideworth/core";

/** The same document with every branch presented as the complete plan it already is. */
export function withResolvedBranches(doc: GlideworthDocument): GlideworthDocument {
  if (!doc.plans.some((p) => p.lineage)) return doc;
  return { ...doc, plans: doc.plans.map((p) => (p.lineage ? { ...p, lineage: undefined } : p)) };
}
