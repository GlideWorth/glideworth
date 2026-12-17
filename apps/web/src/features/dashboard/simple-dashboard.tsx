/**
 * The dashboard in Simple view: a one-sentence verdict (shared with Simple Results), three plain tiles,
 * the same "What you have over time" line as Simple Results with its breakdown in place, two next
 * steps, the check-in card, upcoming milestones and things to check.
 *
 * Every figure comes from values the Detailed dashboard already has; nothing is calculated here.
 * Simple's layout is fixed: Customise is a Detailed feature and the saved Detailed layout is neither
 * read nor written here.
 */
import type {
  GlideworthDocument,
  Plan,
  ProjectionResult,
  SimulationInput,
  ValueBasis,
} from "@glideworth/core";
import { unpaidLoans } from "@glideworth/core";
import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { ChartLoading, ErrorState } from "../../components/charts/states";
import { Card, CardBody } from "../../components/ui/card";
import { Stat } from "../../components/ui/stat";
import { formatMonth } from "../../lib/format";
import type { makeFormatter } from "../../lib/workspace";
import { successTone } from "../../stores/prefs";
import { chanceWord } from "../chance/chance-word";
import { staleChanceLabel } from "../chance/mc-store";
import { ChangesSinceCheckInCard } from "../checkins/checkins";
import type { EntityIndex } from "../results/model";
import { SimpleProjectionCard, VerdictBanner } from "../results/simple-results";
import { dashboardVerdict } from "../results/verdict";
import { YearDetailSheet } from "../results/year-detail";
import { RetirementDecision } from "./decision/retirement-decision";
import { ChecksCard, MilestonesCard } from "./dashboard-cards";

export interface SimpleDashboardProps {
  doc: GlideworthDocument | undefined;
  plan: Plan | undefined;
  input: SimulationInput | undefined;
  result: ProjectionResult | undefined;
  isLoading: boolean;
  error: unknown;
  index: EntityIndex;
  basis: ValueBasis;
  f: ReturnType<typeof makeFormatter>;
  /** Net worth today, in the household currency. */
  netWorth: number;
  /** Net worth at the last progress snapshot, valued like today's (undefined: none recorded). */
  previous: number | undefined;
  /** The sentence about holdings left out for want of an exchange rate, or null. */
  leftOut: string | null;
  /** Retirement month ("2041-06") from the projection, or null. */
  retireMonth: string | null;
  /** Chance of success: a run in this browser, else the last check-in's (same plan version). */
  chance: {
    rate: number;
    sub: "run" | "example" | "checkin";
    /** Worked out before the latest change to Current finances. */
    stale?: boolean;
    /** A fresh run is on its way. */
    updating?: boolean;
  } | null;
  upcoming: ProjectionResult["milestones"];
  audit: Parameters<typeof ChecksCard>[0]["audit"];
}

export function SimpleDashboard(p: SimpleDashboardProps) {
  const { doc, plan, result, basis, f } = p;
  const [selected, setSelected] = useState<number | null>(null);
  const { input } = p;
  const verdict = useMemo(
    () =>
      result
        ? dashboardVerdict(
            result,
            basis,
            (v) => f.money(v, true),
            doc?.household.people ?? [],
            plan?.milestones ?? [],
            input
              ? { loans: unpaidLoans(input, result), money: (v, c) => f.moneyIn(v, c, true) }
              : undefined,
          )
        : null,
    [result, basis, f, doc, plan, input],
  );
  const startYear = result?.periods[0]?.year ?? 0;

  return (
    <>
      {verdict ? <VerdictBanner verdict={verdict} /> : null}
      <SimpleTiles {...p} startYear={startYear} />
      {input && result ? <RetirementDecision input={input} result={result} /> : null}

      {result && doc && plan ? (
        <SimpleProjectionCard
          doc={doc}
          plan={plan}
          result={result}
          basis={basis}
          index={p.index}
          locale={f.locale}
          currency={f.currency}
          selected={selected}
          onSelectYear={setSelected}
          more={
            <Link to="/results" className="font-medium text-accent hover:underline">
              Year by year
            </Link>
          }
        />
      ) : (
        <Card>
          <CardBody>
            {p.isLoading ? <ChartLoading height={260} /> : null}
            {p.error ? <ErrorState error={p.error} title="Simulation failed" /> : null}
          </CardBody>
        </Card>
      )}

      <nav aria-label="Next steps" className="grid gap-3 sm:grid-cols-2">
        <NextStep
          to="/plans/active"
          title="Change your plan"
          note="Spend less, work longer or save more, and see what moves."
        />
        <NextStep
          to="/finances"
          title="Update what you have"
          note={
            doc?.finances.asOf
              ? `Balances last updated ${formatMonth(doc.finances.asOf, f.locale)}.`
              : "Your accounts, property and debts."
          }
        />
      </nav>

      <ChangesSinceCheckInCard planId={plan?.id} />

      <div className="grid gap-5 md:grid-cols-2">
        <MilestonesCard upcoming={p.upcoming} startYear={startYear} locale={f.locale} simple />
        <ChecksCard audit={p.audit} simple />
      </div>

      {result ? (
        <YearDetailSheet
          result={result}
          periodIndex={selected}
          basis={basis}
          index={p.index}
          input={p.input}
          onClose={() => setSelected(null)}
          onNavigate={setSelected}
        />
      ) : null}
    </>
  );
}

