/**
 * The label that goes with a chance of success computed on history adjusted to the plan's own
 * returns (`MonteCarloResult.returnsAdjustment`, set for new plans outside the US). Renders nothing
 * for history as recorded or random returns.
 */
import { cn } from "../../lib/cn";

type WithAdjustment =
  | { returnsAdjustment?: { label: string; short: string } | undefined }
  | null
  | undefined;

export function ReturnsBasisNote({
  result,
  compact = false,
  className,
}: {
  result: WithAdjustment;
  /** The short form for small tiles; the full sentence is its tooltip. */
  compact?: boolean;
  className?: string;
}) {
  const a = result?.returnsAdjustment;
  if (!a) return null;
  return compact ? (
    <span className={cn("block", className)} title={a.label}>
      {a.short}
    </span>
  ) : (
    <p className={cn("text-[12px] leading-snug text-ink-3", className)}>{a.label}</p>
  );
}
