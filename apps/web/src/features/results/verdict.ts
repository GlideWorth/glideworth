/**
 * The one-sentence verdict Simple view leads with, on Results and on the dashboard, from figures the
 * projection already has (its summary and its periods). It adds no calculation of its own: both pages
 * read the same facts here and only word the sentence for where it appears.
 */
import {
  agesAtMilestone,
  type Milestone,
  type ProjectionResult,
  retirementResolution,
  type ValueBasis,
} from "@glideworth/core";
import { conv, periodAge } from "./model";

export interface Verdict {
  tone: "positive" | "negative";
  /** One sentence: is every year's spending covered, and if not, from when. */
  headline: string;
  /** A second, smaller sentence with the numbers behind it. */
  detail: string;
}

interface Person {
  id: string;
  name: string;
  role?: string;
}

/** What both verdicts are read from. */
function verdictFacts(result: ProjectionResult, basis: ValueBasis, money: (v: number) => string) {
  const last = result.periods.at(-1);
  if (!last) return null;
  const { success, firstShortfallYear, retirementYear } = result.summary;
  return {
    last,
    retirementYear,
    funded: success || firstShortfallYear === null,
    firstShortfallYear,
    shortYears: result.periods.filter((p) => p.status === "shortfall").length,
    left: money(conv(last, last.totals.netWorth, basis, "netWorth")),
    inMoney: basis === "real" ? "in today's money" : "in future money",
  };
}

const yearsWord = (n: number) => (n === 1 ? "one year" : `${n} years`);

/** The Results page's verdict in Simple view. */
export function resultsVerdict(
  result: ProjectionResult,
  basis: ValueBasis,
  money: (v: number) => string,
): Verdict | null {
  const v = verdictFacts(result, basis, money);
  if (!v) return null;
  const stop = v.retirementYear !== null ? `You stop working in ${v.retirementYear}. ` : "";
  if (v.funded)
    return {
      tone: "positive",
      headline: "Every year's spending is covered.",
      detail: `${stop}You have ${v.left} at the end of ${v.last.year}, ${v.inMoney}.`,
    };
  return {
    tone: "negative",
    headline: `Your money runs short in ${v.firstShortfallYear}.`,
    detail: `${stop}Spending is not fully covered in ${yearsWord(v.shortYears)} of the plan, starting in ${v.firstShortfallYear}. Those years are in red in the table.`,
  };
}

/**
 * "Avery is 57 and Jordan 54 when work stops." Each person's age on the day the plan's retirement
 * milestone is reached, rounded down: the same ages Plan in brief gives (`agesAtMilestone`). Empty
 * when no one's age is known.
 */
function agesWhenWorkStops(
  result: ProjectionResult,
  people: Person[],
  milestones: readonly Milestone[],
): string {
  const ages = agesAtMilestone(retirementResolution(milestones, people, result), people);
  if (ages.length === 0) return "";
  if (ages.length === 1) return `${ages[0]!.name} is ${ages[0]!.age} when work stops. `;
  const [a, b] = ages;
  return `${a!.name} is ${a!.age} and ${b!.name} ${b!.age} when work stops. `;
}

/**
 * How far the money lasts, said by age when the plan's last year has one: "to age 94" for one person,
 * "until Jordan is 94" for a couple (the person the plan runs to), otherwise "to 2080".
 */
function lastsTo(result: ProjectionResult, people: Person[]): string {
  const last = result.periods.at(-1)!;
  const who = people.find((p) => periodAge(last, p.id) !== null);
  const age = who ? periodAge(last, who.id) : null;
  if (!who || age === null) return `to ${last.year}`;
  return people.length === 1 ? `to age ${age}` : `until ${who.name} is ${age}`;
}

/** The dashboard's verdict in Simple view: the same facts as Results, worded for an overview. */
export function dashboardVerdict(
  result: ProjectionResult,
  basis: ValueBasis,
  money: (v: number) => string,
  people: Person[],
  milestones: readonly Milestone[],
): Verdict | null {
  const v = verdictFacts(result, basis, money);
  if (!v) return null;
  const ages = agesWhenWorkStops(result, people, milestones);
  if (v.funded)
    return {
      tone: "positive",
      headline:
        v.retirementYear !== null
          ? `You can stop working in ${v.retirementYear}, and your money lasts ${lastsTo(result, people)}.`
          : "Every year's spending is covered.",
      detail: `${ages}You have ${v.left} at the end of ${v.last.year}, ${v.inMoney}.`,
    };
  return {
    tone: "negative",
    headline: `Your money runs short in ${v.firstShortfallYear}.`,
    detail: `${v.retirementYear !== null ? `You stop working in ${v.retirementYear}. ` : ""}Spending is not fully covered in ${yearsWord(v.shortYears)} of the plan, starting in ${v.firstShortfallYear}.`,
  };
}
