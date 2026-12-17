/**
 * Where a calculator hand-off shows up: the welcome screen (a new account), the guided setup, and
 * the dashboard when the person is already signed in with a household.
 */
import { Link } from "@tanstack/react-router";
import { ArrowRight, Calculator } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "../../components/ui/button";
import { useSession } from "../../lib/auth";
import { useWorkspace } from "../../lib/workspace";
import {
  applyHandoff,
  clearHandoff,
  captureHandoff,
  handoffFromLocation,
  type Handoff,
  HANDOFF_TOOLS,
  readHandoff,
} from "./handoff";

/** Only calculator inputs that have no matching answer are in the reference list. */
function InputSummary({ result }: { result: ReturnType<typeof applyHandoff> }) {
  return (
    <div className="mt-1 space-y-1 text-ink-2">
      {result.highlights.length ? (
        <p>
          <span className="font-medium text-ink">Guided setup</span> ·{" "}
          {result.highlights.join(", ")}
        </p>
      ) : (
        <p>There are no matching fields to fill in.</p>
      )}
      {result.review.length ? (
        <details>
          <summary className="cursor-pointer text-accent underline underline-offset-2">
            Review {result.review.length} {result.review.length === 1 ? "input" : "inputs"} that
            won’t transfer
          </summary>
          <dl className="my-2 divide-y divide-border">
            {result.review.map(({ key, label, value }) => (
              <div key={key} className="flex flex-wrap justify-between gap-x-4 py-1">
                <dt>{label}</dt>
                <dd className="font-medium text-ink tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          <p>
            These figures are for reference until you finish or dismiss setup. The planner uses its
            own tax and market assumptions.
          </p>
        </details>
      ) : null}
    </div>
  );
}

export function HandoffOffer({ handoff, onDismiss }: { handoff: Handoff; onDismiss: () => void }) {
  const result = applyHandoff(handoff);
  return (
    <section
      aria-label="Your calculator inputs"
      className="mb-4 flex flex-col gap-3 rounded-xl border border-accent/40 bg-accent-soft/50 px-4 py-3.5 sm:flex-row sm:items-start"
    >
      <Calculator className="size-5 shrink-0 text-accent" aria-hidden />
      <div className="min-w-0 flex-1 text-[13px] leading-relaxed text-ink">
        <p className="font-semibold">Your {HANDOFF_TOOLS[handoff.tool]} inputs</p>
        <InputSummary result={result} />
      </div>
      <div className="flex flex-wrap gap-2">
        {result.highlights.length ? (
          <Button variant="primary" size="sm" asChild>
            <Link to="/welcome/setup">
              Start guided setup <ArrowRight />
            </Link>
          </Button>
        ) : null}
        <Button variant="ghost" size="sm" onClick={onDismiss}>
          No thanks
        </Button>
      </div>
    </section>
  );
}

/** Guided setup, first step: the mapping, its assumptions and a way back to a blank start. */
export function HandoffApplied({ handoff, onReset }: { handoff: Handoff; onReset: () => void }) {
  const result = applyHandoff(handoff);
  return (
    <div
      role="note"
      className="mb-4 rounded-xl border border-accent/40 bg-accent-soft/50 px-4 py-3 text-[12.5px] text-ink-2"
    >
      <p className="font-semibold text-ink">
        Starting values from your {HANDOFF_TOOLS[handoff.tool]}
      </p>
      <InputSummary result={result} />
      <p className="mt-1.5">Check every step before saving. {result.notes.join(" ")}</p>
      <button
        type="button"
        onClick={onReset}
        className="mt-1.5 text-accent underline underline-offset-2"
      >
        Start from scratch instead
      </button>
    </div>
  );
}

/**
 * Dashboard, for someone who already has a household. The current plan stays as it is. "Start a new
 * plan" only opens guided setup, which asks before it replaces anything.
 */
export function SignedInHandoffOffer({
  handoff,
  canWrite,
  onDismiss,
}: {
  handoff: Handoff;
  canWrite: boolean;
  onDismiss: () => void;
}) {
  const result = applyHandoff(handoff);
  const { highlights } = result;
  const tool = HANDOFF_TOOLS[handoff.tool];
  return (
    <section
      aria-label="Calculator inputs"
      className="no-print flex flex-col gap-3 rounded-xl border border-accent/40 bg-accent-soft/50 px-4 py-3.5 sm:flex-row sm:items-center"
    >
      <Calculator className="size-5 shrink-0 text-accent" aria-hidden />
      <div className="min-w-0 flex-1 text-[13px] leading-relaxed text-ink">
        <p>
          <span className="font-semibold">
            {highlights.length
              ? `These ${tool} inputs are ready.`
              : `The ${tool} inputs could not be applied.`}
          </span>{" "}
          Your current plan is unchanged.
        </p>
        <InputSummary result={result} />
        {highlights.length ? (
          <p className="mt-1 text-ink-2">
            {canWrite
              ? "Guided setup replaces your household, plans and history. Nothing is replaced until you finish and confirm."
              : "These inputs were not applied. This workspace cannot be edited from here."}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2">
        {canWrite && highlights.length ? (
          <Button variant="primary" size="sm" asChild>
            <Link to="/welcome/setup">
              Start a new plan <ArrowRight />
            </Link>
          </Button>
        ) : null}
        <Button variant="ghost" size="sm" onClick={onDismiss}>
          Keep my current plan
        </Button>
      </div>
    </section>
  );
}

/** Reads a stored (or just-arrived) hand-off and shows it on the dashboard of an existing household. */
export function CalculatorHandoffBanner() {
  const session = useSession().data;
  const cloud = session?.kind === "authenticated" && session.cloud !== undefined;
  const { data: ws } = useWorkspace();
  const [handoff, setHandoff] = useState<Handoff | null>(() => (cloud ? readHandoff() : null));
  useEffect(() => {
    if (!cloud) return;
    const fromUrl = handoffFromLocation();
    if (fromUrl) captureHandoff(fromUrl);
    setHandoff(readHandoff());
  }, [cloud]);
  if (session?.kind !== "authenticated" || !session.cloud || !handoff) return null;
  // A brand-new account is offered the same inputs on the welcome screen, not over an empty dashboard.
  if (!ws || ws.source !== "api" || ws.firstRun) return null;
  const level = session.cloud.workspace?.access?.level;
  const canWrite = session.user?.role !== "viewer" && (level === undefined || level === "full");
  return (
    <SignedInHandoffOffer
      handoff={handoff}
      canWrite={canWrite}
      onDismiss={() => {
        clearHandoff();
        setHandoff(null);
      }}
    />
  );
}
