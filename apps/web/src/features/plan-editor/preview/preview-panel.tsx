/**
 * Below the plan editor's chart and timeline: the engine's notes on this projection and a link to
 * the full results. The chart itself is plan-canvas.tsx.
 */

import type { Plan } from "@glideworth/core";
import { Link } from "@tanstack/react-router";
import { AlertTriangle, ArrowRight } from "lucide-react";
import { useState } from "react";
import { formatWarning } from "../../../lib/warning-text";
import { useFormat } from "../../../lib/workspace";
import { useUi } from "../../../stores/ui";
import { DismissDatasetNotice, isDatasetReplaced } from "../../results/dataset-notice";
import { editPlan } from "../state/doc-store";
import { usePreview } from "./use-live-projection";
import { PrivateText } from "../../../components/ui/private-text";

export function EngineNotes({ plan }: { plan: Plan | undefined }) {
  const { result } = usePreview();
  const [showWarnings, setShowWarnings] = useState(false);
  const basis = useUi((s) => s.basis);
  const f = useFormat();
  const warnings = (result?.warnings ?? []).filter((w) => w.code !== "SHORTFALL");
  return (
    <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
      {warnings.length ? (
        <div className="min-w-0 flex-1 rounded-lg border border-border bg-surface">
          <button
            type="button"
            className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-[12px] pointer-coarse:min-h-11 text-ink-2 hover:bg-surface-2/60"
            aria-expanded={showWarnings}
            onClick={() => setShowWarnings((v) => !v)}
          >
            <span className="inline-flex items-center gap-1.5">
              <AlertTriangle className="size-3.5 text-warning" />
              {warnings.length} {warnings.length === 1 ? "note" : "notes"} from the engine
            </span>
            <span className="text-ink-3">{showWarnings ? "Hide" : "Show"}</span>
          </button>
          {showWarnings ? (
            <ul className="max-h-48 overflow-y-auto border-t border-border px-3 py-2 text-[11.5px] text-ink-2">
              {warnings.slice(0, 30).map((w, i) => (
                // oxlint-disable-next-line react/no-array-index-key -- warnings have no ids
                <li key={i} className="py-0.5">
                  <PrivateText>
                    {result ? formatWarning(result, w, basis, (v) => f.money(v, true)) : w.message}
                  </PrivateText>
                  {plan && isDatasetReplaced(w) ? (
                    <DismissDatasetNotice
                      plan={plan}
                      className="ml-2"
                      save={(next) =>
                        editPlan(
                          plan.id,
                          (p) => ({ ...p, monteCarlo: next.monteCarlo }),
                          "Dismiss the replaced-dataset notice",
                        )
                      }
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      <Link
        to="/results"
        className="ml-auto inline-flex items-center gap-1 py-2 text-[12px] font-medium text-accent hover:underline"
      >
        Full results <ArrowRight className="size-3.5" />
      </Link>
    </div>
  );
}
