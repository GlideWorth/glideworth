import { buildSimulationInput, parseMonth, type ProjectionResult } from "@glideworth/core";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { ArrowRight, ChartSpline, LockKeyhole, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Wordmark } from "../../components/layout/logo";
import { Button } from "../../components/ui/button";
import { Field, Input, inputBase } from "../../components/ui/input";
import { useSession } from "../../lib/auth";
import { COUNTRY_LIST, countryInfo, regionRequired } from "../../lib/countries";
import { formatMoney, formatPercent, parseLocaleNumber } from "../../lib/format";
import { total } from "../../lib/money";
import { DEFAULT_PLAN_DEFAULTS } from "../../stores/prefs";
import { runSimulation } from "../../workers/sim-client";
import { clearHandoff } from "../cloud/handoff";
import { countryFromLocale } from "../import/starter";
import { buildSetupDocument, defaultAnswers } from "./build-document";
import {
  Estimate,
  estimateAnswers,
  estimateCountry,
  forgetEstimate,
  keepEstimate,
} from "./estimate";

function initialValues(country: string) {
  const defaults = defaultAnswers(country);
  return {
    country,
    region: defaults.region ?? "",
    age: "",
    invested: "",
    salary: "",
    monthly: "",
    retire: String(defaults.retirementAge),
    until: String(defaults.lifeExpectancy),
  };
}

type Values = ReturnType<typeof initialValues>;
type Numeric = Exclude<keyof Values, "country" | "region">;

function validate(values: Values, locale: string) {
  const errors: Partial<Record<Numeric, string>> = {};
  function number(key: Numeric, min: number, max?: number) {
    const n = parseLocaleNumber(values[key], locale);
    if (
      n === null ||
      n < min ||
      n > (max ?? Number.MAX_SAFE_INTEGER) ||
      (max && !Number.isInteger(n))
    ) {
      if (values[key])
        errors[key] = max
          ? `Enter a whole age from ${min} to ${max}.`
          : min
            ? "Enter a positive amount."
            : "Enter zero or a positive amount.";
    }
    return n;
  }
  const age = number("age", 16, 100);
  const retire = number("retire", 16, 100);
  const until = number("until", 17, 120);
  if (age && retire && retire < age) errors.retire = "Choose your age now or later.";
  if (until && retire && until <= retire) errors.until = "Plan beyond retirement.";
  const parsed = Estimate.safeParse({
    country: values.country,
    region: values.region || undefined,
    age,
    retire,
    until,
    invested: number("invested", 0),
    salary: number("salary", 0),
    monthly: number("monthly", 0.01),
  });
  return { errors, estimate: parsed.data };
}

/** Delay rapid edits, and never label an earlier result with newer inputs. */
function useEstimate(estimate: Estimate | undefined) {
  const [projection, setProjection] = useState<{
    estimate: Estimate;
    result: ProjectionResult | null;
  }>();
  useEffect(() => {
    if (!estimate) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const now = new Date();
        const doc = buildSetupDocument(estimateAnswers(estimate, now), { now });
        const { result } = await runSimulation(buildSimulationInput(doc, doc.plans[0]!.id));
        if (active) setProjection({ estimate, result });
      } catch {
        if (active) setProjection({ estimate, result: null });
      }
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [estimate]);
  return projection?.estimate === estimate ? projection?.result : undefined;
}

