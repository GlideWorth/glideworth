/**
 * "Assumptions we made for you": the choices guided setup made without asking, read from the plan
 * itself (never hard-coded), each in plain words with the place to change it. Pure, so it is tested
 * without rendering.
 */
import {
  FREQUENCY_PER_YEAR,
  defaultsForCountry,
  type GlideworthDocument,
  type IncomeEvent,
  type Plan,
  type RateSpec,
} from "@glideworth/core";
import type { Intent } from "../plan-editor/state/intent";

export interface AssumptionItem {
  id: "length" | "retirement" | "pension" | "returns" | "shares";
  /** Actual model inputs, independent of formatting and the privacy mask. */
  inputs: unknown;
  title: string;
  text: string;
  /** Extra line, e.g. where to check a forecast. */
  note?: string;
  /** Opens the plan editor here. */
  action: { label: string; intent: Intent };
}

export interface Formatters {
  money: (v: number) => string;
  hidden?: boolean;
  moneyIn?: (v: number, currency: string) => string;
  percent: (v: number, digits?: number) => string;
}

const GOVERNMENT = ["state-pension", "social-security", "ca-cpp", "ca-oas"] as const;
const PENSION_NAME: Record<string, string> = {
  "state-pension": "State Pension",
  "social-security": "Social Security",
  "ca-cpp": "CPP",
  "ca-oas": "OAS",
};
/** What a country's government pension is called, for the "none included" line. */
const COUNTRY_PENSION: Record<string, IncomeEvent["type"]> = {
  US: "social-security",
  CA: "ca-cpp",
};

const isGovernment = (i: IncomeEvent) => (GOVERNMENT as readonly string[]).includes(i.type);

function rateText(spec: RateSpec, f: Formatters): string | null {
  if (spec.kind === "fixed") return f.percent(spec.rate, 1);
  if (spec.kind === "none") return f.percent(0, 0);
  return null;
}