function SimpleTiles({
  netWorth,
  previous,
  leftOut,
  retireMonth,
  chance,
  startYear,
  plan,
  f,
}: SimpleDashboardProps & { startYear: number }) {
  const change = previous === undefined ? null : netWorth - previous;
  const retireYear = retireMonth ? Number(retireMonth.slice(0, 4)) : null;
  const yearsLeft = retireYear !== null ? retireYear - startYear : null;
  return (
    <div className="grid grid-cols-1 gap-x-6 gap-y-4 rounded-[var(--radius-card)] border border-border bg-surface px-5 py-4 shadow-card sm:grid-cols-3">
      <Stat
        label="What you have now"
        value={f.money(netWorth, true)}
        sub={
          <>
            {change === null ? null : Math.abs(change) < 0.5 ? (
              <div>The same as when you last recorded it</div>
            ) : (
              <div className={change > 0 ? "text-positive" : "text-negative"}>
                {change > 0 ? "Up" : "Down"} {f.money(Math.abs(change), true)} since you last
                recorded it
              </div>
            )}
            {leftOut ? <div className="text-ochre break-words">{leftOut}</div> : null}
          </>
        }
      />
      <Stat
        label="Stop working"
        value={retireYear ?? "—"}
        sub={
          retireMonth && yearsLeft !== null
            ? `${formatMonth(retireMonth, f.locale)} · ${
                yearsLeft <= 0 ? "this year" : `in ${yearsLeft} year${yearsLeft === 1 ? "" : "s"}`
              }`
            : plan
              ? "No retirement date in this plan"
              : undefined
        }
      />
      <Stat
        label="Chance it lasts"
        value={chance ? f.percent(chance.rate, 0) : "—"}
        tone={
          chance && !chance.stale
            ? ({ positive: "positive", warning: undefined, negative: "negative" } as const)[
                successTone(chance.rate)
              ]
            : undefined
        }
        sub={
          chance ? (
            chance.stale ? (
              staleChanceLabel(!!chance.updating)
            ) : chance.sub === "example" ? (
              "Example data"
            ) : chance.sub === "checkin" ? (
              `${chanceWord(chance.rate)} · at your last check-in`
            ) : (
              chanceWord(chance.rate)
            )
          ) : (
            <Link to="/chance" className="underline">
              Run it
            </Link>
          )
        }
      />
    </div>
  );
}

function NextStep({ to, title, note }: { to: string; title: string; note: ReactNode }) {
  return (
    <Link
      to={to}
      className="group flex flex-col gap-0.5 rounded-[var(--radius-card)] border border-border bg-surface px-4 py-3 shadow-card hover:border-border-strong hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent"
    >
      <span className="flex items-center gap-1.5 font-semibold text-ink">
        {title}
        <ArrowRight className="size-4 text-accent transition-transform group-hover:translate-x-0.5" />
      </span>
      <span className="text-[12.5px] text-ink-2">{note}</span>
    </Link>
  );
}
