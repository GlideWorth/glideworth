/**
 * A calculator link opens /signup#from=tool&tool=<id>&v=1&… (older links use a query).
 * Keep validated inputs in this browser across email verification or a signed-in redirect.
 * The only destination is an editable guided setup. Setup owns saving and replacement consent.
 */
import { ACCOUNT_TYPE_INFO, type AccountType } from "@glideworth/core";
import { CURRENCY_CODES, countryDefaultsFor, countryLabel } from "../../lib/countries";
import { isDemo } from "../../lib/demo";
import { formatMoney } from "../../lib/format";
import { defaultAnswers } from "../onboarding/build-document";
import { forgetEstimate } from "../onboarding/estimate";

export const HANDOFF_TOOLS = {
  "coast-fire": "Coast FIRE calculator",
  fire: "FIRE calculator",
  "fat-fire": "Fat FIRE calculator",
  "barista-fire": "Barista FIRE calculator",
  "how-long": "How long will my money last calculator",
  withdrawal: "Withdrawal strategies calculator",
  "monte-carlo": "Monte Carlo calculator",
  rmd: "RMD calculator",
  "inherited-rmd": "Inherited IRA RMD calculator",
  "sepp-72t": "72(t) calculator",
  "rule-of-55": "Rule of 55 check",
  "k401-withdrawal": "401(k) withdrawal calculator",
  irmaa: "IRMAA calculator",
  "uk-fire": "UK FIRE calculator",
  "uk-pension-age": "UK pension age calculator",
  "uae-gratuity": "UAE gratuity calculator",
  "retirement-tax": "Retirement tax calculator",
  "roth-conversion": "Roth conversion calculator",
  "aca-subsidy": "ACA subsidy calculator",
  guardrails: "Guardrails retirement calculator",
  "retirement-spending": "Retirement spending calculator",
  "historical-backtest": "Historical retirement calculator",
  "uk-drawdown": "UK pension drawdown calculator",
  "social-security": "Social Security break-even calculator",
} as const;
type HandoffTool = keyof typeof HANDOFF_TOOLS;

export interface Handoff {
  tool: HandoffTool;
  values: Record<string, string>;
  /** Fat FIRE's two alternative budgets never participate in the selected scenario. */
  comparisons?: Record<string, string>;
}

// Per-tool allowlist. The same key can describe different units or periods on different
// calculators (e.g. sp is a percentage on UK FIRE and pounds a week on UK drawdown).
// test/handoff-calculators.test.ts runs the site's actual links through this contract.
type Field =
  | {
      label: string;
      unit: "money" | "percent" | "number";
      min: number;
      max: number;
      decimal: boolean;
    }
  | { label: string; unit: "choice"; options: string[] };
const money = (label: string, max = 1_000_000_000): Field => ({
  label,
  unit: "money",
  min: 0,
  max,
  decimal: true,
});
const percent = (label: string, min = 0, max = 100): Field => ({
  label,
  unit: "percent",
  min,
  max,
  decimal: true,
});
const count = (label: string, min: number, max: number, decimal = false): Field => ({
  label,
  unit: "number",
  min,
  max,
  decimal,
});
const choice = (label: string, options: string): Field => ({
  label,
  unit: "choice",
  options: options.split(" "),
});

