import {
  ACCOUNT_TYPE_INFO,
  FINANCIAL_INDEPENDENCE_MEANING,
  type FinancialIndependence,
  financialIndependence,
  type Finding,
  type GlideworthDocument,
  mergeFxRates,
  type Plan,
  type ProgressSnapshot,
  type ProjectionResult,
  loanPaymentsIn,
  retirementResolution,
  retirementWithdrawalRate,
  spendingIn,
} from "@glideworth/core";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  Camera,
  Dices,
  Info,
  Printer,
  Settings2,
  SlidersHorizontal,
  Wallet,
} from "lucide-react";
import { Popover } from "radix-ui";
import { type ReactNode, useMemo } from "react";
import { useChartPrefs } from "../../components/charts/chart-prefs";
import { Sparkline } from "../../components/charts/mini";
import { categoryColor } from "../../components/charts/palette";
import { ChartLoading, ErrorState } from "../../components/charts/states";
import { Page } from "../../components/layout/app-shell";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { Card, CardBody, CardHeader } from "../../components/ui/card";
import { Stat } from "../../components/ui/stat";
import { useCloudSession } from "../../lib/auth";
import { formatMonth } from "../../lib/format";
import {
  financesInBase,
  fxRateToBase,
  unconvertedHoldings,
  unconvertedSentence,
} from "../../lib/fx-math";
import { firstFullYear, total } from "../../lib/money";
import { useResolvedTheme } from "../../lib/theme";
import { formatWarning } from "../../lib/warning-text";
import { useFormat, useProjection } from "../../lib/workspace";
import { successTone } from "../../stores/prefs";
import { useUi } from "../../stores/ui";
import { ChangesSinceCheckInCard } from "../checkins/checkins";
import { EstimateOffer } from "../onboarding/estimate-offer";
import { CalculatorHandoffBanner } from "../cloud/handoff-notice";
import { AssumptionsCard } from "./assumptions-card";
import { staleChanceLabel } from "../chance/mc-store";
import { usePlanChance } from "../chance/plan-chance";
import { auditPlan } from "../results/core-bridge";
import {
  buildEntityIndex,
  CATEGORY_LABEL,
  CATEGORY_ORDER,
  retirementIndex,
} from "../results/model";
import { ProjectionChart } from "../results/projection-chart";
import { useAnalysis } from "../results/use-analysis";
import { ReturnsBasisNote } from "../chance/returns-basis-note";
import { useViewMode } from "../../lib/view-mode";
import { ChecksCard, MilestonesCard } from "./dashboard-cards";
import { RetirementDecision } from "./decision/retirement-decision";
import { SimpleDashboard } from "./simple-dashboard";

const WIDGETS = [
  ["metrics", "Plan headline metrics"],
  ["decision", "Retirement options"],
  ["projection", "Projected net worth"],
  ["checkin", "What changed since my last check-in"],
  ["milestones", "Upcoming milestones"],
  ["warnings", "Assumption checks"],
  ["balances", "Assets & liabilities"],
  ["plans", "Plans"],
  ["actions", "Quick actions"],
] as const;
type WidgetId = (typeof WIDGETS)[number][0];

export function currentNetWorth(
  doc: GlideworthDocument | undefined,
  plan?: Pick<Plan, "assumptions">,
) {
  const fin = doc
    ? financesInBase(
        { ...doc.finances, fxRates: mergeFxRates(doc.finances.fxRates, plan?.assumptions.fxRates) },
        doc.household.currency,
      )
    : undefined;
  const assets =
    (fin?.accounts.reduce((s, a) => s + a.balance, 0) ?? 0) +
    (fin?.realAssets.reduce((s, r) => s + r.currentValue, 0) ?? 0);
  const liabilities =
    (fin?.debts.reduce((s, d) => s + d.balance, 0) ?? 0) +
    (fin?.realAssets.reduce((s, r) => s + (r.loan?.balance ?? 0), 0) ?? 0);
  return { assets, liabilities, netWorth: assets - liabilities };
}