function list(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

function ageOf(plan: Plan, kind: "retirement" | "life-expectancy", personId?: string) {
  for (const m of plan.milestones) {
    if (m.kind !== kind || !m.enabled) continue;
    for (const c of m.criteria)
      if (c.kind === "age" && (!personId || c.personId === personId))
        return { milestone: m, age: c.age, personId: c.personId };
  }
  return null;
}

function yearlyAmount(i: IncomeEvent): number {
  return i.frequency === "once" ? i.amount.value : i.amount.value * FREQUENCY_PER_YEAR[i.frequency];
}

export function assumptionsMadeForYou(
  doc: Pick<GlideworthDocument, "household">,
  plan: Plan,
  f: Formatters,
): AssumptionItem[] {
  const people = doc.household.people;
  const name = (id: string | undefined) => {
    const person = people.find((p) => p.id === id);
    if (f.hidden) return person?.role === "partner" ? "Partner" : "Primary person";
    return person?.name ?? "You";
  };
  const items: AssumptionItem[] = [];

  // How long the plan runs: each person's life-expectancy age.
  const ends = people
    .map((p) => ({ p, a: ageOf(plan, "life-expectancy", p.id) }))
    .filter((x) => x.a !== null);
  if (ends.length) {
    const same = ends.every((x) => x.a!.age === ends[0]!.a!.age);
    items.push({
      id: "length",
      inputs: ends.map(({ p, a }) => [p.id, p.birthMonth, a!.milestone.criteria]),
      title: "How long the plan runs",
      text: same
        ? `Until ${list(ends.map((x) => name(x.p.id)))} ${ends.length > 1 ? "are" : "is"} ${ends[0]!.a!.age}. Planning for a long life is the safer choice: the money has to last.`
        : `Until ${list(ends.map((x) => `${name(x.p.id)} is ${x.a!.age}`))}. Planning for a long life is the safer choice: the money has to last.`,
      action: {
        label: "Change the age",
        intent: { kind: "open-item", item: "milestone", id: ends[0]!.a!.milestone.id },
      },
    });
  }

  // Retirement age.
  const retire = ageOf(plan, "retirement");
  if (retire) {
    const pay = plan.income.filter(
      (i) =>
        i.enabled &&
        i.owner === retire.personId &&
        ["salary", "hourly", "self-employment"].includes(i.type),
    );
    const linked =
      pay.length > 0 &&
      pay.every(
        (i) =>
          i.range.end.kind === "milestone" &&
          i.range.end.milestoneId === retire.milestone.id &&
          i.range.end.offsetMonths === 0 &&
          !i.range.endInclusive,
      );
    items.push({
      inputs: [
        retire.milestone.criteria,
        pay.map((i) => [i.id, i.range.end, i.range.endInclusive]),
      ],
      id: "retirement",
      title: "When you retire",
      text: linked
        ? `${name(retire.personId)} stops work at ${retire.age}.`
        : `${name(retire.personId)}’s retirement milestone is age ${retire.age}. Check income dates separately.`,
      action: {
        label: "Change retirement age",
        intent: { kind: "open-item", item: "milestone", id: retire.milestone.id },
      },
    });
  }

  for (const income of plan.income) {
    if (!income.enabled || income.type !== "salary" || income.owner === retire?.personId) continue;
    const end = income.range.end;
    if (
      end.kind !== "age" ||
      end.personId !== income.owner ||
      end.offsetMonths !== 0 ||
      income.range.endInclusive
    )
      continue;
    items.push({
      id: "retirement",
      inputs: [income.owner, end],
      title: `${name(income.owner)}’s salary`,
      text: `Salary stops at age ${end.age}.`,
      action: {
        label: "Change salary dates",
        intent: { kind: "open-item", item: "income", id: income.id },
      },
    });
  }
  // Government pension: what the plan includes, or that it includes none.
  const pensions = plan.income.filter((i) => i.enabled && isGovernment(i));
  if (pensions.length) {
    for (const i of pensions) {
      const start = i.range.start.kind === "age" ? i.range.start.age : null;
      const kind = PENSION_NAME[i.type] ?? "State Pension";
      const currency = i.currency ?? doc.household.currency;
      const ukFull =
        i.type === "state-pension" &&
        i.country === "GB" &&
        currency === "GBP" &&
        i.frequency === "yearly" &&
        i.amount.basis === "real" &&
        i.amount.value === defaultsForCountry("GB").statePension?.annualAmount;
      const value = yearlyAmount(i);
      const amount =
        currency === doc.household.currency
          ? f.money(value)
          : (f.moneyIn?.(value, currency) ?? `${currency} ${value}`);
      const frequency = i.frequency === "once" ? "once" : "a year";
      const basis = i.amount.basis === "nominal" ? "future money" : "today's money";
      const from =
        start !== null &&
        i.range.start.kind === "age" &&
        i.range.start.personId === i.owner &&
        !i.range.start.offsetMonths &&
        Number.isInteger(start)
          ? `, from age ${start}`
          : "";
      items.push({
        id: "pension",
        inputs: [i.type, i.owner, i.amount, i.frequency, currency, i.country, i.range, i.change],
        title: `${name(i.owner)}'s ${kind}`,
        text: `${amount} ${frequency} in ${basis}${from}.${ukFull ? " This matches the full new State Pension estimate." : ""}`,
        ...(ukFull
          ? {
              note: "Yours may be lower if you have gaps in your National Insurance record. Check your forecast at gov.uk/check-state-pension, then lower it or remove it here.",
            }
          : {}),
        action: {
          label: ukFull ? "Lower or remove it" : "Change or remove it",
          intent: { kind: "open-item", item: "income", id: i.id },
        },
      });
    }
  } else {
    const type = COUNTRY_PENSION[doc.household.location.country] ?? "state-pension";
    const kind = PENSION_NAME[type]!;
    items.push({
      id: "pension",
      inputs: [type, doc.household.location.country],
      title: kind,
      text: `The plan includes no ${kind}, because the amount depends on your own record. If you expect one, add your estimate.`,
      action: { label: `Add ${kind}`, intent: { kind: "add-income", type } },
    });
  }

  // Investment return and inflation.
  const a = plan.assumptions;
  const growth = rateText(a.stockReturn, f);
  const dividends = rateText(a.dividendYield, f);
  const inflation = rateText(a.inflation, f);
  const withDividends =
    dividends && a.dividendYield.kind === "fixed" && a.dividendYield.rate > 0
      ? ` plus ${dividends} in dividends`
      : "";
  const shares = growth
    ? `Shares grow ${growth} a year${withDividends} (before inflation)`
    : "Shares follow the return you set";
  const prices = inflation
    ? `prices rise ${inflation} a year`
    : "prices follow the inflation you set";
  items.push({
    id: "returns",
    inputs: [a.stockReturn, a.dividendYield, a.inflation, a.cashReturn, a.bondReturn, a.bondYield],
    title: "Investment return and inflation",
    text: `${shares}, and ${prices}. Cash interest is ${rateText(a.cashReturn, f) ?? "variable"} and bond growth is ${rateText(a.bondReturn, f) ?? "variable"} plus ${rateText(a.bondYield, f) ?? "variable"} yield.`,
    action: { label: "Change the rates", intent: { kind: "section", section: "assumptions" } },
  });

  // Shares vs bonds.
  const b = a.bondAllocation;
  items.push({
    id: "shares",
    inputs: b,
    note: "This is the plan’s starting mix. Individual account settings can override it.",
    title: "What your investments hold",
    text:
      b.kind === "none" || (b.kind === "fixed" && b.share === 0)
        ? "All investments are treated as shares (stocks), with no bonds, unless you change it."
        : b.kind === "fixed"
          ? `Investments are treated as ${f.percent(1 - b.share, 0)} shares and ${f.percent(b.share, 0)} bonds.`
          : "Investments move from shares towards bonds over time, on the path you set.",
    action: { label: "Change the mix", intent: { kind: "section", section: "assumptions" } },
  });

  return items;
}
