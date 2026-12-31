/**
 * The Results page in Simple view: a one-sentence verdict, and one line of what you have over time
 * (the plan editor's chart, with the retired years shaded). "Show what it's made of" swaps in the
 * stacked breakdown by account type in the same card, without switching the app to Detailed.
 */
import type { GlideworthDocument, Plan, ProjectionResult, ValueBasis } from "@glideworth/core";
import { AlertTriangle, Layers, LineChart } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "../../components/ui/button";
import { Card, CardHeader } from "../../components/ui/card";
import { Segmented } from "../../components/ui/segmented";
import { cn } from "../../lib/cn";
import { useMediaQuery } from "../../lib/use-media";
import {
  BalanceSelector,
  CanvasChart,
  FundingNote,
  RANGE_OPTIONS,
} from "../plan-editor/preview/plan-canvas";
import {
  CARD_PAD,
  type TimeRange,
  timeScale,
  visibleRange,
} from "../plan-editor/preview/time-axis";
import { timeContext } from "../plan-editor/state/resolve";
import type { EntityIndex } from "./model";
import { ProjectionChart } from "./projection-chart";
import type { Verdict } from "./verdict";

export function VerdictBanner({ verdict }: { verdict: Verdict }) {
  return (
    <section
      aria-label="In short"
      className="rounded-[var(--radius-card)] border border-border bg-surface px-5 py-4 shadow-card"
    >
      <p
        className={cn(
          "display text-[21px] leading-snug font-semibold text-balance sm:text-[24px]",
          verdict.tone === "negative" ? "text-negative" : "text-ink",
        )}
      >
        {verdict.headline}
      </p>
      <p className="mt-1 text-ink-2 text-pretty">{verdict.detail}</p>
      {verdict.note ? (
        <p className="mt-2 flex gap-1.5 font-medium text-warning text-pretty">
          <AlertTriangle aria-hidden className="mt-1 size-4 shrink-0" />
          <span>{verdict.note}</span>
        </p>
      ) : null}
    </section>
  );
}

export function SimpleProjectionCard({
  doc,
  plan,
  result,
  basis,
  index,
  locale,
  currency,
  selected,
  onSelectYear,
  more,
}: {
  doc: GlideworthDocument;
  plan: Plan;
  result: ProjectionResult;
  basis: ValueBasis;
  index: EntityIndex;
  locale: string;
  currency: string;
  selected: number | null;
  onSelectYear: (i: number) => void;
  /** A link shown after the hint under the chart (the dashboard's way on to Results). */
  more?: ReactNode;
}) {
  const [range, setRange] = useState<TimeRange>("whole");
  const [breakdown, setBreakdown] = useState(false);
  const phone = !useMediaQuery("(min-width: 640px)");
  const measure = useRef<HTMLDivElement>(null);
  const [outerWidth, setOuterWidth] = useState(900);
  useEffect(() => {
    const el = measure.current;
    if (!el) return;
    const read = () => setOuterWidth(el.clientWidth);
    const ro = new ResizeObserver(read);
    ro.observe(el);
    read();
    return () => ro.disconnect();
  }, []);
  const tctx = useMemo(() => timeContext(doc, plan, result), [doc, plan, result]);
  const scale = useMemo(
    () => timeScale(visibleRange(tctx.start, tctx.end, range), outerWidth, phone ? 48 : 60),
    [tctx.start, tctx.end, range, outerWidth, phone],
  );
  const last = result.periods.length - 1;
  const height = phone ? 220 : 320;
  const money = basis === "real" ? "today's money" : "future money";

  return (
    <Card>
      <CardHeader
        title={
          <>
            What you have over time{" "}
            <span className="text-[12px] font-normal text-ink-3">· {money}</span>
          </>
        }
        actions={
          <>
            {!breakdown && <BalanceSelector />}
            <Segmented
              size="sm"
              aria-label="Time shown"
              value={range}
              onChange={setRange}
              options={RANGE_OPTIONS}
            />
            <Button
              size="sm"
              variant="ghost"
              aria-pressed={breakdown}
              onClick={() => setBreakdown((v) => !v)}
            >
              {breakdown ? <LineChart /> : <Layers />}
              {breakdown ? "Show one line" : "Show what it's made of"}
            </Button>
          </>
        }
      />
      <div ref={measure} className="pt-3 pb-3" style={{ paddingInline: CARD_PAD }}>
        {breakdown ? (
          <ProjectionChart
            result={result}
            basis={basis}
            locale={locale}
            currency={currency}
            index={index}
            plan={plan}
            mode="netWorth"
            kind="area"
            selected={selected}
            onSelectYear={onSelectYear}
            range={
              range === "whole" ? { start: 0, end: last } : { start: 0, end: Math.min(15, last) }
            }
            height={height + 60}
          />
        ) : (
          <>
            <CanvasChart
              plan={plan}
              tctx={tctx}
              scale={scale}
              result={result}
              change={null}
              basis={basis}
              height={height}
              shadeRetired
              onPick={onSelectYear}
            />
            <SimpleLegend />
          </>
        )}
        <FundingNote result={result} basis={basis} breakdown={breakdown} />
        <p className="mt-1.5 text-[11.5px] text-ink-3">
          {breakdown
            ? "What you have, split by type of account. Select any year to open it."
            : "Move along the chart, or focus it and use the arrow keys, to read any year. Select a year to open it."}
          {more ? <> {more}</> : null}
        </p>
      </div>
    </Card>
  );
}

function SimpleLegend() {
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ink-3">
      <span className="inline-flex items-center gap-1.5">
        <span className="h-0.5 w-3.5 rounded bg-accent" /> What you have
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="size-2 rotate-45 rounded-[1px] bg-ochre" /> Milestone
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="size-1.5 rounded-full bg-negative" /> Shortfall
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="h-2.5 w-3.5 rounded-[2px] bg-ink/10" /> Retired
      </span>
    </div>
  );
}