type SnapshotBalances = Pick<ProgressSnapshot, "netWorth" | "accounts" | "realAssets" | "debts">;

/**
 * Net worth of a progress snapshot on the same basis as `currentNetWorth`.
 *
 * A snapshot stores each balance in its own currency and a total that counted a missing exchange
 * rate at face value. Today's total leaves those holdings out, so subtracting the stored total
 * reports the exclusion as a loss. Value the recorded balances with today's rates instead (the
 * household table with `plan`'s pairs replacing them, the same merge as net worth today): a
 * currency with no rate counts on neither side. A snapshot that only stored a total is kept as
 * recorded — there are no balances to revalue.
 */
export function snapshotNetWorthLikeToday(
  doc: GlideworthDocument,
  snapshot: SnapshotBalances,
  plan?: Pick<Plan, "assumptions">,
): number {
  if (snapshot.accounts.length + snapshot.realAssets.length + snapshot.debts.length === 0)
    return snapshot.netWorth;
  const base = doc.household.currency;
  const rates = mergeFxRates(doc.finances.fxRates, plan?.assumptions.fxRates);
  const accountCurrency = new Map(doc.finances.accounts.map((a) => [a.id, a.currency]));
  const assetCurrency = new Map(doc.finances.realAssets.map((r) => [r.id, r.currency]));
  const debtCurrency = new Map(doc.finances.debts.map((d) => [d.id, d.currency]));
  const inBase = (amount: number, currency: string | undefined) => {
    const rate = fxRateToBase(currency, base, rates);
    return rate === null ? 0 : amount * rate;
  };
  let net = 0;
  for (const a of snapshot.accounts) net += inBase(a.balance, accountCurrency.get(a.accountId));
  for (const r of snapshot.realAssets)
    net += inBase(r.value - r.loanBalance, assetCurrency.get(r.assetId));
  for (const d of snapshot.debts) net -= inBase(d.balance, debtCurrency.get(d.debtId));
  return net;
}

/** True when the snapshot records a balance held in a currency other than the household's. */
function recordsForeignBalance(doc: GlideworthDocument, snapshot: SnapshotBalances): boolean {
  const base = doc.household.currency;
  const foreign = (currency: string | undefined) => currency !== undefined && currency !== base;
  const accounts = new Map(doc.finances.accounts.map((a) => [a.id, a.currency]));
  const assets = new Map(doc.finances.realAssets.map((r) => [r.id, r.currency]));
  const debts = new Map(doc.finances.debts.map((d) => [d.id, d.currency]));
  return (
    snapshot.accounts.some((a) => foreign(accounts.get(a.accountId))) ||
    snapshot.realAssets.some((r) => foreign(assets.get(r.assetId))) ||
    snapshot.debts.some((d) => foreign(debts.get(d.debtId)))
  );
}

/**
 * Stored net worth minus the same balances valued the way net worth is today.
 * Null when the snapshot only stored a total, holds no foreign-currency balance, or the two agree
 * (within a penny). Without a foreign balance a gap is not about exchange rates: an imported file
 * can give its own net worth total alongside only some of the accounts.
 * A positive drift is the usual stale case: a foreign balance was added at face value, or a rate
 * has moved since. Callers flag this. They do not rewrite the snapshot.
 */
export function storedTotalDrift(
  doc: GlideworthDocument,
  snapshot: SnapshotBalances,
  plan?: Pick<Plan, "assumptions">,
): { stored: number; revalued: number } | null {
  if (snapshot.accounts.length + snapshot.realAssets.length + snapshot.debts.length === 0)
    return null;
  if (!recordsForeignBalance(doc, snapshot)) return null;
  const revalued = snapshotNetWorthLikeToday(doc, snapshot, plan);
  if (Math.abs(snapshot.netWorth - revalued) < 0.5) return null;
  return { stored: snapshot.netWorth, revalued };
}

