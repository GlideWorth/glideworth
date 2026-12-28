/**
 * Netherlands (residents). Calendar tax year. Nominal EUR. Calculation: ../jurisdictions/nl.ts.
 *
 * The 2026 figures were checked against the Belastingdienst pages in `sources` on 2026-11-19, the
 * 2027 figures on 2026-12-21.
 *
 * Box 3 regime implemented: after the Hoge Raad's Kerstarrest (24 December 2021) box 3 is taxed under
 * the "overbruggingswet box 3" deemed-return system (forfaitair rendement per asset category:
 * banktegoeden, overige bezittingen, schulden) with the heffingsvrij vermogen. Since the Wet
 * tegenbewijsregeling box 3 (2025) the taxpayer may instead be taxed on the actual return when it is
 * lower; that counter-evidence route is NOT applied (the deemed return is always used). The savings
 * and debt percentages of 2026 and 2027 are the provisional figures used for the voorlopige aanslag;
 * the definitive figures are set after the year ends (the 2027 ones "begin 2028").
 *
 * The Wet werkelijk rendement box 3 (36748: tax on the actual return) passed the Tweede Kamer on
 * 12 February 2026 and the Eerste Kamer on 15 December 2026, and is law: Wet van 16 december 2026,
 * Stb. 2026, 488, published 21 December 2026 (read 2026-12-28). Its artikel IX leaves the start to
 * a royal decree, which has not been published. The Belastingdienst's 2027 pages say the deemed
 * return is used until the new law starts, "waarschijnlijk per 1 januari 2029". It is NOT applied: the model assumes the
 * deemed-return system continues in every later year.
 */

export interface NlYear {
  startYear: number;
  label: string;
  box1: {
    /** Under AOW age: [from, rate] (rates include premies volksverzekeringen). */
    belowAow: [number, number][];
    /** AOW age, born on or after 1 January 1946. */
    aow: [number, number][];
    /** AOW age, born before 1 January 1946 (longer first bracket). */
    aowBefore1946: [number, number][];
  };
  /** Algemene heffingskorting: max, phase-out start, phase-out rate (below / at AOW age). */
  ahk: { belowAow: [number, number, number]; aow: [number, number, number] };
  /** Arbeidskorting rows: [from, base, rate] meaning base + rate x (income - from); last row phases out. */
  arbeidskorting: {
    belowAow: [number, number, number][];
    aow: [number, number, number][];
    zeroFrom: number;
  };
  ouderenkorting: { max: number; threshold: number; rate: number };
  alleenstaandeOuderenkorting: number;
  box2: { rows: [number, number][] };
  /**
   * Inkomensafhankelijke bijdrage Zvw paid by the person (pension, AOW, lijfrente, profit); on wages
   * the employer pays the werkgeversheffing instead. Capped at the maximum bijdrage-inkomen.
   */
  zvw: { rate: number; maxIncome: number };
  box3: {
    heffingsvrijVermogen: number;
    schuldendrempel: number;
    returnSavings: number;
    returnOther: number;
    returnDebts: number;
    rate: number;
  };
  sources: { url: string; note?: string }[];
}

