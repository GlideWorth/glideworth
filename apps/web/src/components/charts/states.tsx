/**
 * Loading / empty / not-available / error states shared by every analysis view, plus helpers
 * to recognise NotImplementedError across the worker boundary.
 */
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowRightLeft,
  Construction,
  FlaskConical,
  Inbox,
  Loader2,
} from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../../lib/cn";
import { SimulationError } from "../../workers/sim-client";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";

/** Feature + workstream when `e` is a NotImplementedError (direct or serialised by a worker). */
export function notImplementedInfo(e: unknown): { feature: string; workstream: string } | null {
  if (e instanceof SimulationError && e.isNotImplemented)
    return { feature: e.payload.feature ?? "unknown", workstream: e.payload.workstream ?? "?" };
  // By name, not `instanceof`: this module is part of the app shell and must not load @glideworth/core.
  if (e instanceof Error && e.name === "NotImplementedError") {
    const x = e as { feature?: string; workstream?: string };
    return { feature: x.feature ?? "unknown", workstream: x.workstream ?? "?" };
  }
  if (e && typeof e === "object" && (e as { code?: string }).code === "NOT_IMPLEMENTED") {
    const x = e as { feature?: string; workstream?: string };
    return { feature: x.feature ?? "unknown", workstream: x.workstream ?? "?" };
  }
  return null;
}

/**
 * The currency pair when `e` is the engine's "no exchange rate" error (thrown when something in
 * the plan is in a currency with no rate to the household's), across the worker boundary too.
 */
export function missingFxRateInfo(e: unknown): { currency: string; base: string } | null {
  const details =
    e && typeof e === "object"
      ? ((e as { details?: unknown }).details ??
        (e as { payload?: { details?: unknown } }).payload?.details)
      : undefined;
  if (details && typeof details === "object") {
    const d = details as { currency?: unknown; base?: unknown };
    if (typeof d.currency === "string" && typeof d.base === "string")
      return { currency: d.currency, base: d.base };
  }
  const message = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  const m = /no exchange rate between (\S+) and the household currency (\S+?):/.exec(message);
  return m ? { currency: m[1]!, base: m[2]! } : null;
}

/** Plain words for a missing exchange rate, with the way to add it. */
export function MissingFxRateState({ currency, base }: { currency: string; base: string }) {
  return (
    <EmptyState
      icon={<ArrowRightLeft className="size-5 text-ochre" />}
      title={`Add a ${currency} exchange rate to see this`}
      action={
        <Button asChild size="sm">
          <Link to="/finances" hash="exchange-rates">
            Add the {currency} rate
          </Link>
        </Button>
      }
    >
      Part of your plan is in {currency}, and there is no rate yet to turn {currency} into {base}.
      Add one and this page fills in again.
    </EmptyState>
  );
}

/**
 * A plain sentence for a feature the engine does not include yet, saying what the user can change.
 * Never shows the engine's internal feature id.
 */
export function plainNotImplemented(feature: string): string {
  if (feature === "engine.historicalDeterministic")
    return "One of the plan's return assumptions follows a historical sequence that could not be loaded. Choose a fixed rate for it in the plan editor (Assumptions).";
  if (feature === "solvers.riskGuardrails")
    return "Spending guardrails have not been worked out for this plan. Open the plan editor (Withdrawals, Risk-based guardrails) to work them out, or switch them off.";
  if (feature.startsWith("tax."))
    return "Tax for the country this plan uses is not built into this version of Glideworth yet. Choose a supported country in Settings.";
  return "This plan uses a setting this version of Glideworth cannot work out yet. Undo your last change in the plan editor, or switch that setting off.";
}

export function ChartLoading({ label = "Simulating in a background worker…", height = 280 }) {
  return (
    <div
      className="flex items-center justify-center gap-2 text-ink-3"
      style={{ height }}
      aria-live="polite"
    >
      <Loader2 className="size-4 animate-spin" /> {label}
    </div>
  );
}

export function EmptyState({
  title,
  children,
  action,
  icon,
  className,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-1.5 px-4 py-10 text-center",
        className,
      )}
    >
      <div className="mb-1 text-ink-3">{icon ?? <Inbox className="size-5" />}</div>
      <div className="font-semibold text-ink">{title}</div>
      {children ? <div className="max-w-md text-[12.5px] text-ink-2">{children}</div> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

/** Shown when a core capability still throws NotImplementedError. */
export function NotAvailable({
  what,
  error,
  onPreview,
  className,
}: {
  what: string;
  error?: unknown;
  onPreview?: () => void;
  className?: string;
}) {
  const info = notImplementedInfo(error);
  return (
    <EmptyState
      className={className}
      icon={<Construction className="size-5" />}
      title={`${what} is not available yet`}
      action={
        onPreview ? (
          <Button size="sm" variant="secondary" onClick={onPreview}>
            <FlaskConical /> Preview with example data
          </Button>
        ) : undefined
      }
    >
      {info ? plainNotImplemented(info.feature) : "This part of Glideworth is still being built."}
    </EmptyState>
  );
}

export function ErrorState({
  error,
  title = "Something went wrong",
}: {
  error: unknown;
  title?: string;
}) {
  if (notImplementedInfo(error)) return <NotAvailable what="This analysis" error={error} />;
  const fx = missingFxRateInfo(error);
  if (fx) return <MissingFxRateState {...fx} />;
  return (
    <EmptyState icon={<AlertTriangle className="size-5 text-negative" />} title={title}>
      {error instanceof Error ? error.message : String(error)}
    </EmptyState>
  );
}

export function ExampleBadge({ onExit }: { onExit?: () => void }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <Badge tone="ochre">
        <FlaskConical className="size-3" /> Example data
      </Badge>
      {onExit ? (
        <button
          type="button"
          className="text-[11.5px] text-ink-3 underline hover:text-ink"
          onClick={onExit}
        >
          hide
        </button>
      ) : null}
    </span>
  );
}