export function EstimatePage() {
  const session = useSession();
  const navigate = useNavigate();
  const { country } = useSearch({ strict: false });
  const [values, setValues] = useState(() => {
    const selected =
      country && estimateCountry(country) ? country : countryFromLocale(navigator.language);
    return initialValues(estimateCountry(selected) ? selected : "US");
  });
  const [blocked, setBlocked] = useState(false);
  const info = countryInfo(values.country)!;
  const { currency, locale } = defaultAnswers(values.country);
  const { errors, estimate } = useMemo(() => validate(values, locale), [values, locale]);
  const result = useEstimate(estimate);
  const needsRegion = !values.region && regionRequired(values.country);
  const signup = session.data?.kind === "cloud-signed-out";
  const update = (patch: Partial<Values>) => setValues((v) => ({ ...v, ...patch }));
  const reset = () => {
    forgetEstimate();
    setBlocked(false);
    setValues(initialValues(values.country));
  };
  function proceed() {
    if (!estimate || !result) return;
    if (!keepEstimate(estimate)) {
      setBlocked(true);
      return;
    }
    clearHandoff();
    if (signup) void navigate({ to: "/signup" });
    else void navigate({ to: "/welcome/setup", search: { from: "estimate" } });
  }
  function field(key: Numeric, label: string, placeholder?: string) {
    const money = key === "salary" || key === "invested" || key === "monthly";
    return (
      <Field label={label} error={errors[key]}>
        {(id, a11y) => (
          <div className="relative">
            <Input
              id={id}
              {...a11y}
              className={money ? "num h-10 pr-14 text-base" : "num h-10 text-base"}
              autoComplete="off"
              inputMode={money ? "decimal" : "numeric"}
              placeholder={placeholder}
              value={values[key]}
              onChange={(e) => update({ [key]: e.target.value })}
            />
            {money && (
              <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-ink-3">
                {currency}
              </span>
            )}
          </div>
        )}
      </Field>
    );
  }
  return (
    <main className="mx-auto max-w-[1080px] px-4 pt-5 pb-14 sm:px-8">
      <header className="flex items-center justify-between gap-3">
        <Wordmark />
        <Button variant="ghost" onClick={reset}>
          <RotateCcw /> Clear numbers
        </Button>
      </header>
      <div className="mt-10 mb-7 sm:mt-14">
        <p className="eyebrow">Retirement estimate</p>
        <h1 className="display mt-2 text-[34px] leading-tight font-semibold text-balance sm:text-[46px]">
          When could you stop working?
        </h1>
        <p className="mt-2 text-[15px] text-ink-2">
          Try a retirement age and see how long your investments could cover your spending. No
          account needed.
        </p>
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-10">
        <section aria-label="Your numbers" className="grid gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Country">
              {(id) => (
                <select
                  id={id}
                  value={values.country}
                  className={inputBase + " h-10"}
                  onChange={(e) => {
                    const next = initialValues(e.target.value);
                    // Never reinterpret a formatted amount as a different currency or locale.
                    setValues({
                      ...next,
                      age: values.age,
                      retire: values.retire,
                      until: values.until,
                    });
                  }}
                >
                  {COUNTRY_LIST.filter((c) => estimateCountry(c.code)).map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            {info.regions && (
              <Field label={info.regionLabel!}>
                {(id) => (
                  <select
                    id={id}
                    className={inputBase + " h-10"}
                    value={values.region}
                    onChange={(e) => update({ region: e.target.value })}
                  >
                    <option value="">Choose {info.regionLabel?.toLowerCase()}</option>
                    {info.regions!.map((r) => (
                      <option key={r.value} value={r.value}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
            )}
          </div>
          <div className="grid grid-cols-3 gap-3">
            {field("age", "Your age")}
            {field("retire", "Retire at")}
            {field("until", "Plan until")}
          </div>
          {field("invested", "Savings and investments today", "Exclude your home")}
          {field("salary", "Annual salary before tax", "Enter 0 if retired")}
          {field("monthly", "Monthly spending", "Now and in retirement")}
          <p className="flex gap-2 text-[12px] leading-relaxed text-ink-2">
            <LockKeyhole className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
            Your numbers stay in this tab until you choose to continue.
          </p>
        </section>

        <section
          aria-label="Your estimate"
          className="min-w-0 rounded-2xl border border-border bg-surface p-5 shadow-card sm:p-7"
        >
          <p className="eyebrow">In today’s money</p>
          {!estimate ? (
            <div className="py-7">
              <ChartSpline className="mb-4 size-8 text-accent" aria-hidden />
              <h2 className="display text-2xl font-semibold">See your savings over time</h2>
              <p className="mt-2 text-sm text-ink-2">
                {needsRegion
                  ? `Choose your ${info.regionLabel?.toLowerCase()} for a local tax estimate. `
                  : ""}
                Enter your age, savings, salary and monthly spending to see the projection here.
              </p>
              {!values.age && !values.salary && !values.monthly && !values.invested && (
                <Button
                  className="mt-4"
                  onClick={() =>
                    update({
                      age: "40",
                      invested: "150000",
                      salary: "80000",
                      monthly: "3500",
                      region: values.region || (needsRegion ? info.regions![0]!.value : ""),
                    })
                  }
                >
                  Use example numbers
                </Button>
              )}
            </div>
          ) : (
            <>
              <div className="ph-no-capture my-4 flex items-center gap-4">
                <label className="shrink-0 text-sm font-medium" htmlFor="retire-range">
                  Retire at {estimate.retire}
                </label>
                <input
                  id="retire-range"
                  type="range"
                  min={estimate.age}
                  max={Math.min(100, estimate.until - 1)}
                  className="h-8 min-w-0 flex-1 cursor-pointer accent-accent"
                  value={estimate.retire}
                  onChange={(e) => update({ retire: e.target.value })}
                />
              </div>
              <div
                aria-live="polite"
                aria-busy={result === undefined}
                className="ph-no-capture min-h-56"
              >
                {result === undefined ? (
                  <p>Updating projection…</p>
                ) : result === null ? (
                  <p role="alert">
                    We couldn’t calculate this estimate. Check the ages and amounts and try again.
                  </p>
                ) : (
                  <Outcome result={result} estimate={estimate} />
                )}
              </div>
            </>
          )}
          <details className="mt-4 border-t border-border pt-3 text-[13px] leading-relaxed text-ink-2">
            <summary className="cursor-pointer font-medium text-ink">
              How this estimate works
            </summary>
            <p className="mt-2">
              One person with a birthday this month. Salary stops at retirement. Spending stays
              level after inflation. We estimate local taxes and invest any surplus in one taxable
              account, with the starting balance as its cost basis.
            </p>
            <p className="mt-2">
              The projection uses fixed annual assumptions of{" "}
              {formatPercent(DEFAULT_PLAN_DEFAULTS.inflation, locale)} inflation,{" "}
              {formatPercent(DEFAULT_PLAN_DEFAULTS.stockReturn, locale)} stock price growth and{" "}
              {formatPercent(DEFAULT_PLAN_DEFAULTS.bondReturn, locale)} bond price growth, plus
              investment income. Actual returns vary.
            </p>
            <p className="mt-2">
              It excludes pensions, government benefits, property and debts. Add those and test
              different market conditions in the full planner.
            </p>
          </details>
          {estimate && result && (
            <div className="mt-5">
              <Button variant="primary" size="lg" disabled={session.isLoading} onClick={proceed}>
                {signup ? "Sign up to save my estimate" : "Review in guided setup"} <ArrowRight />
              </Button>
              <p className="mt-2 text-xs leading-relaxed text-ink-2">
                Continuing keeps these inputs in this browser for up to 24 hours. Review them before
                creating a plan.
              </p>
              {blocked && (
                <p role="alert" className="mt-2 text-sm text-negative">
                  This browser blocked storage. Allow site storage to carry your numbers into setup.
                </p>
              )}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

function Outcome({ result, estimate }: { result: ProjectionResult; estimate: Estimate }) {
  const { summary, periods } = result;
  const { currency, locale } = defaultAnswers(estimate.country);
  const money = (v: number) => formatMoney(v, { currency, locale });
  const gap = periods.find((p) => p.status === "shortfall");
  const beforeRetirement = gap && summary.retirementYear && gap.year < summary.retirementYear;
  const values = [estimate.invested, ...periods.map((p) => total(p, "netWorth", "real"))];
  const peak = Math.max(1, ...values);
  // Account for partial first and last tax years. The marker belongs at the
  // retirement month, even when the birthday falls in the middle of a tax year.
  const start = parseMonth(result.meta.startMonth);
  const months = parseMonth(result.meta.endMonth) - start + 1;
  const x = (month: number) => (month / months) * 460;
  const elapsed = [0, ...periods.map((p) => parseMonth(p.startMonth) - start + p.months)];
  const y = (v: number) => 130 - (v / peak) * 126;
  const line = values.map((v, i) => `${i ? "L" : "M"}${x(elapsed[i]!)},${y(v)}`).join(" ");
  const retirement = summary.retirementMonth ? parseMonth(summary.retirementMonth) - start : -1;
  const year = summary.retirementMonth?.slice(0, 4);
  const index = elapsed.findIndex((m) => m > retirement);
  const fraction = index > 0 ? (retirement - elapsed[index - 1]!) / periods[index - 1]!.months : 0;
  const marker =
    index > 0
      ? values[index - 1]! + fraction * (values[index]! - values[index - 1]!)
      : estimate.invested;
  return (
    <>
      <h2 className="display text-[26px] leading-tight font-semibold text-balance">
        {gap ? `First shortfall in ${gap.year}` : `Spending covered to age ${estimate.until}`}
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-ink-2">
        {gap
          ? `You’d be short by ${money(total(gap, "shortfall", "real"))} that year. ${beforeRetirement ? "The gap starts before retirement. Check your pay and spending." : "Try retiring later or spending less."}`
          : `With spending of ${money(estimate.monthly)} a month, you’d finish with ${money(summary.endNetWorthReal)}.`}
      </p>
      <figure className="mt-5">
        <figcaption className="flex flex-wrap justify-between gap-2 text-xs font-medium text-ink-2">
          <span>Projected net worth</span>
          {retirement >= 0 && <span>Retirement in {year}</span>}
        </figcaption>
        <svg viewBox="0 0 460 136" className="mt-2 w-full overflow-visible" aria-hidden="true">
          <path d={`${line} L460,130 L0,130 Z`} fill="var(--accent)" opacity=".12" />
          <path d="M0 130H460" stroke="var(--border-strong)" />
          <path
            d={line}
            stroke="var(--accent)"
            strokeWidth="2.5"
            fill="none"
            strokeLinejoin="round"
          />
          {retirement >= 0 && (
            <g stroke="var(--accent)">
              <path d={`M${x(retirement)},2 V130`} strokeDasharray="4 4" />
              <circle
                cx={x(retirement)}
                cy={y(marker)}
                r="4"
                fill="var(--surface)"
                strokeWidth="2.5"
              />
            </g>
          )}
        </svg>
        <div className="num flex justify-between text-xs text-ink-2">
          <span>Today · {money(estimate.invested)}</span>
          <span>
            Age {estimate.until} · {money(summary.endNetWorthReal)}
          </span>
        </div>
      </figure>
      <p className="mt-4 text-xs leading-relaxed text-ink-2">
        One projection with steady returns, estimated taxes and no pension income. Markets can
        change the outcome.
      </p>
    </>
  );
}
