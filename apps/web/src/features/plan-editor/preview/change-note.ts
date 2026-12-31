/**
 * "What did my last edit do?" The plan editor keeps the projection from before the last edit, names
 * the edit (the item and its old and new value where a plan diff shows it cheaply) and lists the
 * outcomes that moved. Pure: the live projection feeds it, the chart and the note read it.
 */
import type {
  DateRef,
  Plan,
  ProjectionResult,
  SimulationInput,
  ValueBasis,
} from "@glideworth/core";
import { balancesAtClose } from "../../../lib/liquidity";
import { type BalanceMetric, total } from "../../../lib/money";
import type { HistoryEntry } from "../state/doc-store";
import { amountUnit } from "../state/labels";

// ---------------------------------------------------------------------------------------------
// Naming the edit
// ---------------------------------------------------------------------------------------------

export interface EditDescription {
  /** What changed: an item's name, "Added Car", or null when it cannot be told cheaply. */
  subject: string | null;
  from?: string;
  to?: string;
}

export interface DescribeFormat {
  moneyIn: (v: number, currency: string, compact?: boolean) => string;
  currency: string;
  /** Month index of a date reference, or null for "never"; omit to skip date wording. */
  resolve?: (ref: DateRef) => number | null;
  month?: (i: number) => string;
}

type Item = { id: string; name: string };
const LISTS = [
  ["income", "income"],
  ["expenses", "expense"],
  ["flows", "flow"],
  ["milestones", "milestone"],
] as const;

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

const SECTION_NAME: Record<string, string> = {
  assumptions: "Assumptions",
  tax: "Taxes",
  taxStrategy: "Tax strategy",
  drawdown: "Withdrawal order",
  withdrawalStrategy: "Withdrawals",
  flexSpending: "Flexible spending",
  riskGuardrails: "Spending guardrails",
  accountSettings: "Account settings",
  plannedAccounts: "Planned accounts",
  realAssetSettings: "Property and other assets",
  plannedRealAssets: "Planned assets",
  debtSettings: "Debts",
  startingConditions: "Starting point",
  monteCarlo: "Chance of success settings",
};

/** Name the difference between two versions of a plan. */
export function describeEdit(before: Plan, after: Plan, fmt: DescribeFormat): EditDescription {
  const changes: { kind: string; before?: Item; after?: Item }[] = [];
  for (const [key, kind] of LISTS) {
    const was = new Map((before[key] as Item[]).map((x) => [x.id, x]));
    const now = new Map((after[key] as Item[]).map((x) => [x.id, x]));
    for (const [id, x] of now) {
      const old = was.get(id);
      if (!old) changes.push({ kind, after: x });
      else if (!same(old, x)) changes.push({ kind, before: old, after: x });
    }
    for (const [id, x] of was) if (!now.has(id)) changes.push({ kind, before: x });
  }
  if (changes.length === 1) {
    const c = changes[0]!;
    if (!c.before) return { subject: `Added ${c.after!.name || "an item"}` };
    if (!c.after) return { subject: `Removed ${c.before.name || "an item"}` };
    return { subject: c.after.name || "Untitled", ...valueChange(c.before, c.after, fmt) };
  }
  if (changes.length > 1) return { subject: null };
  const keys = Object.keys(after).filter(
    (k) => k !== "version" && k !== "updatedAt" && !same((before as never)[k], (after as never)[k]),
  );
  if (keys.length === 1 && SECTION_NAME[keys[0]!]) return { subject: SECTION_NAME[keys[0]!]! };
  return { subject: null };
}

interface Valued {
  amount?: { value: number };
  currency?: string;
  type?: string;
  frequency?: string;
  enabled?: boolean;
  range?: { start: DateRef; end: DateRef };
}

/** The one value that moved on an item, when it is the amount, an on/off switch or an end/start date. */
function valueChange(a: Item, b: Item, fmt: DescribeFormat): { from?: string; to?: string } {
  const x = a as Item & Valued;
  const y = b as Item & Valued;
  if (x.amount && y.amount && x.amount.value !== y.amount.value && sameExcept(x, y, "amount")) {
    const money = (e: Valued) =>
      `${fmt.moneyIn(e.amount!.value, e.currency ?? fmt.currency)}${
        e.type && e.frequency ? amountUnit(e as never) : ""
      }`;
    return { from: money(x), to: money(y) };
  }
  if (x.enabled !== undefined && x.enabled !== y.enabled && sameExcept(x, y, "enabled"))
    return { from: x.enabled ? "on" : "off", to: y.enabled ? "on" : "off" };
  if (fmt.resolve && fmt.month && x.range && y.range && sameExcept(x, y, "range")) {
    for (const edge of ["start", "end"] as const) {
      if (same(x.range[edge], y.range[edge])) continue;
      if (
        !same(
          x.range[edge === "start" ? "end" : "start"],
          y.range[edge === "start" ? "end" : "start"],
        )
      )
        return {};
      const when = (r: DateRef) => {
        const m = fmt.resolve!(r);
        return m === null ? "never" : fmt.month!(m);
      };
      const verb = edge === "start" ? "starts" : "ends";
      return { from: `${verb} ${when(x.range[edge])}`, to: when(y.range[edge]) };
    }
  }
  return {};
}

