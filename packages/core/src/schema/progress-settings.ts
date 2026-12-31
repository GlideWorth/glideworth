/** Progress snapshots (actuals over time) and user settings. */
import { z } from "zod";
import { DrawdownCategory } from "./accounts.js";
import { OutcomeCategory } from "./montecarlo.js";
import {
  CurrencyCode,
  Fraction,
  Id,
  IsoDate,
  LocaleTag,
  Money,
  Notes,
  Timestamp,
  ValueBasis,
} from "./primitives.js";

export const ProgressSnapshot = z
  .object({
    id: Id,
    householdId: Id,
    date: IsoDate,
    source: z.enum(["manual", "auto", "import", "api"]).default("manual"),
    netWorth: Money,
    assets: Money,
    liabilities: Money,
    byCategory: z
      .partialRecord(z.union([DrawdownCategory, z.enum(["debt", "loans"])]), Money)
      .default({}),
    accounts: z
      .array(
        z.object({
          accountId: Id,
          balance: Money.describe("Nominal balance in the account's own currency."),
          currency: CurrencyCode.optional(),
          rateToBase: z
            .number()
            .positive()
            .optional()
            .describe("Household currency per native unit on this date."),
        }),
      )
      .default([]),
    realAssets: z
      .array(z.object({ assetId: Id, value: Money, loanBalance: Money.default(0) }))
      .default([]),
    debts: z.array(z.object({ debtId: Id, balance: Money })).default([]),
    note: Notes.optional(),
    createdAt: Timestamp.optional(),
  })
  .meta({ id: "ProgressSnapshot" });
export type ProgressSnapshot = z.infer<typeof ProgressSnapshot>;
export type ProgressSnapshotInput = z.input<typeof ProgressSnapshot>;

/** For a single household, prefer explicit records, then the latest write on each date. */
export function dailySnapshots(snapshots: readonly ProgressSnapshot[]): ProgressSnapshot[] {
  const daily = new Map<string, ProgressSnapshot>();
  for (const s of snapshots) {
    const previous = daily.get(s.date);
    if (
      !previous ||
      (previous.source === "auto" && s.source !== "auto") ||
      ((previous.source === "auto") === (s.source === "auto") &&
        (s.createdAt ?? "") >= (previous.createdAt ?? ""))
    )
      daily.set(s.date, s);
  }
  return [...daily.values()];
}

export const UserSettings = z
  .object({
    /** Overrides household currency for display only (FX not applied; label-only until FX ships). */
    displayCurrency: CurrencyCode.optional(),
    locale: LocaleTag.optional(),
    theme: z.enum(["system", "light", "dark"]).default("system"),
    valueBasis: ValueBasis.default("real"),
    compactNumbers: z.boolean().default(true),
    reduceMotion: z.boolean().default(false),
    autoProgressSnapshots: z.boolean().default(true),
    /**
     * Which items count as "spending" (PL Spending metric settings). Defaults match
     * DEFAULT_SPENDING_DEFINITION: loan and debt payments count in full.
     */
    spending: z
      .object({
        includeTaxes: z.boolean().default(false),
        includeMortgage: z.boolean().default(true),
        includeMortgagePrincipal: z.boolean().default(true),
        includeConsumerDebtPrincipal: z.boolean().default(true),
      })
      .default({
        includeTaxes: false,
        includeMortgage: true,
        includeMortgagePrincipal: true,
        includeConsumerDebtPrincipal: true,
      }),
    effectiveTaxRate: z
      .object({
        includeLocal: z.boolean().default(true),
        includeProperty: z.boolean().default(false),
        includePayroll: z.boolean().default(true),
        /**
         * Optional: non-taxable inflows added to the effective-rate denominator (gross income):
         * tax-free income and distributions, the non-taxable (principal) part of account
         * withdrawals, and real-asset sale proceeds. All default to false.
         */
        income: z
          .object({
            taxFreeDistributions: z.boolean().optional(),
            nonTaxableCapitalWithdrawals: z.boolean().optional(),
            nonTaxableSaleProceeds: z.boolean().optional(),
          })
          .optional(),
      })
      .default({ includeLocal: true, includeProperty: false, includePayroll: true }),
    outcomeCategories: z.array(OutcomeCategory).optional(),
    /**
     * Optional rating bands for the chance of success (e.g. "Excellent" from 0.9). Sorted by
     * `minRate` descending when used; see `successRateBand()`.
     */
    successRateBands: z
      .array(
        z.object({
          name: z.string().min(1).max(60),
          minRate: Fraction,
          color: z.string().max(40).optional(),
        }),
      )
      .optional(),
    defaultPlanId: Id.optional(),
    onboarding: z
      .object({ completed: z.boolean().default(false), step: z.string().max(40).optional() })
      .default({ completed: false }),
  })
  .meta({ id: "UserSettings" });
export type UserSettings = z.infer<typeof UserSettings>;
export type UserSettingsInput = z.input<typeof UserSettings>;

/** The rating band a success rate falls in (highest `minRate` not above `rate`), or null. */
export function successRateBand(
  settings: Pick<UserSettings, "successRateBands">,
  rate: number,
): NonNullable<UserSettings["successRateBands"]>[number] | null {
  const bands = [...(settings.successRateBands ?? [])].sort((a, b) => b.minRate - a.minRate);
  return bands.find((b) => rate >= b.minRate - 1e-12) ?? null;
}

/**
 * One person's own preferences: what the app shows them, never plan data. Stored per signed-in user
 * (per account on hosted, per instance user on self-hosted), apart from the household document, so
 * two people sharing a household each keep their own. Every field is optional: absent = not chosen.
 */
export const UserPreferences = z
  .object({
    /**
     * The dashboard card "Assumptions we made for you": 'show' after guided setup (or when reopened
     * from Settings or the plan's assumptions), 'dismissed' once the person closes it.
     */
    assumptionsCard: z.enum(["show", "dismissed"]).optional(),
    /** Individual display reminders, separate from the shared document. Only comparison marks,
     * never the financial values, labels or notes. Old preferences need no migration. */
    assumptionReviews: z
      .array(
        z.object({
          key: z
            .string()
            .regex(/^\d+\.[a-z0-9]+$/)
            .max(32),
          value: z
            .string()
            .regex(/^\d+\.[a-z0-9]+$/)
            .max(32),
          source: z.enum(["entered", "default", "estimate", "example", "changed", "unknown"]),
          reviewed: z.boolean(),
        }),
      )
      .max(512)
      .optional(),
    /**
     * How much of the app to show: 'simple' (the essentials, plainer labels) or 'detailed' (every page
     * and setting). Only changes what is shown, never plan data. Absent = not chosen yet; the app then
     * shows 'detailed', so people who used Glideworth before the choice existed see no change.
     */
    viewMode: z.enum(["simple", "detailed"]).optional(),
    /**
     * The plan editor's pinned projection chart: 'shown' or 'collapsed' to its header. Absent = shown.
     */
    planChart: z.enum(["shown", "collapsed"]).optional(),
    /**
     * How much time the plan editor's chart and timeline show: the next 5, 10 or 15 years
     * ('next-5', 'next-10', 'next-15') or 'whole' (the whole plan). Absent = the next 15 years.
     */
    planTimeRange: z.enum(["next-5", "next-10", "next-15", "whole"]).optional(),
  })
  .meta({ id: "UserPreferences" });
export type UserPreferences = z.infer<typeof UserPreferences>;