const cur = choice("Currency", CURRENCY_CODES.join(" "));
const timing = choice("Cash flow timing", "start mid end");
const balance = money("Portfolio balance");
const spend = money("Yearly spending");
const age = count("Current age", 16, 110);
const retire = count("Retirement age", 17, 100);
const planTo = count("Plan until age", 17, 110);
const ret = percent("Yearly return after inflation", -10, 15);
const tax = percent("Flat tax on withdrawals", 0, 60);
const stocks = percent("Share in stocks");
const seed = count("Random seed", 0, 4_294_967_295);
const years = count("Years in retirement", 1, 70);
const inc = money("Other yearly income after tax");
const incFrom = count("Years before income starts", 0, 70);
const wr = percent("Withdrawal rate", 0.5, 10);
const fire = {
  age,
  spend,
  wr,
  balance,
  save: money("Yearly saving"),
  ret,
  tax,
  hy: count("Years in history test", 10, 60),
  stocks,
  timing,
  cur,
};
const simulation = {
  balance,
  method: choice("Market model", "parametric history block"),
  stocks,
  mean: percent("Average real return", -5, 15),
  vol: percent("Volatility", 0, 40),
  trials: choice("Simulations", "250 500 1000 2000 5000 10000"),
  seed,
  tax,
  timing,
  cur,
};
const status = choice(
  "Filing status",
  "single married-joint married-separate head-of-household qualifying-surviving-spouse",
);
const taxYear = {
  year: count("Tax year", 1900, 2100),
  status,
  age: count("Age at year end", 18, 110),
  age2: count("Spouse’s age at year end", 18, 110),
};
const ss = money("Yearly Social Security benefits");
const qd = money("Yearly qualified dividends and long-term gains");
const rmd = {
  born: count("Your birth year", 1900, 2075),
  year: count("Distribution year", 2021, 2085),
  balance: money("Balance at the previous year end"),
};
const birth = { by: count("Birth year", 1940, 2010), bm: count("Birth month", 1, 12) };
const yesNo = (label: string) => choice(label, "yes no");
const fields: Record<HandoffTool, Record<string, Field>> = {
  fire,
  "coast-fire": {
    age,
    retire,
    balance,
    spend,
    wr,
    ret,
    save: money("Yearly saving until coasting"),
    timing,
    cur,
  },
  "fat-fire": {
    ...fire,
    reg: money("Regular yearly spending"),
    lean: money("Lean yearly spending"),
  },
  // Accept an invested balance on older Barista links too.
  "barista-fire": {
    age: count("Leave full-time work at age", 16, 90),
    balance,
    spend,
    pt: money("Yearly part-time income after tax"),
    ptUntil: count("Part-time work until age", 16, 100),
    planTo,
    ret,
    tax,
    timing,
    cur,
  },
  "how-long": { balance, spend, ret, age, tax, stocks, timing, cur },
  withdrawal: { ...simulation, rate: percent("Initial withdrawal rate", 0.5, 15), years },
  "monte-carlo": { ...simulation, spend, years, inc, incFrom },
  rmd: { ...rmd, ret, timing },
  "inherited-rmd": {
    ...rmd,
    died: count("Year the owner died", 2020, 2075),
    ownerBorn: count("Owner’s birth year", 1900, 2060),
    type: choice("Beneficiary type", "designated eligible"),
    growth: percent("Annual growth", -20, 20),
  },
  "sepp-72t": {
    balance,
    age: count("Age in first payment year", 18, 90),
    life: choice("Life expectancy table", "single uniform joint"),
    ben: count("Beneficiary age", 0, 120),
    interest: percent("Interest rate", 0, 12),
    years: count("Years to show", 1, 60),
    growth: percent("Nominal yearly growth", -10, 15),
  },
  "rule-of-55": {
    ...birth,
    leave: count("Year leaving job", 1990, 2080),
    src: choice("Account", "this-plan old-plan ira"),
    oldLeave: count("Year leaving earlier job", 1960, 2080),
    type: choice("Plan type", "qualified gov457"),
    ps: yesNo("Public safety employee"),
    svc: count("Years of service", 0, 50),
  },
  "k401-withdrawal": {
    ...taxYear,
    mode: choice("Withdrawal basis", "gross net"),
    amount: money("Withdrawal amount"),
    access: choice("Access category", "under rule55 over"),
    other: money("Other taxable income this year"),
  },
  irmaa: {
    magi: money("MAGI two years before premium year"),
    status,
    year: count("Premium year", 1900, 2100),
    people: choice("Spouses on Medicare", "1 2"),
  },
  "uk-fire": {
    age,
    retire,
    spend,
    isa: money("ISA and accessible savings"),
    isaSave: money("Yearly ISA saving"),
    pension: money("Pensions"),
    penSave: money("Yearly pension contributions"),
    sp: percent("Share of full State Pension"),
    ret,
    planTo,
    region: choice("Tax region", "ENG SCT"),
    timing,
    cur: choice("Currency", "GBP"),
  },
  "uk-pension-age": birth,
  "uae-gratuity": {
    years: count("Years of service", 0, 60, true),
    wage: money("Monthly basic wage", 10_000_000),
    ret: percent("Savings scheme return", -10, 15),
    timing,
    cur,
  },
  "retirement-tax": {
    ...taxYear,
    ss,
    ira: money("Yearly traditional IRA and 401(k) withdrawals"),
    pen: money("Yearly taxable pensions and annuities"),
    int: money("Yearly interest and other ordinary income"),
    qd,
    roth: money("Yearly Roth withdrawals"),
  },
  "roth-conversion": {
    ...taxYear,
    target: percent("Target tax bracket"),
    ss,
    ssAge: count("Social Security starts at age", 18, 110),
    inc: money("Other annual taxable income"),
    qd,
    trad: money("Traditional IRA and 401(k)"),
    taxable: money("Taxable savings"),
    rbal: money("Roth IRA"),
    spend,
    years: count("Conversion years", 1, 40),
    ret,
    planTo,
    heir: percent("Tax on remaining traditional accounts", 0, 60),
  },
  "aca-subsidy": {
    year: count("Coverage year", 1900, 2100),
    size: count("Tax household size", 1, 10),
    magi: money("Household MAGI"),
    bench: money("Monthly benchmark premium"),
    plan: money("Monthly plan premium before credits"),
  },
  guardrails: {
    balance,
    spend,
    years,
    band: percent("Guardrail width"),
    adj: percent("Spending adjustment"),
    stocks,
    target: percent("Success target"),
    lower: percent("Lower guardrail"),
    upper: percent("Upper guardrail"),
    seed,
    tax,
    timing,
    cur,
  },
  "retirement-spending": {
    ...simulation,
    age,
    planTo,
    target: percent("Success target"),
    inc,
    incAge: count("Income starts at age", 16, 110),
  },
  "historical-backtest": {
    balance,
    spend,
    years,
    stocks,
    rule: choice("Spending rule", "constant guardrails percent vpw"),
    inc,
    incFrom,
    tax,
    timing,
    cur,
  },
  "uk-drawdown": {
    pot: money("Pension pot"),
    income: money("Yearly income needed after tax"),
    age,
    sp: money("State Pension per week", 2000),
    tfc: choice("Tax-free cash", "ufpls pcls"),
    ret,
    region: choice("Tax region", "ruk sct"),
    other: money("Other taxable pension per year"),
    infl: percent("Inflation", 0, 10),
    timing,
  },
  "social-security": {
    born: count("Your birth year", 1955, 2010),
    pia: money("Monthly benefit at full retirement age", 10_000),
    claim: count("Claim age", 62, 70),
    cola: percent("Annual cost-of-living increase", 0, 10),
    disc: percent("Discount rate", 0, 10),
    spouse: yesNo("Include spouse"),
    sborn: count("Spouse’s birth year", 1955, 2010),
    spia: money("Spouse’s monthly benefit at full retirement age", 10_000),
    sclaim: count("Spouse’s claim age", 62, 70),
  },
};

