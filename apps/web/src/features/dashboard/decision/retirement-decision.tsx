import {
  historicalReturnsLabels,
  MARKET_DATASETS,
  type ProjectionResult,
  SAMPLING_METHOD_LABEL,
  type SimulationInput,
} from "@glideworth/core";
import { usePostHog } from "@posthog/react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowRight, GitBranch } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "../../../components/ui/button";
import { Card } from "../../../components/ui/card";
import { Dialog, DialogClose, DialogContent } from "../../../components/ui/dialog";
import { PrivateText } from "../../../components/ui/private-text";
import { formatMonth } from "../../../lib/format";
import { householdMark } from "../../../lib/household-mark";
import { useFormat, useWorkspace } from "../../../lib/workspace";
import { useUi } from "../../../stores/ui";
import type { Comparison, Row, Spending } from "./compare";
import { type Choice, decisionOptions, flexRule } from "./options";
import { useComparison } from "./use-comparison";

const labels: Record<Choice, string> = {
  earlier: "A year earlier",
  planned: "As planned",
  later: "A year later",
  flex: "Flexible spending",
};

type Props = { input: SimulationInput; result: ProjectionResult };

export function RetirementDecision({ input, result }: Props) {
  // Include the materialised plan itself. A branch can inherit changes without a version
  // bump, and a change to Current finances leaves the plan's version alone.
  const key = useMemo(() => householdMark(input.household, [input.finances, input.plan]), [input]);
  return <DecisionCard key={key} input={input} result={result} />;
}

function DecisionCard({ input, result }: Props) {
  const { locale } = useFormat();
  const decision = useMemo(() => decisionOptions(input, result), [input, result]);
  const { start, cancel, progress, comparison, spending, error } = useComparison(input);
  const planned = formatMonth(result.summary.retirementMonth ?? result.meta.startMonth, locale);
  return (
    <Card
      id="retirement-decision"
      aria-labelledby="decision-title"
      className="@container overflow-hidden"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 bg-accent-soft/45 px-5 py-4">
        <div className="min-w-0 flex-1 basis-80">
          <div className="eyebrow mb-1 text-accent">Retirement options</div>
          <h2
            id="decision-title"
            className="display text-[19px] leading-tight font-semibold text-balance"
          >
            What would one more year of work buy me?
          </h2>
          {typeof decision === "string" ? (
            <p className="mt-1 text-[13px] text-ink-2">{decision}</p>
          ) : !comparison && !progress ? (
            <p className="mt-1 text-[13px] text-ink-2">
              Compare {planned} with nearby retirement dates
              {decision.flexStart ? " and spending less in bad markets" : ""}. See how much more you
              could spend each month. Your plan stays unchanged.
            </p>
          ) : null}
        </div>
        {typeof decision === "string" ? (
          <Button asChild>
            <Link to="/plans/$planId" params={{ planId: input.plan.id }}>
              Review plan <ArrowRight />
            </Link>
          </Button>
        ) : progress ? (
          <Button onClick={cancel}>Cancel</Button>
        ) : comparison && !error ? (
          <Button variant="ghost" onClick={cancel}>
            Close comparison
          </Button>
        ) : (
          <Button variant="primary" onClick={start}>
            {error ? "Try again" : "Compare options"} <ArrowRight />
          </Button>
        )}
      </header>
      {progress ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 text-[13px]">
          <span role="status">
            {progress.phase === "markets"
              ? "Comparing the same markets across dates…"
              : "Testing extra monthly spending at both dates…"}
          </span>
          <progress
            className="h-1.5 min-w-0 flex-1 accent-[var(--accent)]"
            aria-label="Comparison progress"
            value={progress.fraction}
          />
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="px-5 py-3 text-negative">
          {error}
        </p>
      ) : null}
      {comparison ? <Outcomes input={input} comparison={comparison} spending={spending} /> : null}
    </Card>
  );
}

function SpendingAnswer({ answer, money }: { answer: Spending; money: (n: number) => string }) {
  const f = useFormat();
  if ("reason" in answer) return <p role="status">{answer.reason}</p>;
  const delta = answer.later - answer.planned;
  const close = Math.abs(delta) <= answer.uncertainty;
  return (
    <div role="status" className="space-y-1">
      <p className="display text-[20px] leading-snug font-semibold">
        {f.hidden ? (
          "Monthly spending difference hidden"
        ) : close ? (
          "No clear difference in monthly spending"
        ) : (
          <>
            About {money(Math.abs(delta))} {delta > 0 ? "more" : "less"} a month in retirement
          </>
        )}
      </p>
      <p className="text-[13px] text-ink-2">
        To match the current plan’s {f.percent(answer.target, 1)} funding rate, we tested extra
        spending above your budget. That came to <PrivateText>{money(answer.planned)}</PrivateText>{" "}
        a month if you retire as planned and <PrivateText>{money(answer.later)}</PrivateText> if you
        work another year.
      </p>
    </div>
  );
}