/** One sentence for a flagged snapshot. The recorded number is the one still stored. */
export function driftSentence(
  dateLabel: string,
  drift: { stored: number; revalued: number },
  money: (n: number) => string,
): string {
  return `${dateLabel}: stored net worth is ${money(drift.stored)}. The same balances, valued the way net worth is today, come to ${money(drift.revalued)}. Recorded figures are left as entered.`;
}

/**
 * What the plan's FI milestone asks for, in words ("25× spending"), when it is a multiple of spending.
 * The tile names it when that target is what made work optional.
 */
export function fiTargetLabel(plan: Plan | undefined): string | null {
  const ms = plan?.milestones.find((m) => m.kind === "financial-independence" || m.id === "ms-fi");
  for (const c of ms?.criteria ?? []) {
    if (c.kind === "metric" && c.threshold.kind === "multipleOf") {
      const of = {
        spending: "spending",
        expenses: "expenses",
        essentialSpending: "essential spending",
      }[c.threshold.of];
      return `${c.threshold.multiple}× ${of}`;
    }
  }
  return null;
}

/** The definition, written after a timing phrase ("in 15 years · when work becomes optional"). */
const WHEN_WORK_OPTIONAL =
  FINANCIAL_INDEPENDENCE_MEANING.charAt(0).toLowerCase() + FINANCIAL_INDEPENDENCE_MEANING.slice(1);

/**
 * The Financial independence tile's words. One sub-line: when work becomes optional (core's
 * `financialIndependence`), or the savings target when that is what made it so. "Not reached" is
 * the reason alone.
 */
export function fiTileText(
  fi: FinancialIndependence,
  yearsToFi: number | null,
  target: string | null,
): { value: string; status: string; meaning: string } {
  if (fi.status === "not-reached")
    return {
      value: "Not reached",
      status: fi.notReachedReason ?? "Not before the plan ends",
      meaning: FINANCIAL_INDEPENDENCE_MEANING,
    };
  const when =
    fi.atStart || (yearsToFi !== null && yearsToFi <= 0)
      ? "Reached"
      : `in ${yearsToFi} year${yearsToFi === 1 ? "" : "s"}`;
  const how =
    fi.via === "target" ? `savings reach ${target ?? "the plan's target"}` : WHEN_WORK_OPTIONAL;
  return {
    value: String(fi.year),
    status: `${when} · ${how}`,
    meaning: FINANCIAL_INDEPENDENCE_MEANING,
  };
}

/**
 * Headline FI metrics from a deterministic projection. `people` decides whose retirement counts
 * (the primary person's, as the engine's retirement year does).
 */