const NUMBER = /^-?\d{1,15}(\.\d{1,6})?$/;
function valid(field: Field, raw: string): boolean {
  if (field.unit === "choice") return field.options.includes(raw);
  const n = Number(raw);
  return (
    NUMBER.test(raw) && n >= field.min && n <= field.max && (field.decimal || Number.isInteger(n))
  );
}

/** The page also serialises hidden controls. Ignore them even when they have valid defaults. */
function discardInactive(tool: HandoffTool, v: Record<string, string>) {
  if (v.status !== "married-joint") {
    delete v.age2;
    delete v.people;
  }
  if (v.spouse !== "yes") {
    delete v.sborn;
    delete v.spia;
    delete v.sclaim;
  }
  if (v.life !== "joint") delete v.ben;
  if (v.src !== "old-plan") delete v.oldLeave;
  if (tool === "rule-of-55") {
    if (v.src !== "this-plan" && v.src !== "old-plan") delete v.type;
    if (v.ps !== "yes") delete v.svc;
  }
  if (fields[tool].method) {
    if (v.method !== "parametric") {
      delete v.mean;
      delete v.vol;
    }
    if (v.method !== "block" && v.method !== "history") delete v.stocks;
  }
}

export function parseHandoff(search: string): Handoff | null {
  const q = new URLSearchParams(search.replace(/^#/, ""));
  const single = (key: string) => (q.getAll(key).length === 1 ? q.get(key) : null);
  const id = single("tool");
  if (single("from") !== "tool" || single("v") !== "1" || !id || !Object.hasOwn(HANDOFF_TOOLS, id))
    return null;
  const tool = id as HandoffTool;
  const h: Handoff = { tool, values: {} };
  for (const [key, field] of Object.entries(fields[tool])) {
    const raw = single(key);
    const value = key === "cur" ? raw?.toUpperCase() : raw;
    if (!value || !valid(field, value)) continue;
    if (key === "lean" || key === "reg") (h.comparisons ??= {})[key] = value;
    else h.values[key] = field.unit === "number" && !field.decimal ? String(Number(value)) : value;
  }
  // Never reinterpret a portfolio in another currency because the supplied code was invalid.
  if (fields[tool].cur === cur && q.has("cur") && !h.values.cur) return null;
  discardInactive(tool, h.values);
  return h;
}

// ------------------------------------------------------------------------------------------- storage
const KEY = "glideworth.handoff.v1";
const KEEP_MS = 7 * 24 * 3600 * 1000;

export function stashHandoff(h: Handoff): void {
  saveHandoff(h);
}

function saveHandoff(h: Handoff): boolean {
  if (isDemo()) return false;
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...h, at: Date.now() }));
    forgetEstimate();
    return true;
  } catch {
    clearHandoff();
    return false;
  }
}