function duration(months: number) {
  return months % 12 === 0
    ? `${months / 12} ${months === 12 ? "year" : "years"}`
    : `${months} ${months === 1 ? "month" : "months"}`;
}

function Outcomes({
  input,
  comparison: c,
  spending,
}: {
  input: SimulationInput;
  comparison: Comparison;
  spending?: Spending;
}) {
  const f = useFormat();
  const money = (n: number) => f.moneyIn(n, input.household.currency);
  const date = (month: string) => formatMonth(month, f.locale);
  const { rows, scenarios, weak, cuts } = c;
  const planned = rows.find((r) => r.choice === "planned")!;
  const readOnly = useUi((s) => s.readOnly);
  const [selected, setSelected] = useState<Row | null>(null);
  const [saved, setSaved] = useState<Partial<Record<Choice, string>>>({});
  const mc = input.plan.monteCarlo;
  const data =
    mc.method !== "normal" && mc.dataset !== "us-1871-local" ? MARKET_DATASETS[mc.dataset] : null;
  const adjusted = historicalReturnsLabels(mc);
  const rule = `From ${c.flexStart ? date(c.flexStart) : ""}, cut optional spending by ${f.percent(flexRule.cut, 0)} in years when investments start at least ${f.percent(flexRule.drawdown, 0)} below their previous high. Restore it when they recover above that threshold.`;
  return (
    <div className="space-y-4 border-t border-border px-5 py-4 text-[13px]">
      {spending ? <SpendingAnswer answer={spending} money={money} /> : null}
      <div>
        <h3 className="font-semibold">At your planned spending</h3>
        <p className="mt-0.5 text-[12px] text-ink-2">
          The same {scenarios} market scenarios through {date(c.endMonth)}. All figures in today’s{" "}
          {input.household.currency}. {adjusted?.short}
        </p>
      </div>
      <ul className="divide-y divide-border border-y border-border">
        {rows.map((row) => {
          const id = saved[row.choice];
          return (
            <li
              key={row.choice}
              className="grid grid-cols-2 items-center gap-x-3 gap-y-2 py-3 @3xl:grid-cols-[1.1fr_1fr_1.2fr_1fr_auto]"
            >
              <div>
                <h4 className="font-semibold">{labels[row.choice]}</h4>
                <div className="num text-[12px] text-ink-2">{date(row.month)}</div>
              </div>
              <div className="min-w-0">
                <div className="num font-semibold">
                  {row.funded}{" "}
                  <span className="text-[12px] font-normal text-ink-2">of {scenarios} funded</span>
                </div>
                <div aria-hidden className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-3">
                  <div
                    className="h-full rounded-full bg-accent"
                    style={{ width: `${(100 * row.funded) / scenarios}%` }}
                  />
                </div>
              </div>
              <div>
                <div className="text-[12px] text-ink-2">Essentials short</div>
                <span className="num font-medium">
                  {row.essentialsShort} of {scenarios}
                </span>
                {weak ? (
                  <div className="text-[12px] text-ink-2">
                    {row.essentialsShortInWeakMarkets} of {weak} weak markets
                  </div>
                ) : null}
              </div>
              <div className="min-w-0">
                <div className="text-[12px] text-ink-2">Typical savings left</div>
                <div className="num font-medium [overflow-wrap:anywhere]">
                  <PrivateText>{money(row.medianEnd)}</PrivateText>
                </div>
              </div>
              <div className="col-span-2 @3xl:col-span-1 @3xl:w-20">
                {id ? (
                  <Link
                    className="font-medium text-accent underline"
                    to="/plans/$planId"
                    params={{ planId: id }}
                  >
                    View branch
                  </Link>
                ) : row.patch.length && !readOnly ? (
                  <Button
                    size="sm"
                    aria-label={`Preview ${labels[row.choice].toLowerCase()}`}
                    onClick={() => setSelected(row)}
                  >
                    Preview
                  </Button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      <p className="text-[12px] leading-relaxed text-ink-2">
        Funded means every year was covered, after any optional cuts. Essentials short counts
        scenarios where even one essential cost went unpaid.
        {weak
          ? ` Weak markets are the lowest fifth by stock returns after inflation over the first ${duration(c.weakYears * 12)} of planned retirement, including ties.`
          : " These scenarios don’t have a distinct group of weak early stock returns."}
      </p>
      {cuts ? (
        <div className="space-y-1 rounded-lg bg-surface-2 px-4 py-3">
          <h3 className="font-semibold">What flexible spending would take</h3>
          <p>{rule}</p>
          <p>
            Cuts occurred in{" "}
            <strong>
              {cuts.affected} of {scenarios}
            </strong>{" "}
            scenarios.
            {cuts.affected > 0 ? (
              <>
                {" "}
                In those, the typical cut was{" "}
                <strong>
                  <PrivateText>{money(cuts.medianMonthly)}</PrivateText> a month
                </strong>{" "}
                for <strong>{duration(cuts.medianMonths)}</strong> in total. The longest stretch was{" "}
                {duration(cuts.longestMonths)} in a row.
              </>
            ) : null}
          </p>
        </div>
      ) : null}
      {c.notes.map((note) => (
        <p key={note} className="text-ink-2">
          {note}
        </p>
      ))}
      <details className="text-[12px] leading-relaxed text-ink-2">
        <summary className="cursor-pointer font-medium text-ink">
          How we compared these options
        </summary>
        <div className="mt-2 max-w-3xl space-y-2">
          <p>
            Only items linked to retirement move, including pay, contributions and expenses for
            anyone sharing that date. Fixed dates stay put. Savings left is the median amount in
            liquid accounts at the end, less debts and any loans included in the plan’s liquid net
            worth.
          </p>
          {spending && "target" in spending ? (
            <p>
              We tested extra spending from each retirement month, increasing it with inflation
              until fewer scenarios covered all expenses. We subtract the extra amount already
              possible on the planned date. The search narrowed each monthly limit to within{" "}
              <PrivateText>{money(Math.ceil(spending.uncertainty))}</PrivateText> on these paths.
            </p>
          ) : null}
          {cuts ? (
            <p>
              Only discretionary expenses and the optional share of mixed expenses can be cut. We
              measure the reduction before any unpaid bills. Typical amounts and durations are
              medians among scenarios with cuts, averaging each scenario’s reduction over the months
              in its affected years. The investment high tracks returns including dividends and
              fees, excluding money added or withdrawn.
            </p>
          ) : null}
          <p>
            {SAMPLING_METHOD_LABEL[mc.method]}.{" "}
            {mc.method !== "historical-sequential" ? `Seed ${c.seed}. ` : ""}
            {adjusted?.label} Even if every scenario is funded, future results can differ. The
            sample may also differ from Chance of success, which uses its own run and funding goal.
          </p>
          {data ? (
            <p>
              {data.label}. {data.attribution}
            </p>
          ) : null}
        </div>
      </details>
      {selected && !readOnly ? (
        <BranchPreview
          input={input}
          row={selected}
          planned={planned}
          scenarios={scenarios}
          rule={rule}
          close={() => setSelected(null)}
          onSave={(id) => {
            setSaved({ ...saved, [selected.choice]: id });
            setSelected(null);
          }}
        />
      ) : null}
    </div>
  );
}

function BranchPreview({
  input,
  row,
  planned,
  scenarios,
  rule,
  close,
  onSave,
}: {
  input: SimulationInput;
  row: Row;
  planned: Row;
  scenarios: number;
  rule: string;
  close: () => void;
  onSave: (id: string) => void;
}) {
  const f = useFormat();
  const qc = useQueryClient();
  const posthog = usePostHog();
  const local = useWorkspace().data?.source === "sample";
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const date = (month: string) => formatMonth(month, f.locale);
  const flex = row.choice === "flex";
  const name = `${flex ? "Flexible spending" : "Retire"} · ${date(row.month)}`;
  async function save() {
    setBusy(true);
    setFailed(false);
    try {
      const { saveDecision } = await import("./save");
      onSave(await saveDecision(qc, input, row.patch, name));
      posthog?.capture("retirement_branch_saved");
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent
        title="Preview branch"
        description="The original plan stays unchanged. The extra spending tested above won’t be added."
      >
        <div className="space-y-3 text-[13px]">
          <p className="font-semibold">{name}</p>
          {flex ? (
            <p>
              Keep retirement at {date(row.month)}. {rule}
            </p>
          ) : (
            <p>
              Move retirement from {date(planned.month)} to {date(row.month)}. All pay, saving and
              expenses linked to it move too. Fixed dates stay the same.
            </p>
          )}
          <p>
            Fully funded in {row.funded} of {scenarios} scenarios, compared with {planned.funded} as
            planned. Essentials went short in {row.essentialsShort}, compared with{" "}
            {planned.essentialsShort}.
          </p>
          <p className="text-ink-2">
            The branch keeps this version of the plan.{" "}
            {local ? "It stays in this browser only." : null}
          </p>
          {failed ? (
            <p role="alert" className="text-negative">
              Couldn’t save the branch. Check your plans and refresh before retrying.
            </p>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <DialogClose asChild>
              <Button disabled={busy}>Cancel</Button>
            </DialogClose>
            <Button variant="primary" disabled={busy} onClick={() => void save()}>
              <GitBranch /> {busy ? "Saving…" : "Save as branch"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