export function fiMetrics(
  result: ProjectionResult,
  plan: Plan | undefined,
  people: readonly { id: string; role?: string }[],
) {
  const fiDate = financialIndependence(result, { milestones: plan?.milestones, people });
  const retireIdx = retirementIndex(result);
  const first = result.periods[0];
  const retireMonth = plan
    ? retirementResolution(plan.milestones, people, result)?.month
    : undefined;
  // The headline withdrawal rate (core): the first full year of retirement that draws on savings.
  const wr = retirementWithdrawalRate(result);
  const realReturns = result.periods
    .slice(0, 30)
    .map((p) => (1 + p.market.stocks) / (1 + p.market.inflation) - 1);
  const r = realReturns.length ? realReturns.reduce((s, x) => s + x, 0) / realReturns.length : 0.04;
  const retireP = retireIdx !== null ? result.periods[retireIdx] : undefined;
  const fiTarget = retireP ? 25 * spendingIn(retireP, "real") : null;
  const yearsToRetire = retireIdx ?? 0;
  const coastNumber = fiTarget !== null ? fiTarget / (1 + r) ** yearsToRetire : null;
  const liquidNow = first ? total(first, "liquidNetWorth", "real") : 0;
  const fy = firstFullYear(result);
  const spendP = fy !== null ? result.periods[fy] : undefined;
  return {
    spendingYear: spendP?.year ?? null,
    /** Spending in the first full year, in today's money (what the plan's amounts add up to). */
    spendingReal: spendP ? spendingIn(spendP, "real") : null,
    spendingNominal: spendP ? spendingIn(spendP, "nominal") : null,
    /** The loan and debt payments inside that spending, in today's money and future money. */
    loanPaymentsReal: spendP ? loanPaymentsIn(spendP, "real") : 0,
    loanPaymentsNominal: spendP ? loanPaymentsIn(spendP, "nominal") : 0,
    /** When work becomes optional (`financialIndependence` in core): the one FI date every page shows. */
    fi: fiDate,
    fiYear: fiDate.year,
    fiMonth: fiDate.month,
    fiByYear: fiDate.byYear,
    yearsToFi: fiDate.year !== null && first ? fiDate.year - first.year : null,
    retireMonth: retireMonth ?? null,
    firstWithdrawalRate: wr?.rate ?? null,
    withdrawalRateYear: wr?.year ?? null,
    /** Savings rate in the same first full year as the Spending tile (and Cash flow's default year). */
    savingsRate: spendP?.totals.savingsRate ?? null,
    fiTarget,
    coastNumber,
    coastReached: coastNumber !== null ? liquidNow >= coastNumber : null,
    realReturn: r,
  };
}

function PlanCard({ plan, doc }: { plan: Plan; doc: GlideworthDocument }) {
  const { data, isLoading, error } = useProjection(plan.id);
  const basis = useUi((s) => s.basis);
  const f = useFormat();
  const setActive = useUi((s) => s.setActivePlan);
  const r = data?.result;
  const values = r ? r.periods.map((p) => total(p, "netWorth", basis)) : [];
  const last = r?.periods.at(-1);
  void doc;
  return (
    <button
      type="button"
      onClick={() => setActive(plan.id)}
      className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-left hover:border-border-strong hover:bg-surface-2 pointer-coarse:min-h-11"
    >
      <div className="min-w-0">
        <div className="flex items-center gap-1.5 font-medium">
          <span className="truncate">{plan.name}</span>
          {plan.isMain ? <Badge tone="accent">Main</Badge> : null}
          {plan.lineage ? <Badge>Branch</Badge> : null}
        </div>
        <div className="text-[12px] text-ink-3">
          {isLoading ? (
            "Simulating…"
          ) : error ? (
            "Cannot simulate yet"
          ) : r && last ? (
            <>
              {r.summary.success ? (
                "Fully funded"
              ) : (
                <span className="font-medium text-negative">
                  Short from {r.summary.firstShortfallYear}
                </span>
              )}
              {` · ${f.money(total(last, "netWorth", basis), true)} in ${last.year}`}
            </>
          ) : (
            ""
          )}
        </div>
      </div>
      <Sparkline
        values={values}
        ariaLabel={`${plan.name} projected net worth`}
        color={r && !r.summary.success ? "var(--negative)" : "var(--accent)"}
      />
    </button>
  );
}