const Y2026: NlYear = {
  startYear: 2026,
  label: "2026",
  box1: {
    belowAow: [
      [0, 0.3575],
      [38_883, 0.3756],
      [78_426, 0.495],
    ],
    aow: [
      [0, 0.1785],
      [38_883, 0.3756],
      [78_426, 0.495],
    ],
    aowBefore1946: [
      [0, 0.1785],
      [41_123, 0.3756],
      [78_426, 0.495],
    ],
  },
  ahk: { belowAow: [3_115, 29_736, 0.06398], aow: [1_556, 29_736, 0.03195] },
  arbeidskorting: {
    belowAow: [
      [0, 0, 0.08324],
      [11_965, 996, 0.31009],
      [25_845, 5_300, 0.0195],
      [45_592, 5_685, -0.0651],
    ],
    aow: [
      [0, 0, 0.04156],
      [11_965, 498, 0.15483],
      [25_845, 2_647, 0.00974],
      [45_592, 2_840, -0.0325],
    ],
    zeroFrom: 132_920,
  },
  ouderenkorting: { max: 2_067, threshold: 46_002, rate: 0.15 },
  alleenstaandeOuderenkorting: 540,
  box2: {
    rows: [
      [0, 0.245],
      [68_843, 0.31],
    ],
  },
  zvw: { rate: 0.0485, maxIncome: 79_409 },
  box3: {
    heffingsvrijVermogen: 59_357,
    schuldendrempel: 3_800,
    returnSavings: 0.0128,
    returnOther: 0.06,
    returnDebts: 0.027,
    rate: 0.36,
  },
  sources: [
    {
      url: "https://www.belastingdienst.nl/wps/wcm/connect/fisin/fisin2026/belastingberekening",
      note: "Box 1 brackets (35.75/37.56/49.50; AOW 17.85), box 2 (24.5% to 68,843; 31%), box 3 36% with the 2026 example (59,357; schuldendrempel 3,800) and percentages 1.28 / 6.00 / 2.70; tegenbewijsregeling until new box 3 law (probably 1 January 2028). Read 2026-11-19",
    },
    {
      url: "https://www.belastingdienst.nl/wps/wcm/connect/fisin/fisin2026/heffingskortingen",
      note: "Algemene heffingskorting 3,115 / AOW 1,556, phase-out 6.398% / 3.195% above 29,736; arbeidskorting rows below and at AOW age (zero from 132,920). Read 2026-11-19",
    },
    {
      url: "https://www.belastingdienst.nl/wps/wcm/connect/nl/voorlopige-aanslag/content/voorlopige-aanslag-tarieven-en-heffingskortingen",
      note: "Box 1 incl. born before 1946 (17.85% to 41,123); ouderenkorting 2,067 reduced 15% above 46,002 (nil from 59,782); alleenstaande-ouderenkorting 540; box 3 heffingsvrij vermogen 59,357 (118,714 with partner), percentages 1.28% / 6.00% / 2.70% (voorlopig), 36%. Read 2026-11-19",
    },
    {
      url: "https://www.belastingdienst.nl/wps/wcm/connect/nl/box-3/content/berekening-box-3-inkomen-2026",
      note: "Hoe is het box 3-inkomen op mijn voorlopige aanslag 2026 berekend?: rendementspercentages 2026 for the voorlopige aanslag, banktegoeden 1.28%, schulden 2.70%; the actual return is taken into account only after the year ends. Read 2026-12-08",
    },
    {
      url: "https://www.eerstekamer.nl/wetsvoorstel/36748_wet_werkelijk_rendement_box",
      note: "Eerste Kamer, 36748 Wet werkelijk rendement box 3: passed the Tweede Kamer 12 February 2026; plenary debate 30 June 2026, vote postponed until the novelle (37053, 3 November 2026) is debated; no Staatsblad. Read 2026-12-08",
    },
    {
      url: "https://www.belastingdienst.nl/wps/wcm/connect/fisin/fisin2026/inkomensafhankelijke_bijdrage_zorgverzekeringswet",
      note: "Bijdrage Zvw 2026: 4.85% on pension, lijfrente and other benefits with loonheffing and on profit (aanslag); werkgeversheffing 6.10% on wages; maximum bijdrage-inkomen 79,409. Read 2026-11-19",
    },
    {
      url: "https://www.svb.nl/nl/aow/bedragen-aow/wat-gaat-er-van-uw-aow-af",
      note: "SVB withholds loonheffing and the bijdrage Zvw (4.85% in 2026) from the AOW of residents. Read 2026-11-19",
    },
    {
      url: "https://www.eerstekamer.nl/wetsvoorstel/36748_wet_werkelijk_rendement_box",
      note: "Wet werkelijk rendement box 3: adopted by the Tweede Kamer 12 Feb 2026; pending in the Eerste Kamer with novelle 37053 (3 Nov 2026); not law. Read 2026-11-19",
    },
    {
      url: "https://www.rijksoverheid.nl/themas/belastingen-uitkeringen-en-toeslagen/algemene-ouderdomswet-aow/aow-leeftijd",
      note: "AOW age 67 (2026-2027), 67y3m for 2028 to 2032 (2032 set; born 1 Jan 1961 - 30 Sep 1965). Read 2026-11-19",
    },
  ],
};