export function readHandoff(): Handoff | null {
  if (isDemo()) return null;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const o = JSON.parse(raw) as Handoff & { at: number };
    const elapsed = Date.now() - o.at;
    if (!Number.isFinite(o.at) || elapsed < 0 || elapsed > KEEP_MS || typeof o.tool !== "string") {
      clearHandoff();
      return null;
    }
    const params = new URLSearchParams({
      ...o.values,
      ...o.comparisons,
      from: "tool",
      v: "1",
      tool: o.tool,
    });
    return parseHandoff(params.toString());
  } catch {
    return null;
  }
}

export function clearHandoff(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // nothing to clear
  }
}

export function handoffFromLocation(): Handoff | null {
  return parseHandoff(window.location.hash) ?? parseHandoff(window.location.search);
}

/** Run after mount, before any redirect. Keep unrelated search parameters and anchors. */
export function captureHandoff(h: Handoff): boolean {
  const saved = saveHandoff(h);
  const url = new URL(window.location.href);
  if (parseHandoff(url.hash)) url.hash = "";
  const legacy = parseHandoff(url.search);
  if (legacy) {
    for (const key of ["from", "tool", "v", ...Object.keys(fields[legacy.tool])])
      url.searchParams.delete(key);
  }
  window.history.replaceState(window.history.state, "", url);
  return saved;
}

// ---------------------------------------------------------------------------------------------- apply
const COUNTRY_FOR_CURRENCY: Record<string, string> = {
  USD: "US",
  GBP: "GB",
  CAD: "CA",
  AUD: "AU",
  NZD: "NZ",
  AED: "AE",
};
const MONEY_LOCALE: Record<string, string> = {
  GBP: "en-GB",
  USD: "en-US",
  CAD: "en-CA",
  AUD: "en-AU",
  NZD: "en-NZ",
  EUR: "en-IE",
};