function Customise({
  on,
  set,
}: {
  on: (id: WidgetId) => boolean;
  set: (id: string, v: boolean) => void;
}) {
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button size="sm" variant="secondary">
          <Settings2 /> Customise
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={6}
          className="z-50 w-[240px] rounded-lg border border-border bg-surface p-3 shadow-pop"
        >
          <div className="mb-2 text-[12.5px] font-semibold">Show on dashboard</div>
          {WIDGETS.map(([id, label]) => (
            <label
              key={id}
              className="flex cursor-pointer items-center gap-2 py-0.5 text-[12.5px] pointer-coarse:min-h-11"
            >
              <input
                type="checkbox"
                className="accent-[var(--accent)]"
                checked={on(id)}
                onChange={(e) => set(id, e.target.checked)}
              />
              {label}
            </label>
          ))}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function Quick({ to, icon, children }: { to: string; icon: ReactNode; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-[13px] font-medium pointer-coarse:min-h-11 hover:border-border-strong hover:bg-surface-2 [&_svg]:size-4 [&_svg]:text-accent"
    >
      {icon}
      {children}
    </Link>
  );
}

/**
 * Who the dashboard greets. Hosted: the signed-in person (the household's first person may be a sample or
 * someone else in the workspace), or a plain "there" when the account has no name. Self-host keeps
 * greeting the household's first person.
 */
export function greetingName(accountName: string | undefined, personName: string | undefined) {
  if (accountName !== undefined) return accountName.trim() || "there";
  return personName ?? "there";
}

export function DashboardView() {
  const { plan, doc, input, result, isLoading, error, basis, f } = useAnalysis();
  const simple = useViewMode().mode === "simple";
  const theme = useResolvedTheme();
  const prefs = useChartPrefs((s) => s.dashboardWidgets);
  const setWidget = useChartPrefs((s) => s.setDashboardWidget);
  const on = (id: WidgetId) => prefs[id] !== false;
  const index = useMemo(() => buildEntityIndex(doc, plan), [doc, plan]);
  const now = currentNetWorth(doc, plan);
  const leftOut = doc
    ? unconvertedSentence(
        unconvertedHoldings(
          {
            ...doc.finances,
            fxRates: mergeFxRates(doc.finances.fxRates, plan?.assumptions.fxRates),
          },
          doc.household.currency,
        ),
        doc.household.currency,
        (amount, currency) => f.moneyIn(amount, currency),
      )
    : null;
  // The same figure Plan in brief, the report and Compare show (`usePlanChance`): this browser's run on
  // this plan version, else the last check-in's, so the headline agrees with the check-in card below.
  const chance = usePlanChance(plan);
  const mc = chance?.run;
  const checkedRate = chance?.sub === "checkin" ? chance.rate : null;
  const chanceStale = chance?.stale ?? false;
  const chanceUpdating = chance?.updating ?? false;
  const primary = doc?.household.people.find((p) => p.role === "primary");
  const accountName = useCloudSession()?.user.name;
  const fi = result ? fiMetrics(result, plan, doc?.household.people ?? []) : null;
  const fiTile = fi ? fiTileText(fi.fi, fi.yearsToFi, fiTargetLabel(plan)) : null;
  const history = useMemo(() => {
    if (!doc) return [];
    return [...doc.progress]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((s) => snapshotNetWorthLikeToday(doc, s, plan));
  }, [doc, plan]);
  const spark = [...history, now.netWorth];
  const prevSnap = history.at(-1);
  const audit = useMemo((): { findings: Finding[]; source: "audit" | "warnings" } => {
    if (input && result) {
      const a = auditPlan(input, result);
      if (a.value) return { findings: a.value, source: "audit" };
    }
    const w = (result?.warnings ?? []).filter((x) => x.severity !== "info");
    const seen = new Set<string>();
    return {
      source: "warnings",
      findings: w
        .filter((x) => {
          if (seen.has(x.code)) return false;
          seen.add(x.code);
          return true;
        })
        .map((x) => ({
          code: x.code,
          severity: x.severity === "error" ? "critical" : "warning",
          title: result ? formatWarning(result, x, basis, (v) => f.money(v, true)) : x.message,
          message: "",
          periodIndex: x.periodIndex,
          refs: x.refs,
          evidence: [],
        })),
    };
  }, [input, result, basis, f]);
  const upcoming = (result?.milestones ?? [])
    .filter((m) => m.status === "reached" && m.month)
    .sort((a, b) => a.month!.localeCompare(b.month!))
    .slice(0, 6);
  const startYear = result?.periods[0]?.year ?? 0;

  return (
    <Page
      title={doc ? `Good to see you, ${greetingName(accountName, primary?.name)}` : "Dashboard"}
      description="Where you stand today and where your main plan is heading."
      // Simple's layout is fixed, so Customise (which only changes the Detailed layout) is not offered.
      actions={simple ? undefined : <Customise on={on} set={setWidget} />}
    >
      <CalculatorHandoffBanner />
      <EstimateOffer existing />
      {doc && plan ? <AssumptionsCard doc={doc} plan={plan} /> : null}
      {simple ? (
        <SimpleDashboard
          doc={doc}
          plan={plan}
          input={input}
          result={result}
          isLoading={isLoading}
          error={error}
          index={index}
          basis={basis}
          f={f}
          netWorth={now.netWorth}
          previous={prevSnap}
          leftOut={leftOut}
          retireMonth={fi?.retireMonth ?? null}
          chance={
            chance
              ? { rate: chance.rate, sub: chance.sub, stale: chanceStale, updating: chanceUpdating }
              : null
          }
          upcoming={upcoming}
          audit={audit}
        />
      ) : (
        <>
          <div className="grid gap-5 rounded-[var(--radius-card)] border border-border bg-surface px-5 py-4 shadow-card md:grid-cols-[minmax(0,1.2fr)_minmax(0,2fr)]">
            <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <Stat
                label="Net worth today"
                value={f.money(now.netWorth, true)}
                sub={
                  <>
                    {f.money(now.assets, true)} assets · {f.money(now.liabilities, true)}{" "}
                    liabilities
                    {prevSnap !== undefined && Math.abs(now.netWorth - prevSnap) < 0.5 ? (
                      <div className="text-ink-3">Unchanged since last snapshot</div>
                    ) : prevSnap !== undefined ? (
                      <div className={now.netWorth >= prevSnap ? "text-positive" : "text-negative"}>
                        {now.netWorth >= prevSnap ? "▲" : "▼"}{" "}
                        {f.money(Math.abs(now.netWorth - prevSnap), true)} since last snapshot
                      </div>
                    ) : null}
                    {leftOut ? <div className="text-ochre break-words">{leftOut}</div> : null}
                  </>
                }
              />
              <Link to="/progress" aria-label="Open progress history" className="shrink-0 self-end">
                <Sparkline
                  values={spark}
                  width={130}
                  height={44}
                  ariaLabel="Net worth history from progress snapshots"
                />
              </Link>
            </div>
            {on("metrics") ? (
              <div className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3 sm:gap-x-6 xl:grid-cols-5">
                <Stat
                  label={fi?.spendingYear ? `Spending in ${fi.spendingYear}` : "Spending"}
                  value={
                    fi?.spendingReal !== null && fi?.spendingReal !== undefined
                      ? f.money(
                          basis === "real" ? fi.spendingReal : (fi.spendingNominal ?? 0),
                          true,
                        )
                      : "—"
                  }
                  sub={(() => {
                    const money = basis === "real" ? "Today's money" : "Future money";
                    const loans =
                      (basis === "real" ? fi?.loanPaymentsReal : fi?.loanPaymentsNominal) ?? 0;
                    return loans > 0.5
                      ? `${money}, incl. ${f.money(loans, true)} of loan payments`
                      : money;
                  })()}
                />
                <Stat
                  label="Retirement"
                  value={fi?.retireMonth ? fi.retireMonth.slice(0, 4) : "—"}
                  sub={
                    fi?.retireMonth
                      ? formatMonth(fi.retireMonth, f.locale)
                      : plan
                        ? "No retirement milestone"
                        : undefined
                  }
                />
                <Stat
                  label="Financial independence"
                  value={fiTile?.value ?? "—"}
                  sub={fiTile?.status}
                />
                <Stat
                  label="Chance of success"
                  value={
                    mc
                      ? f.percent(mc.result.successRate, 0)
                      : checkedRate !== null
                        ? f.percent(checkedRate, 0)
                        : "—"
                  }
                  tone={
                    (mc || checkedRate !== null) && !chanceStale
                      ? // (i) success bands from Settings → Planning defaults
                        (
                          {
                            positive: "positive",
                            warning: undefined,
                            negative: "negative",
                          } as const
                        )[successTone(mc ? mc.result.successRate : checkedRate!)]
                      : undefined
                  }
                  sub={
                    chanceStale ? (
                      staleChanceLabel(chanceUpdating)
                    ) : !mc && checkedRate !== null ? (
                      "At the last check-in"
                    ) : mc ? (
                      mc.example ? (
                        "Example data"
                      ) : (
                        <>
                          {`${mc.result.trials.toLocaleString(f.locale)} trials`}
                          <ReturnsBasisNote result={mc.result} compact />
                        </>
                      )
                    ) : (
                      <Link to="/chance" className="underline">
                        Run it
                      </Link>
                    )
                  }
                />
                <Stat
                  label="Withdrawal rate"
                  value={
                    fi?.firstWithdrawalRate !== null && fi?.firstWithdrawalRate !== undefined
                      ? f.percent(fi.firstWithdrawalRate)
                      : "—"
                  }
                  sub={(() => {
                    const when = fi?.withdrawalRateYear
                      ? `${fi.withdrawalRateYear}, first full year retired`
                      : "First full year retired";
                    return fi?.savingsRate !== null &&
                      fi?.savingsRate !== undefined &&
                      fi.savingsRate > 0
                      ? `${when} · saving ${f.percent(fi.savingsRate)} now`
                      : when;
                  })()}
                />
              </div>
            ) : null}
          </div>

          {on("decision") && input && result ? (
            <RetirementDecision input={input} result={result} />
          ) : null}

          {on("projection") ? (
            <Card>
              <CardHeader
                eyebrow={plan?.name}
                title="Projected net worth"
                actions={
                  <Button size="sm" variant="ghost" asChild>
                    <Link to="/results">
                      Full results <ArrowRight />
                    </Link>
                  </Button>
                }
              />
              <CardBody>
                {isLoading ? <ChartLoading height={260} /> : null}
                {error ? <ErrorState error={error} title="Simulation failed" /> : null}
                {result ? (
                  <ProjectionChart
                    result={result}
                    basis={basis}
                    locale={f.locale}
                    currency={f.currency}
                    index={index}
                    plan={plan}
                    mode="netWorth"
                    kind="bar"
                    compact
                    legend
                    height={260}
                  />
                ) : null}
                {fi && fi.coastNumber !== null ? (
                  <div className="mt-2 text-[12px] text-ink-2">
                    <Info className="mr-1 inline size-3.5 text-ink-3" />
                    Coast FI number today:{" "}
                    <span className="num font-medium">{f.money(fi.coastNumber, true)}</span>
                    {fi.coastReached
                      ? " — reached: you could stop saving and still hit your FI target by retirement."
                      : " — not yet reached."}{" "}
                    <span className="text-ink-3">
                      (25× retirement spending, discounted at {f.percent(fi.realReturn)} real.)
                    </span>
                  </div>
                ) : null}
              </CardBody>
            </Card>
          ) : null}

          {on("checkin") ? <ChangesSinceCheckInCard planId={plan?.id} /> : null}

          <div className="grid gap-5 md:grid-cols-2">
            {on("milestones") ? (
              <MilestonesCard upcoming={upcoming} startYear={startYear} locale={f.locale} />
            ) : null}
            {on("warnings") ? <ChecksCard audit={audit} /> : null}
            {on("balances") ? (
              <Card>
                <CardHeader
                  eyebrow="Current finances"
                  title="Assets & liabilities"
                  actions={
                    doc?.finances.asOf ? (
                      <Badge>As of {formatMonth(doc.finances.asOf, f.locale)}</Badge>
                    ) : null
                  }
                />
                <CardBody className="flex flex-col gap-3 py-3">
                  {CATEGORY_ORDER.filter((c) => c !== "real-assets").map((cat) => {
                    const accts = (doc?.finances.accounts ?? []).filter(
                      (a) => ACCOUNT_TYPE_INFO[a.type].drawdown === cat,
                    );
                    if (!accts.length) return null;
                    return (
                      <div key={cat}>
                        <div className="mb-0.5 flex items-center gap-1.5 text-[11.5px] font-semibold text-ink-3 uppercase tracking-wide">
                          <span
                            className="size-2 rounded-[2px]"
                            style={{ background: categoryColor(theme, cat) }}
                          />
                          {CATEGORY_LABEL[cat]}
                        </div>
                        {accts.map((a) => (
                          <div
                            key={a.id}
                            className="flex items-center justify-between py-0.5 text-[13px]"
                          >
                            <span className="truncate">{a.name}</span>
                            <span className="num">
                              {f.moneyIn(a.balance, a.currency ?? f.currency)}
                            </span>
                          </div>
                        ))}
                      </div>
                    );
                  })}
                  {(doc?.finances.realAssets.length ?? 0) > 0 ? (
                    <div>
                      <div className="mb-0.5 flex items-center gap-1.5 text-[11.5px] font-semibold text-ink-3 uppercase tracking-wide">
                        <span
                          className="size-2 rounded-[2px]"
                          style={{ background: categoryColor(theme, "real-assets") }}
                        />
                        Property & real assets
                      </div>
                      {doc?.finances.realAssets.map((r) => (
                        <div
                          key={r.id}
                          className="flex items-center justify-between py-0.5 text-[13px]"
                        >
                          <span className="truncate">{r.name}</span>
                          <span className="num">
                            {f.moneyIn(r.currentValue, r.currency ?? f.currency)}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                  {now.liabilities > 0 ? (
                    <div>
                      <div className="mb-0.5 flex items-center gap-1.5 text-[11.5px] font-semibold text-ink-3 uppercase tracking-wide">
                        <span className="size-2 rounded-[2px] bg-negative" /> Liabilities
                      </div>
                      {doc?.finances.realAssets
                        .filter((r) => r.loan)
                        .map((r) => (
                          <div
                            key={r.id}
                            className="flex items-center justify-between py-0.5 text-[13px]"
                          >
                            <span className="truncate">{r.name} loan</span>
                            <span className="num text-negative">
                              −{f.moneyIn(r.loan!.balance, r.currency ?? f.currency)}
                            </span>
                          </div>
                        ))}
                      {doc?.finances.debts.map((d) => (
                        <div
                          key={d.id}
                          className="flex items-center justify-between py-0.5 text-[13px]"
                        >
                          <span className="truncate">{d.name}</span>
                          <span className="num text-negative">
                            −{f.moneyIn(d.balance, d.currency ?? f.currency)}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </CardBody>
              </Card>
            ) : null}
            {on("plans") && doc ? (
              <Card>
                <CardHeader
                  eyebrow="Scenarios"
                  title="Plans"
                  actions={
                    <Button size="sm" variant="ghost" asChild>
                      <Link to="/compare">
                        Compare <ArrowRight />
                      </Link>
                    </Button>
                  }
                />
                <CardBody className="flex flex-col gap-2">
                  {doc.plans.map((p) => (
                    <PlanCard key={p.id} plan={p} doc={doc} />
                  ))}
                </CardBody>
              </Card>
            ) : null}
          </div>
          {on("actions") ? (
            <Card>
              <CardHeader eyebrow="Shortcuts" title="Quick actions" />
              <CardBody className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
                <Quick to="/finances" icon={<Wallet />}>
                  Update balances
                </Quick>
                <Quick to="/progress" icon={<Camera />}>
                  Record a snapshot
                </Quick>
                <Quick to="/chance" icon={<Dices />}>
                  Run chance of success
                </Quick>
                <Quick to="/insights" icon={<SlidersHorizontal />}>
                  Solve & stress-test
                </Quick>
                <Quick to="/reports" icon={<Printer />}>
                  Print plan report
                </Quick>
              </CardBody>
            </Card>
          ) : null}
        </>
      )}
    </Page>
  );
}
