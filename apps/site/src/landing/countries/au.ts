/**
 * The Australian version of the home page, at /au/. Written for an Australian reader in Australian English.
 *
 * Every tax and super figure on the page is read from @glideworth/core at build time: the 2026-27 row of the
 * Australian tables (AU_YEARS, each figure cited there with its legislation or ATO source), the minimum
 * pension drawdown rates (auMinimumDrawdownRate) and the country defaults. None is typed here.
 *
 * There is no Australian sample plan in @glideworth/core/samples, so the page draws no tax-year example
 * (`working.taxYear` is left out). The Age Pension has no built-in model (defaultsForCountry("AU").statePension
 * is null), so the page describes it only as an income you enter.
 */
import { auMinimumDrawdownRate, AU_YEARS, defaultsForCountry, pickYear } from "@glideworth/core";
import { yearlyPriceProof } from "../../config/pricing";
import { facts } from "../../lib/facts";
import { sharedQuestions } from "../shared";
import { formatMoney } from "../tax-example";
import type { LandingEntry, Money } from "../types";

const money: Money = { currency: "AUD", symbol: "A$", locale: "en-AU" };
const aud = (n: number) => formatMoney(n, money);
const pct = (r: number) => `${Math.round(r * 1000) / 10}%`;

const auDefaults = defaultsForCountry("AU");
/** The financial year in force as this page is written (2026-27); its figures come from the cited tables. */
const now = pickYear(AU_YEARS, 2026);
const S = now.super;
const [yearStart = auDefaults.taxYear.label, yearEnd = ""] = auDefaults.taxYear.label.split(" to ");

/** The minimum drawdown rate bands, read from the engine's table by age (no age or rate typed here). */
const drawdownBands: { from: number; rate: number }[] = [];
for (let age = S.preservationAge; age <= 110; age++) {
  const rate = auMinimumDrawdownRate(age);
  if (drawdownBands.at(-1)?.rate !== rate) drawdownBands.push({ from: age, rate });
}
const firstBand = drawdownBands[0]!;
const secondBand = drawdownBands[1] ?? firstBand;
const lastBand = drawdownBands.at(-1)!;

