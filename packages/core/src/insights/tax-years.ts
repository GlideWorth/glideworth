/**
 * Tax analytics for the years of a projection, on the tax input the engine itself settled on.
 *
 * A result carries each year's tax lines but not the `TaxYearInput` behind them (deductions, wealth, ACA,
 * the filing status after a death, the tax history), and that input cannot be rebuilt from the result. So
 * this runs the plan once, keeps each year's settled input, and answers questions about it: the band fill,
 * the marginal rate per income type, and how that rate changes as income is added.
 */
import type { SimulationInput } from "../engine/types.js";
import { buildTaxInput } from "../engine/settle.js";
import { simulate, type SimulateDeps } from "../engine/simulate.js";
import { ScenarioError } from "../errors.js";
import {
  type AnalyticsIncomeType,
  analyzeTaxYear,
  marginalProgression,
  marginalRateFor,
  type TaxYearAnalysis,
} from "../tax/analytics.js";
import type { TaxJurisdiction, TaxYearInput } from "../tax/types.js";

/**
 * Income added to measure a marginal rate. Some tariffs round to whole units (Germany), so one unit more
 * can cost nothing or a whole unit; a hundred reads the band, not the rounding.
 */
const MARGINAL_STEP = 100;

/** Extra income the progression covers, in today's money, and the number of steps it takes. */
const PROGRESSION_REACH = 150_000;
const PROGRESSION_STEPS = 60;

export interface ProjectedTaxYear extends TaxYearAnalysis {
  year: number;
  /**
   * The household is taxed by more than one country this year. The analysis is then the household country's
   * own calculation, as if everything were taxed there; `taxes.byCountry` in the result has what is paid.
   */
  crossBorder: boolean;
}

/** Periods are addressed by their index in `ProjectionResult.periods`. Money is nominal. */
export interface ProjectedTaxYears {
  /** Totals, band fill and marginal rate per income type for one period. */
  analyse(periodIndex: number): ProjectedTaxYear;
  /** Marginal rate on more of one income type, per period (0 once nobody is alive). */
  marginalRates(type: AnalyticsIncomeType): number[];
  /** Marginal rate on each further step of one income type on top of a period's income. */
  progression(
    periodIndex: number,
    type: AnalyticsIncomeType,
  ): { extra: number; marginalRate: number }[];
}

interface SettledYear {
  stack: TaxJurisdiction[];
  input: TaxYearInput;
  crossBorder: boolean;
}

export function projectedTaxYears(
  input: SimulationInput,
  deps: Omit<SimulateDeps, "afterSettle"> = {},
): ProjectedTaxYears {
  const years: SettledYear[] = [];
  simulate(
    // Non-strict: this explains a projection the caller already has, so it must not refuse the plan.
    { ...input, options: { ...input.options, trace: "off", strict: false } },
    {
      ...deps,
      afterSettle: (ctx, ps) => {
        const settled = buildTaxInput(ctx, ps);
        years.push({
          stack: ps.stack,
          // The engine appends to its history as it goes; keep it as it was this year.
          input: { ...settled, history: [...settled.history] },
          crossBorder: ps.crossBorder === true,
        });
      },
    },
  );
  const at = (periodIndex: number): SettledYear => {
    const y = years[periodIndex];
    if (!y) throw new ScenarioError(`the projection has no period ${periodIndex}`, { periodIndex });
    return y;
  };
  return {
    analyse(periodIndex) {
      const y = at(periodIndex);
      return {
        ...analyzeTaxYear(y.stack, y.input, { delta: MARGINAL_STEP }),
        year: y.input.year,
        crossBorder: y.crossBorder,
      };
    },
    marginalRates: (type) =>
      years.map((y) =>
        y.input.people.some((p) => p.alive)
          ? marginalRateFor(y.stack, y.input, type, { delta: MARGINAL_STEP })
          : 0,
      ),
    progression(periodIndex, type) {
      const y = at(periodIndex);
      const upTo = Math.max(PROGRESSION_REACH * y.input.priceIndex, 1);
      return marginalProgression(y.stack, y.input, type, upTo, upTo / PROGRESSION_STEPS);
    },
  };
}