function displayValue(field: Field, value: string, currency: string): string {
  if (field.unit === "money")
    return formatMoney(Number(value), {
      locale: MONEY_LOCALE[currency] ?? "en-US",
      currency,
      decimals: value.split(".")[1]?.length ?? 0,
    });
  if (field.unit === "percent") return value + "%";
  if (field.unit === "choice") {
    if (value === "ufpls" || value === "pcls" || value === "ira" || value === "vpw")
      return value.toUpperCase();
    return value.replaceAll("-", " ");
  }
  return value;
}

/** All labels and review rows come from the same mapping that produces the editable answers. */
export function applyHandoff(h: Handoff, now: Date = new Date()) {
  const { tool, values: v } = h;
  const uk = tool.startsWith("uk-");
  const uae = tool === "uae-gratuity";
  const fixedCountry = uk || uae || !fields[tool].cur;
  const country = uk ? "GB" : uae ? "AE" : (v.cur && COUNTRY_FOR_CURRENCY[v.cur]) || "US";
  const a = defaultAnswers(country, now);
  const used: string[] = [];
  const highlights: string[] = [];
  const remaining = new Map(
    Object.entries({ ...v, ...h.comparisons }).filter(([key]) => Object.hasOwn(fields[tool], key)),
  );
  function use(key: string, label: string, highlight = label) {
    remaining.delete(key);
    used.push(label);
    highlights.push(highlight);
  }
  const notes: string[] = [];
  if (v.cur && CURRENCY_CODES.includes(v.cur)) a.currency = v.cur;
  const moneyText = (key: string) => displayValue(fields[tool][key]!, v[key]!, a.currency);
  if (fixedCountry) use("country", countryLabel(country));
  if (!fixedCountry && v.cur) {
    notes.push(
      "Check your tax residence. Changing country resets the balances and retirement age.",
    );
  }
  if (country === "GB") {
    // Setup's UK template otherwise adds a full State Pension even for someone who entered zero.
    a.includeStatePension = tool === "uk-fire" && Number(v.sp) === 100;
    if (a.includeStatePension) use("sp", "full State Pension");
    else if (Number(v.sp) === 0) use("sp", "no State Pension");
    else notes.push("Add any State Pension in the plan editor. Setup leaves it out.");
  }
  if (uk && v.region) {
    const scotland = v.region.toUpperCase() === "SCT";
    a.region = scotland ? "SCT" : "ENG";
    use("region", scotland ? "Scotland" : "England");
    if (!scotland)
      notes.push(
        "Choose Wales or Northern Ireland if applicable. The calculator groups both with England.",
      );
  }

  const year = now.getUTCFullYear();
  const taxAges =
    tool === "retirement-tax" || tool === "roth-conversion" || tool === "k401-withdrawal";
  const inRange = (birthYear: number) => year - birthYear >= 16 && year - birthYear <= 100;
  // Age on a tax return is the age reached in that year, which may differ from today's.
  const birthYear = (ageKey: string) => (taxAges ? Number(v.year) : year) - Number(v[ageKey]);
  let january = false;
  if (v.by && v.bm && inRange(Number(v.by))) {
    a.you.birthMonth = v.by + "-" + v.bm.padStart(2, "0");
    use("by", "born " + a.you.birthMonth);
    remaining.delete("bm");
  } else if (v.born && inRange(Number(v.born))) {
    a.you.birthMonth = v.born + "-01";
    use("born", "born in " + v.born);
    january = true;
  } else if (tool !== "barista-fire" && tool !== "sepp-72t" && inRange(birthYear("age"))) {
    const born = birthYear("age");
    a.you.birthMonth = born + "-01";
    use("age", taxAges ? "born in " + born : "age " + v.age);
    january = true;
  }
  const partnerBorn = v.spouse === "yes" ? Number(v.sborn) : birthYear("age2");
  if ((v.spouse === "yes" || v.status === "married-joint") && inRange(partnerBorn)) {
    a.partner = { name: "", birthMonth: partnerBorn + "-01" };
    use(v.spouse === "yes" ? "sborn" : "age2", "partner born in " + partnerBorn);
    remaining.delete("spouse");
    january = true;
  }
  if (january) notes.push("Check birth dates. January stands in for an unknown month.");

  const spendingKey = tool === "uk-drawdown" ? "income" : "spend";
  if (v[spendingKey] !== undefined) {
    a.spending = { essential: Number(v[spendingKey]), discretionary: 0, frequency: "yearly" };
    use(spendingKey, "yearly spending", moneyText(spendingKey) + " a year spending");
    notes.push("Setup treats this amount as essential spending from today.");
  }

  // Only add actual inputs. Empty suggested accounts can create extra contribution rules.
  const accounts: typeof a.accounts = [];
  function account(key: string, type: AccountType, name = ACCOUNT_TYPE_INFO[type].label) {
    if (v[key] === undefined) return;
    accounts.push({ key, name, type, balance: Number(v[key]), owner: "me" });
    if (key === "balance") use(key, "invested balance", moneyText(key) + " invested");
    else use(key, name, moneyText(key) + " in " + name);
  }

  if (tool === "uk-fire" || tool === "uk-drawdown") {
    account("isa", "uk-isa");
    account(tool === "uk-fire" ? "pension" : "pot", "uk-sipp");
    notes.push(
      tool === "uk-fire"
        ? "Setup groups accessible savings in one ISA and pensions in one SIPP. Check the account types and owners."
        : "Check whether the pension pot belongs in a SIPP or a workplace pension.",
    );
  } else if (tool === "roth-conversion") {
    account("trad", "traditional-ira");
    account("taxable", "taxable");
    account("rbal", "roth-ira");
    notes.push(
      "Setup groups traditional accounts in one IRA. Check the account types and owners. No conversions are scheduled.",
    );
  } else if (tool === "rmd" || tool === "inherited-rmd") {
    notes.push(
      "Enter today’s account balance in setup. The calculator used a previous year-end balance.",
    );
  } else if (v.balance !== undefined && tool !== "sepp-72t") {
    account("balance", countryDefaultsFor(country).accountTypes.taxable, "Investments");
    notes.push(
      "Review the starting balance and account type. Setup puts the whole portfolio in one taxable account today.",
    );
  }

  if (accounts.length) a.accounts = accounts;
  if (v.cur || fixedCountry) use("cur", "currency " + a.currency, a.currency);
  if (uae && v.wage !== undefined) {
    a.salary.me = Number(v.wage) * 12;
    use("wage", "annual basic pay", moneyText("wage") + " basic pay a month × 12");
    notes.push(
      "Setup uses 12 months of basic pay as your salary. Include any allowances in gross pay. Add gratuity separately.",
    );
  }
  const barista = tool === "barista-fire";
  const retirementKey = barista ? "age" : "retire";
  const retirement = Number(v[retirementKey]);
  if (
    retirement >= 16 &&
    retirement <= 100 &&
    (!v.retire || !v.age || retirement >= Number(v.age))
  ) {
    a.retirementAge = retirement;
    use(retirementKey, (barista ? "stop full-time work at " : "retire at ") + retirement);
  }
  if (Number(v.planTo) > Math.max(a.retirementAge, year - Number(a.you.birthMonth.slice(0, 4)))) {
    a.lifeExpectancy = Number(v.planTo);
    use("planTo", "plan to age " + v.planTo);
  }

  const review = Array.from(remaining, ([key, raw]) => {
    const field = fields[tool][key]!;
    return { key, label: field.label, value: displayValue(field, raw, a.currency) };
  });
  return { answers: a, used, skipped: [...remaining.keys()], highlights, review, notes };
}

export function handoffHighlights(h: Handoff, now: Date = new Date()): string[] {
  return applyHandoff(h, now).highlights;
}