function sameExcept(a: object, b: object, key: string): boolean {
  const strip = (o: object) => ({ ...o, [key]: undefined });
  return same(strip(a), strip(b));
}

// ---------------------------------------------------------------------------------------------
// What moved
// ---------------------------------------------------------------------------------------------

export interface OutcomeChip {
  id: "stop-working" | "left-at-end" | "chance";
  label: string;
  from: string;
  to: string;
}

/** The outcomes that changed between two projections, as they would be displayed. */
export function outcomeChips(
  before: ProjectionResult,
  after: ProjectionResult,
  basis: ValueBasis,
  money: (v: number) => string,
): OutcomeChip[] {
  const chips: OutcomeChip[] = [];
  const stop = (r: ProjectionResult) =>
    r.summary.retirementYear === null ? "not reached" : String(r.summary.retirementYear);
  if (stop(before) !== stop(after))
    chips.push({ id: "stop-working", label: "Stop working", from: stop(before), to: stop(after) });
  const end = (r: ProjectionResult) => {
    const last = r.periods[r.periods.length - 1];
    return last ? money(total(last, "netWorth", basis)) : "—";
  };
  if (end(before) !== end(after))
    chips.push({ id: "left-at-end", label: "Left at the end", from: end(before), to: end(after) });
  return chips;
}

/** The chance-of-success chip, or null while either side is unknown or it did not move. */
export function chanceChip(
  before: number | null | undefined,
  after: number | null | undefined,
  percent: (v: number) => string,
): OutcomeChip | null {
  if (before == null || after == null) return null;
  if (percent(before) === percent(after)) return null;
  return { id: "chance", label: "Chance it lasts", from: percent(before), to: percent(after) };
}

/** Access-only edits can change a line without changing total wealth. */
export function sameProjection(a: ProjectionResult, b: ProjectionResult): boolean {
  if (a.periods.length !== b.periods.length) return false;
  if (a.summary.retirementYear !== b.summary.retirementYear) return false;
  return a.periods.every((p, i) => {
    const q = b.periods[i]!;
    if (
      p.startMonth !== q.startMonth ||
      p.months !== q.months ||
      p.priceIndex !== q.priceIndex ||
      p.status !== q.status
    )
      return false;
    const left = balancesAtClose(p, "nominal");
    const right = balancesAtClose(q, "nominal");
    return (Object.keys(left) as BalanceMetric[]).every(
      (key) => Math.abs(left[key] - right[key]) < 0.5,
    );
  });
}

// ---------------------------------------------------------------------------------------------
// Following the edits
// ---------------------------------------------------------------------------------------------

/** A projection the editor showed, with the plan, input and undo history it came from. */
export interface Shown {
  result: ProjectionResult;
  plan: Plan;
  input: SimulationInput;
  past: readonly HistoryEntry[];
  future: readonly HistoryEntry[];
}

export interface LastChange {
  /** Distinguishes one change from the next (the note re-announces on a new id). */
  id: number;
  before: Shown;
  after: Shown;
  /** Undo steps that take the plan back to `before` (history groups count once). */
  steps: number;
}

export interface ChangeTracker {
  shown: Shown | null;
  change: LastChange | null;
  seq: number;
}

export const emptyTracker = (): ChangeTracker => ({ shown: null, change: null, seq: 0 });

/** Undo steps between two history stacks, when `later` only adds entries on top of `earlier`. */
export function stepsBetween(
  earlier: readonly HistoryEntry[],
  later: readonly HistoryEntry[],
): number | null {
  if (later.length < earlier.length) return null;
  // A coalesced edit replaces the top entry (same `before`): that is the same step continuing.
  for (let i = 0; i < earlier.length; i++) {
    const e = earlier[i]!;
    const l = later[i]!;
    if (e !== l && !(i === earlier.length - 1 && e.before === l.before && e.entity === l.entity))
      return null;
  }
  const added = later.slice(earlier.length);
  let steps = 0;
  let group: number | undefined;
  for (const e of added) {
    if (e.group === undefined || e.group !== group) steps++;
    group = e.group;
  }
  return steps;
}

/**
 * Fold a newly shown projection into the tracker. A projection that follows new edits starts a change
 * (before = what was shown); one that continues the same edit (typing into one field coalesces into a
 * single undo step) keeps the change's "before". Undo, redo and a projection identical to "before"
 * clear it; a re-run with no new edits (the server synced) keeps it.
 */
export function trackShown(t: ChangeTracker, next: Shown): ChangeTracker {
  const prev = t.shown;
  const reset = { ...t, shown: next, change: null };
  if (!prev || prev.plan.id !== next.plan.id) return reset;
  if (next.past.length < prev.past.length || next.future.length > 0) return reset;
  const cur = t.change;
  if (cur && stepsBetween(cur.after.past, next.past) === 0) {
    const steps = stepsBetween(cur.before.past, next.past);
    if (steps === null || steps === 0 || sameProjection(cur.before.result, next.result))
      return reset;
    return { ...t, shown: next, change: { ...cur, after: next, steps } };
  }
  const steps = stepsBetween(prev.past, next.past);
  if (steps === null) return reset;
  if (steps === 0) return { ...t, shown: next };
  if (sameProjection(prev.result, next.result)) return reset;
  const seq = t.seq + 1;
  return { shown: next, seq, change: { id: seq, before: prev, after: next, steps } };
}