export const au: LandingEntry = {
  code: "AU",
  slug: "au",
  hreflang: "en-AU",
  countryName: "Australia",
  label: "Australia",
  lang: "en-AU",
  ogLocale: "en_AU",
  seo: {
    title: "Retirement planner Australia: plan it yourself",
    description: `Plan your own retirement in Australia: when you can stop work, how savings outside super bridge the years to ${S.preservationAge}, and tax in each financial year.`,
    ogTitle: "Know when you can retire, and how you bridge the gap to super",
    ogEyebrow: "Retirement planning software for Australia",
    primaryKeyword: "retirement planner australia",
  },
  money,
  hero: {
    eyebrow: "Retirement planning software for Australia",
    title: [
      "Know ",
      "when you can retire",
      `, and how you bridge the gap to super at ${S.preservationAge}.`,
    ],
    lede: "Enter your super, your ETFs and shares outside super, and what you spend: Glideworth finds the earliest year you can stop work and the most you can spend, with income tax, the Medicare levy, super contributions tax and franking credits worked out for every financial year, in Australian dollars. You plan it yourself, with no bank login.",
    priceNote: "Prices are in US dollars.",
    figureCaption:
      "Your plan run through a thousand possible markets, and how often the money lasts. Drawn here from illustrative numbers.",
  },
  proof: [
    {
      value: `${S.preservationAge}`,
      label: "preservation age: the plan pays the years before it from savings outside super",
    },
    {
      value: yearStart,
      label: `to ${yearEnd}: each plan year follows the Australian financial year`,
    },
    {
      value: aud(S.concessionalCap),
      label: `concessional cap in ${now.label}, with salary sacrifice and Division 293 tax worked out`,
    },
    yearlyPriceProof(),
  ],
  questions: [
    {
      glyph: "solver",
      title: "How much can I spend?",
      body: "The most you can spend each year, from super and everything outside it, and still have your plan last, at the level of confidence you choose.",
      href: "/features/solvers/",
    },
    {
      glyph: "solver",
      title: "When can I retire?",
      body: `The earliest year your plan holds up. Super stays locked until your preservation age (${S.preservationAge}), so Glideworth checks that your shares, ETFs and cash outside super pay for every year before it.`,
      href: "/features/solvers/",
    },
    {
      glyph: "branch",
      title: "Inside super or outside it?",
      body: "Copy your plan into a what-if, such as salary sacrificing more, investing the same money outside super, or paying off the home loan first, and compare the retirement date and spending each one gives.",
      href: "/features/branches-and-change-sets/",
    },
    ...sharedQuestions.filter((q) =>
      ["Why does my plan fall short?", "What do I cut if markets fall?"].includes(q.title),
    ),
    {
      glyph: "people",
      title: "What about the two of us?",
      body: "Plan as a couple, each taxed on your own income. Both of you sign in to the same household, and you can see what happens to the other if one of you dies.",
      href: "/features/sharing-and-roles/",
    },
  ],
  working: {
    ticks: [
      "A FIRE number that counts tax: withdrawals, franked dividends and capital gains outside super are taxed each year; pension-phase earnings are not.",
      "Ask why the plan runs short, where the money went in a given financial year, or what changed between two plans.",
      "A check of your assumptions flags what looks wrong, such as nothing set aside for aged care in your 80s.",
      "The formulas are open, so anyone can check how a number was worked out.",
    ],
  },
  taxSection: {
    eyebrow: "Tax",
    title: "Australian tax, worked out for every year of your plan.",
    intro: `Glideworth estimates resident income tax with the tax-free threshold and the low income tax offset (up to ${aud(now.lito.max)} in ${now.label}), the Medicare levy (${pct(now.medicare.rate)}, with the low-income shade-in), franking credits on Australian dividends, and capital gains with the ${pct(now.cgtDiscount)} discount. Rates follow the legislated changes year by year. It also estimates tax in ${facts.taxCountryCount - 1} other countries, for accounts and income you hold abroad.`,
    foot: "Each person is taxed on their own, as Australian law does.",
    footLink: { label: "Australian retirement tax, in detail", href: "/planning/au/" },
  },
  local: {
    accounts: {
      eyebrow: "Your accounts",
      title: "Super, account-based pensions and shares, by their own names.",
      intro: `You add the accounts you have, and Glideworth applies the Australian rules to each. Take Mia and Josh, a made-up couple in Brisbane in their late forties: they each have super in accumulation, ETFs outside super paying franked dividends, and a mortgage nearly paid off. Glideworth shows whether the ETFs can carry them from the day they stop work to preservation age, and what an account-based pension pays after that. Figures are for ${now.label}, from the tables the tax estimate uses.`,
      items: [
        {
          label: "Super in accumulation",
          href: "/planning/au/",
          note: `Concessional contributions, salary sacrifice included, taxed at ${pct(S.contributionsTax)} in the fund, within the ${aud(S.concessionalCap)} concessional cap, with Division 293 tax once income and concessional contributions pass ${aud(S.div293Threshold)} and tax on excess concessional contributions. No withdrawals before preservation age (${S.preservationAge}); benefits are tax-free from ${S.taxFreeAge}.`,
        },
        {
          label: "Account-based pension",
          href: "/blog/minimum-pension-drawdown-rates-australia/",
          note: `Super in the pension phase: earnings untaxed, and at least the minimum drawn each year, from ${pct(firstBand.rate)} of the balance before ${secondBand.from} to ${pct(lastBand.rate)} from ${lastBand.from}.`,
        },
        {
          label: "Shares and ETFs outside super",
          href: "/planning/au/",
          note: `The money that pays for the years before preservation age. Dividends grossed up with franking credits (at the ${pct(now.franking.corporateRate)} company rate), interest taxed as income, and capital gains with the ${pct(now.cgtDiscount)} discount. Your main home is exempt when you sell it.`,
        },
        {
          label: "Age Pension",
          href: "/planning/au/",
          note: "Add the part pension you expect as an income from the age you qualify, and see it next to your super and savings in every year of the plan.",
        },
      ],
    },
    tools: {
      title: "Free calculators for Australian plans",
      intro:
        "Quick answers in your browser, with no sign-up. They work in any currency: choose Australian dollars under the advanced settings. For Australian tax and super rules, use the planner.",
      ids: [
        "fire",
        "coast-fire",
        "retirement-spending",
        "how-long",
        "withdrawal",
        "guardrails",
        "monte-carlo",
        "historical-backtest",
      ],
    },
    reading: {
      title: "Read more about Australian plans",
      links: [
        {
          label: "Retirement tax in Australia",
          href: "/planning/au/",
          note: "How Glideworth models income tax, the Medicare levy, franking, capital gains and super, with the official sources.",
        },
        {
          label: "Capital gains tax and the pension exemption",
          href: "/planning/au/#capital-gains-tax-and-the-pension-exemption",
          note: "15% on accumulation earnings, tax-free earnings in a retirement-phase pension, the 2027 changes and the Age Pension exemption, and what the model does with each.",
        },
        {
          label: "Minimum pension drawdown rates in Australia",
          href: "/blog/minimum-pension-drawdown-rates-australia/",
        },
        {
          label: "SAPTO: how much can a pensioner earn tax-free?",
          href: "/blog/sapto-how-much-can-a-pensioner-earn-tax-free/",
        },
        {
          label: "FIRE number: the 25x rule and its limits",
          href: "/blog/what-is-your-fire-number/",
        },
      ],
    },
  },
  priceNote:
    "Glideworth's prices are in US dollars. Boldin plans for US tax only; ProjectionLab also covers Australia.",
  closingPriceNote: "Prices are in US dollars.",
};
