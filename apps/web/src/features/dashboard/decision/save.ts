import { createBranch, type PatchOp, type SimulationInput } from "@glideworth/core";
import type { QueryClient } from "@tanstack/react-query";
import { api } from "../../../lib/api";
import type { Workspace } from "../../../lib/workspace";
import { useUi } from "../../../stores/ui";
import { newId } from "../../plan-editor/state/defaults";
import {
  addPlanToWorkspace,
  loadDocument,
  useEditorStore,
} from "../../plan-editor/state/doc-store";
import { deepEqual } from "../../plan-editor/state/merge";
import { afterStructuralChange } from "../../plan-editor/state/sync";

/** Create the branch with its patch in one operation. A version test is evaluated against
 * the parent by createBranch before storing anything, then removed by patch canonicalisation. */
export async function saveDecision(
  qc: QueryClient,
  input: SimulationInput,
  patch: PatchOp[],
  name: string,
) {
  const ws = qc.getQueryData<Workspace>(["workspace"]);
  const base = ws?.doc.plans.find((p) => p.id === input.plan.id);
  if (
    !ws ||
    !base ||
    !patch.length ||
    useUi.getState().readOnly ||
    !deepEqual({ ...base, lineage: undefined }, input.plan) ||
    !deepEqual(ws.doc.household, input.household) ||
    !deepEqual(ws.doc.finances, input.finances)
  )
    throw new Error("The workspace changed. Run the comparison again.");

  const edits: PatchOp[] = [{ op: "test", path: "/version", value: base.version }, ...patch];
  const body = { name, description: "Saved from the retirement comparison.", patch: edits };
  if (ws.source === "api") {
    const branch = await api.createBranch(base.id, { ...body, pinParentVersion: true });
    await qc.invalidateQueries({ queryKey: ["workspace"] });
    return branch.id;
  }
  const branch = createBranch(base, { ...body, id: newId("plan"), pin: true });
  // The dashboard can be the first page opened. Use the editor's sample storage and
  // publishing path so the demo keeps the branch after a refresh or a visit to Plans.
  const editor = useEditorStore.getState();
  if (!editor.ready || editor.source !== "sample" || editor.householdId !== input.household.id)
    loadDocument(ws.doc, "sample");
  else if (
    !deepEqual(
      editor.base?.plans.find((p) => p.id === base.id),
      base,
    )
  )
    throw new Error("The sample changed. Run the comparison again.");
  addPlanToWorkspace(branch);
  afterStructuralChange(qc);
  return branch.id;
}