/** 2027: Belastingdienst pages for the voorlopige aanslag 2027 and "fisin2027", read 2026-12-21. */
const Y2027: NlYear = {
  startYear: 2027,
  label: "2027",
  box1: {
    belowAow: [
      [0, 0.3584],
      [39_337, 0.3802],
      [80_819, 0.495],
    ],
    aow: [
      [0, 0.1794],
      [39_337, 0.3802],
      [80_819, 0.495],
    ],
    aowBefore1946: [
      [0, 0.1794],
      [41_763, 0.3802],
      [80_819, 0.495],
    ],
  },
  ahk: { belowAow: [3_164, 30_910, 0.0634], aow: [1_585, 30_910, 0.03174] },
  arbeidskorting: {
    belowAow: [
      [0, 0, 0.08273],
      [12_438, 1_029, 0.30297],
      [26_865, 5_400, 0.01869],
      [47_784, 5_791, -0.0651],
    ],
    aow: [
      [0, 0, 0.04142],
      [12_438, 516, 0.15165],
      [26_865, 2_705, 0.00935],
      [47_784, 2_900, -0.03259],
    ],
    zeroFrom: 136_740,
  },
  ouderenkorting: { max: 2_100, threshold: 46_718, rate: 0.15 },
  alleenstaandeOuderenkorting: 549,
  box2: {
    rows: [
      [0, 0.235],
      [68_843, 0.29],
    ],
  },
  zvw: { rate: 0.0502, maxIncome: 82_543 },
  box3: {
    heffingsvrijVermogen: 60_280,
    schuldendrempel: 3_900,
    returnSavings: 0.0127,
    returnOther: 0.0638,
    returnDebts: 0.0285,
    rate: 0.36,
  },
  sources: [
    {
      url: "https://www.belastingdienst.nl/wps/wcm/connect/nl/voorlopige-aanslag/content/voorlopige-aanslag-tarieven-en-heffingskortingen",
      note: "Voorlopige aanslag 2027: gebruikte tarieven en heffingskortingen. Box 1 below AOW age 35.84% to 39,337, 38.02% to 80,819, 49.50% above; AOW age 17.94% (to 41,763 if born before 1946); box 3 heffingsvrij vermogen 60,280 (120,560 with partner), percentages 1.27% / 6.38% / 2.85% (voorlopig), 36%; algemene heffingskorting 3,164 less 6.340% above 30,910; arbeidskorting rows (zero from 136,740); ouderenkorting 2,100 less 15% above 46,718 (nil from 60,718); alleenstaande-ouderenkorting 549. Read 2026-12-21",
    },
    {
      url: "https://www.belastingdienst.nl/wps/wcm/connect/bldcontentnl/belastingdienst/prive/inkomstenbelasting/heffingskortingen_boxen_tarieven/heffingskortingen/algemene_heffingskorting/tabel-algemene-heffingskorting-2027",
      note: "Tabel algemene heffingskorting 2027: below AOW age 3,164 less 6.340% above 30,910; the whole year at AOW age 1,585 less 3.174% above 30,910; nil from 80,820. Read 2026-12-21",
    },
    {
      url: "https://www.belastingdienst.nl/wps/wcm/connect/bldcontentnl/belastingdienst/prive/inkomstenbelasting/heffingskortingen_boxen_tarieven/heffingskortingen/arbeidskorting/tabel-arbeidskorting-2027",
      note: "Tabel arbeidskorting 2027: below AOW age 8.273% to 12,438; 1,029 + 30.297% to 26,865; 5,400 + 1.869% to 47,784; 5,791 less 6.510% to 136,740. The whole year at AOW age: 4.142%; 516 + 15.165%; 2,705 + 0.935%; 2,900 less 3.259%. Read 2026-12-21",
    },
    {
      url: "https://www.belastingdienst.nl/wps/wcm/connect/fisin/fisin2027/belastingberekening",
      note: 'fisin2027, belastingberekening: box 1 tables; box 2 23.50% to 68,843 and 29.0% above; box 3 percentages 1.27 / 6.38 / 2.85 with the Rekenvoorbeeld 2027 (350,000 savings, 250,000 second home, 90,000 debt, schuldendrempel 3,900, heffingsvrij vermogen 60,280: rendement 17,941, voordeel 15,836; the page\'s step 3 prints the 2026 grondslag 454,443, but its 88.27% and 15,836 follow from 453,620); deemed return until the new box 3 law, "waarschijnlijk per 1 januari 2029". Read 2026-12-21',
    },
    {
      url: "https://www.belastingdienst.nl/wps/wcm/connect/bldcontentnl/belastingdienst/prive/inkomstenbelasting/heffingskortingen_boxen_tarieven/boxen_en_tarieven/box_2/box_2",
      note: "Box 2 tarieven: 2027 23.50% to 68,843, 29.00% above (2026: 24.5% / 31%), with the example 70,000 of dividend in 2027 = 16,178 + 336 = 16,514. Read 2026-12-21",
    },
    {
      url: "https://www.belastingdienst.nl/wps/wcm/connect/nl/box-3/content/berekening-box-3-inkomen-2027",
      note: 'Hoe is het box 3-inkomen op mijn voorlopige aanslag 2027 berekend?: banktegoeden 1.27% and schulden 2.85% are provisional (set "begin 2028"); beleggingen en andere bezittingen 6.38% is final. Read 2026-12-21',
    },
    {
      url: "https://www.belastingdienst.nl/wps/wcm/connect/fisin/fisin2027/inkomensafhankelijke_bijdrage_zorgverzekeringswet",
      note: "Bijdrage Zvw 2027: 5.02% on pension, lijfrente and other benefits and on profit; werkgeversheffing 6.27% on wages; maximum bijdrage-inkomen 82,543. Read 2026-12-21",
    },
    {
      url: "https://www.eerstekamer.nl/wetsvoorstel/36748_wet_werkelijk_rendement_box",
      note: "Eerste Kamer, 36748 Wet werkelijk rendement box 3: adopted by the Eerste Kamer on 15 December 2026 (stemming bij zitten en opstaan). Read 2026-12-21",
    },
    {
      url: "https://zoek.officielebekendmakingen.nl/stb-2026-488.html",
      note: 'Staatsblad 2026, 488: Wet van 16 december 2026 (Wet werkelijk rendement box 3), "Uitgegeven de eenentwintigste december 2026"; artikel IX: "Deze wet treedt in werking op een bij koninklijk besluit te bepalen tijdstip". No start date is set, so it is not applied. Read 2026-12-28',
    },
  ],
};

export const NL_YEARS: readonly NlYear[] = [Y2026, Y2027];

/**
 * AOW age by birth date (Rijksoverheid / SVB, read 2026-11-19). 67 to 2027; 67 years 3 months for
 * 2028 to 2032 (the 2032 age is set), so fixed up to the cohort born 30 Sep 1965. Later cohorts are
 * assumed to keep 67y3m until the cabinet sets them (the age follows life expectancy).
 */
export function nlAowAge(birthYear: number): number {
  return birthYear < 1961 ? 67 : 67.25;
}

export const NL_SIMPLIFICATIONS: readonly string[] = [
  "Tax years 2026 and 2027 (the Belastingdienst's figures for the voorlopige aanslag 2027); later years index the 2027 tables with the plan threshold policy.",
  'Box 3 uses the bridging-act deemed returns of 2026 and 2027 with the tax-free allowance, and the 2027 ones for every later year. The savings and debt percentages of both years are provisional (the definitive ones are set after the year ends). The counter-evidence route (Wet tegenbewijsregeling box 3: tax on the actual return when lower) is not applied, so box 3 can be overstated in years of low returns. The actual-return law (Wet werkelijk rendement box 3, Staatsblad 2026, 488) was published on 21 December 2026 and starts on a date still to be set by royal decree; the Belastingdienst expects "waarschijnlijk per 1 januari 2029". It is not applied: the deemed return is used in every year.',
  'Box 3 assets come from period-start wealth: savings, taxable investments and debts when the engine supplies them, otherwise the whole portfolio is treated as "other assets" (pensions and real estate are not separated). Partners share the allowance and split box 3 evenly.',
  "Box 3 replaces tax on actual interest, dividends and gains, which are therefore not taxed again; rental income from a second home is assumed to be covered by box 3. Dividend withholding tax credits are ignored.",
  'Box 2 applies only to income items tagged incomeType "nl-box2" (substantial-interest dividends).',
  "The year someone reaches AOW age is taxed at the AOW rate for the whole year if they reach it by 1 January, otherwise at the under-AOW rate (no monthly blend).",
  "Pension and lijfrente contributions are deducted in full; the jaarruimte / reserveringsruimte limits are not computed. Pension income is taxed in box 1.",
  "The income-related Zvw contribution (4.85% up to 79,409 EUR of income in 2026; 5.02% up to 82,543 EUR in 2027) is charged on pensions, AOW, pension and lijfrente withdrawals and self-employment profit, less any wages (on which the employer pays). The flat health insurance premium (nominale premie) is not a tax and is not included.",
  "AOW age: 67 to 2027 and 67 years 3 months from 2028, fixed by law up to 2032; later cohorts are assumed to stay at 67 years 3 months although the age follows life expectancy.",
  "Not modelled: mortgage interest deduction and eigenwoningforfait, inkomensafhankelijke combinatiekorting, self-employed deductions (zelfstandigenaftrek, MKB-winstvrijstelling), fiscal-partner allocation of common items, the limit on deductions at the top rate, and the non-refundability split between tax and premium parts of the credits.",
];
