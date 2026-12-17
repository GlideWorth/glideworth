# Free calculators (`/tools/`)

No-sign-up calculators that run the real planning engine (`@glideworth/core`) in the visitor's browser.
Nothing a visitor types leaves the browser. The calculator code makes no network requests and uses no storage
(`privacy.test.ts` checks the source and, after a build, every script the calculator loads). The one exception is
the visitor's own request: "Email me this result" (below), shown only while `site.calculatorEmail` is true.

The official hosted build runs the site's cookieless PostHog on these pages, as on every marketing page
(`src/lib/posthog-client.ts`). It never sends what a visitor types or the results: every URL loses its query string
(where `ui/mount.ts` keeps the inputs) and fragment, and on calculator pages element text is masked and dropped
(`src/lib/posthog-scrub.ts`, tested in `posthog-scrub.test.ts`). A self-hosted build loads no analytics.

## How it fits together

```
specs/index.ts      inputs of every calculator: keys, labels, units, ranges, defaults, helper text (no engine)
state.ts            defaults, validation, URL query string <-> values (no engine)
format.ts           display formatting; currency is for display only, never converted
closed-form.ts      the textbook formulas shown next to the engine's answers
chart.ts, render.ts results -> HTML and inline SVG; used at build time AND in the browser
carry.ts            the hand-off link into the full planner (format below)
registry.ts         names, paths, articles: the /tools/ index and "read next" links
engine/             the only code that imports @glideworth/core
  model.ts          inputs -> SimulationInput (one person, one account, flat tax, fixed horizon)
  uk-model.ts       the UK tools' household: GB location, tax.mode 'estimate', State Pension, pension access
  coast.ts fire.ts fat-fire.ts barista.ts how-long.ts withdrawal.ts monte-carlo.ts   one module per calculator
  rmd.ts sepp.ts irmaa.ts   US retirement tax tools (group 'tax'): rules only from core's US federal data
  us-tax.ts         one US tax year (TaxYearInput) for the federal plug-in; shared by the US tax tools
  retirement-tax.ts roth-conversion.ts aca-subsidy.ts   the US tax calculators
  guardrails.ts retirement-spending.ts historical-backtest.ts                         (solver and backtest tools)
  history-runs.ts   every-start-year replays in today's money; solver-deps.ts  solvers with progress and cancel
  uk-drawdown.ts                                                                    (country tools)
  index.ts          runTool(id, values, { signal, onProgress }) -> ViewModel
worker/             engine.worker.ts (Web Worker), handle.ts (shared handler), client.ts (page side)
ui/mount.ts         page controller: plain DOM, no framework
../components/tools ToolPage.astro (page shell), Calculator.astro, Field.astro, PlannerCta.astro
../pages/tools      one page per calculator, plus index.astro
```

- **Build time.** Each page runs `runTool(id, defaults)` and the worked examples through the same engine
  modules, so the static HTML shows real numbers (useful without JavaScript) and cannot drift.
- **In the browser.** The page script (~24 KB, no engine; plus a ~9 KB chunk of the UK tax data, from which the UK tools take their State Pension default) reads the URL, validates inputs inline, renders
  results with `render.ts` and keeps the query string and the planner link in step. The engine worker
  (one ~0.56 MB chunk, shared by every calculator page and cached) is created on the first interaction
  with the calculator or when the browser is idle. Every calculation runs in the worker; simulations
  report progress and stop on Cancel (`handle.ts`, checked between chunks of 50 trials). Without module
  workers, `client.ts` imports the engine on the main thread instead.

## Conventions every calculator states

- **Today's money.** Deterministic runs set inflation to 0 and use the visitor's return after inflation, so
  every engine figure is already in today's money. History runs take inflation from the data and the
  engine deflates results (`toBasis`: flows by the start-of-year index, balances by the end-of-year index).
- **Annual steps and cash-flow timing.** The engine steps one year at a time. `assumptions.cashFlowTiming`
  is the visitor's choice (default `mid`, the planner's default): a flow is credited with the share
  k = 1 / 0.5 / 0 of that year's return. `closed-form.ts` uses the same convention (F' = F × (1 + r)^k), so
  formula and engine agree exactly apart from whole-year checks and the final part-year (below).
- **Tax.** `plan.tax = { mode: 'flat', flat: { ordinary: <rate> } }` on a `generic-tax-deferred` account, so the
  rate applies to withdrawals only; 0% by default. Income (savings, part-time pay, pensions) is entered
  after tax (`character: 'tax-free'`). No country tax estimates in these tools, except the US tax and UK tools below.
- **US tax tools** (`group: 'tax'`). One year goes straight to the engine's US federal plug-in
  (`engine/us-tax.ts` builds the `TaxYearInput`); the Roth ladder builds its own US `SimulationInput` with
  `tax.mode: 'estimate'`. Federal income tax only, IRMAA switched off (`us.irmaa: false`). Every rate,
  bracket and threshold, in results and in page copy, is read from core (`US_FEDERAL_YEARS`, `US_FIXED`,
  `US_ACA_YEARS`), whose sources the pages list; the specs' year and bracket options are checked against
  core in `us-tax.test.ts`. Pages list `TAX_SIMPLIFICATIONS['us-federal']`.
- **UK tools** (`uk-drawdown`, `engine/uk-model.ts`). A GB household with
  `tax.mode: 'estimate'` (England or Scotland), so tax is the engine's UK estimate. These run with the
  visitor's inflation (default 2%) and a nominal return of (1 + real)(1 + inflation) − 1, because frozen tax
  thresholds only bite in pounds of each year; results are deflated with `toBasis`. Every UK figure (bands,
  allowances, relief-at-source rate, ISA allowance, full new State Pension, State Pension age, normal
  minimum pension age) is read from `@glideworth/core`; the pages compute their copy from it. Each states
  the `TAX_SIMPLIFICATIONS.uk` entries that bear on it (`ukSimplification`; a test fails if one is missing).
- **Data.** History runs use `us-1928` only (Damodaran S&P 500, 10-year Treasury, T-bills; BLS CPI-U).
  The bundle holds only openly licensed data (`us-1928`, `uk-1983`; see `DATA-LICENSES.md`); the calculators
  are US-history tools and do not name the UK set.
- **Seeds.** Simulations are seeded (default 2026, editable); the same inputs and seed give the same result.

## Calculators and how they use the engine

| Calculator                                  | Engine calls                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Notes                                                                                                                                    |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Coast FIRE (`coast-fire`)                   | `simulate` of a 1,000,000 balance (growth factors), of your balance with yearly saving (coast age = first year end at or above that age's coast number), and with saving stopped at the coast age                                                                                                                                                                                                                                                                  | Formula: target ÷ (1 + r)^n, agrees to 0.01                                                                                              |
| FIRE (`fire`)                               | `simulate` with yearly saving and a `financial-independence` milestone (portfolio ≥ FIRE number); `runMonteCarlo` `historical-sequential` on `us-1928` starting with the FIRE number                                                                                                                                                                                                                                                                               | Engine years = formula rounded up                                                                                                        |
| Fat FIRE (`fat-fire`)                       | The same `simulate` milestone three times (fat, regular and lean spending at one withdrawal rate); `historical-sequential` history test of the fat number only                                                                                                                                                                                                                                                                                                     | Same year-end check as FIRE; comparison is the gap                                                                                       |
| Barista FIRE (`barista-fire`)               | `solveRequiredPortfolio` (objective `noShortfall`, tolerance 1e-7) with spending, part-time pay until an age, flat tax; same for full retirement                                                                                                                                                                                                                                                                                                                   | Formula: present value of the net withdrawals                                                                                            |
| How long (`how-long`)                       | `simulate` for 100 years (years = whole funded years + funded share of the first short year); `runMonteCarlo` `historical-sequential`, 40-year window                                                                                                                                                                                                                                                                                                              | Formula: −ln(1 − rB/W′) ÷ ln(1 + r)                                                                                                      |
| Withdrawal (`withdrawal`)                   | `withdrawalStrategy` with `initial-percent`, `fixed-percent`, `guyton-klinger` (20%, 10%), `vpw`; `createMonteCarloSession` per rule, same seed; per-trial income from the shard                                                                                                                                                                                                                                                                                   | Log-normal real returns or `us-1928` random restart                                                                                      |
| Monte Carlo (`monte-carlo`)                 | `createMonteCarloSession`: `historical-random-restart` or `block-bootstrap` (5 years) on `us-1928`, or `normal` with a log-normal shape; success `all-funded`                                                                                                                                                                                                                                                                                                      | 95% margin 1.96 √(p(1 − p)/n) shown                                                                                                      |
| RMD (`rmd`)                                 | `usRmdStartAge`, `UNIFORM_LIFETIME`; `simulate` of one `traditional-ira` (country `XX`, distributions spent) where the engine takes the statutory RMD each year; formula column from `usRequiredDistribution`                                                                                                                                                                                                                                                      | Agrees to the cent for every timing                                                                                                      |
| Inherited IRA RMD (`inherited-rmd`)         | No simulation: engine/inherited-rmd.ts on `irsSingleLifeExpectancy` (exact IRS Single Life Table, not the engine approximation) and `usRmdStartAge`; 10-year rule and stretch cited to 401(a)(9), 26 CFR 1.401(a)(9)-5, Notice 2024-35. No planner hand-off box                                                                                                                                                                                                    | Pub 590-B examples                                                                                                                       |
| 72(t) (`sepp-72t`)                          | Notice 2022-6 §3.01, all three methods. Life expectancy from `irsSingleLifeExpectancy`, `seppUniformLifetime` (Appendix A) or `irsJointAndLastSurvivorExpectancy`. Fixed amortization is the end-of-year factor; fixed annuitization is `seppImmediateAnnuityFactor` (joint lives only when that table is selected). Balance path by plain arithmetic (payment at the start of the year). No planner hand-off box                                                  | A rate above 5% is flagged, not checked against a month’s federal mid-term rate. The chart does not switch methods or drop a beneficiary |
| Rule of 55 (`rule-of-55`)                   | No simulation: `checkRuleOf55` in engine/rule-of-55.ts (rules cited there to 26 U.S.C. 72(t) and IRS Pub 575); 59½ and 10% from `US_FIXED`. No planner hand-off box                                                                                                                                                                                                                                                                                                | Engine does not model the exception                                                                                                      |
| 401(k) withdrawal (`k401-withdrawal`)       | `incrementalTax` of `usFederalJurisdiction` (us-tax.ts) on the other income entered; 10% and 59½ from `US_FIXED`; 20% withholding cited to 26 U.S.C. 3405(c) and IRS Pub 575 in engine/k401-withdrawal.ts; net mode by bisection. No planner hand-off box                                                                                                                                                                                                          | Pub 575 example: $10,000, $2,000 withheld                                                                                                |
| IRMAA (`irmaa`)                             | `US_IRMAA_YEARS` (premium years offered = the tables core has), `irmaaMonthly`, `irmaaThresholds`; two-year look-back as core's US model                                                                                                                                                                                                                                                                                                                           | Tests at, below and above every threshold                                                                                                |
| SS break-even (`social-security`)           | No simulation: `ssFullRetirementAge`, `ssClaimFactor`, `ssSpousalFactor` (the planner's Social Security rules, cited in core's `engine/tables.ts`); benefits counted month by month; spousal top-up and survivor benefit in `engine/social-security.ts`, with their sources                                                                                                                                                                                        | Formula A = (a₂F₂ − a₁F₁) ÷ (F₂ − F₁); month count is the first whole month at or after it                                               |
| ---------------------------------           | -----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------                                                        | ---------------------------------------------------------------------------------------------------------------------------------------- |
| UK FIRE (`uk-fire`)                         | `simulate` of each pot while saving (generic account); then `simulate` of a GB household (`tax.mode: 'estimate'`, region ENG or SCT) with a `uk-isa`, a `uk-sipp` (locked until the normal minimum pension age, UFPLS) and a `state-pension` income from `ukStatePensionAge`, for every stopping age (FIRE age = first with no shortfall); bisection to the penny for the ISA bridge and the pension needed                                                        | Bridge formula: present value of the spending; engine agrees to the penny. Inflation 0, no triple lock. Fixed GBP (`cur` has one option) |
| UK pension age (`uk-pension-age`)           | No simulation: `ukStatePensionAge(year, month)`, `ukNormalMinimumPensionAge(year, month)` and `UK_PENSION_ACCESS` for the window lost at the rise                                                                                                                                                                                                                                                                                                                  | Births 1960 to 2010; month-level dates                                                                                                   |
| UAE gratuity (`uae-gratuity`)               | `aeGratuity(years, monthly basic)` for the answer and every chart point; `simulate` of one account receiving the `AE_SAVINGS_SCHEME` employer rates (pro rata part years) at the chosen return                                                                                                                                                                                                                                                                     | Formula column: the tier arithmetic; agrees exactly                                                                                      |
| -----------------------------------         | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------                                                                                                                                                                                    | --------------------------------------------------------------------------------------------------------                                 |
| Retirement tax (`retirement-tax`)           | `usFederalJurisdiction` through `analyzeTaxYear` on one `TaxYearInput` (us-tax.ts): taxable Social Security, deductions, brackets, capital gains stacking, AMT, NIIT; `marginalProgression` for further IRA withdrawals                                                                                                                                                                                                                                            | Checked against `computeYear` and `taxableSocialSecurity`; bracket vectors from `US_FEDERAL_YEARS`                                       |
| Roth conversion (`roth-conversion`)         | This year: `incomeHeadroom` (target `bracket`), `incrementalTax`, `marginalProgression`. Ladder: `simulate` twice on a US household with `tax.mode: 'estimate'` (`us-federal` only), with and without `plan.taxStrategy` (Roth conversions up to the bracket for `years` years)                                                                                                                                                                                    | Ladder year one equals this year's amount; after-tax end value counts traditional balances at 1 − `heir`                                 |
| ACA subsidy (`aca-subsidy`)                 | `usFederalJurisdiction` fact `us.ptc` with `aca: { benchmarkPremium, householdSize }`; `federalPovertyLine` and `acaApplicablePercentage` on the `US_ACA_YEARS` row; headroom by bisection on the plug-in                                                                                                                                                                                                                                                          | Credit = benchmark − applicable % × MAGI, checked against core                                                                           |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------                                                 |
| Guardrails (`guardrails`)                   | `guytonKlingerGuardrails` (visitor's band and step, core defaults 20% / 10%); `evaluateGuardrails` (scope `all`, schema-default target 80%, band 70–95%) on `historical-random-restart` (500 trials, the solver's cap), each candidate a chunked session via `SolverDeps.evaluate` (`engine/solver-deps.ts`); `historical-sequential` replays of constant spending, the `guyton-klinger` rule and `riskGuardrails` with the threshold-derived `withdrawalRateBand` | Bad sequence = constant spending's worst start year; typical = its median ending balance                                                 |
| Retirement spending (`retirement-spending`) | `solveMaxSpending` (objective `successRate`, `spendingScale` of one expense, bounds 0–6 × portfolio ÷ years + income, sensitivity re-solves at ±5 and ±10 points), each candidate a chunked session; then `createMonteCarloSession` at the answer for the spend-down bands                                                                                                                                                                                         | Same seed for every candidate (common random numbers)                                                                                    |
| Historical backtest (`historical-backtest`) | `createMonteCarloSession` `historical-sequential` on `us-1928` (`engine/history-runs.ts`); constant real spending as an expense, or `withdrawalStrategy` `guyton-klinger` (core defaults), `fixed-percent`, `vpw` at spending ÷ portfolio                                                                                                                                                                                                                          | No random numbers; one line per start year (`ChartSpec.paths`)                                                                           |
| UK drawdown (`uk-drawdown`)                 | `simulate` of a `uk-sipp` (`ukDrawdownMethod` `ufpls` or `pcls`) paying an after-tax income need to age 100, with the State Pension from State Pension age; PCLS lump sum from a one-year run, taken out as an expense                                                                                                                                                                                                                                             | First-year tax by hand from `UK_TAX_YEARS` equals the engine's                                                                           |

Engine behaviour at depletion: since engine 0.5.0 a withdrawal can take only what the account holds at
the time the timing convention places it (`start`: the opening balance; `mid`: the opening balance
grown for half a year), so required portfolios equal the present value to solver precision for every
timing (before, with `start` or `mid` timing, the final withdrawal was paid from the year's grown
balance and required portfolios came out slightly low: 825,413 instead of 825,730 in the Barista
example). One difference remains: in a year with a negative return a `start` or `mid` withdrawal is
not allowed to exceed the account's current (already reduced) balance, so with negative returns the
years-the-money-lasts figure can differ from the formula by up to about 0.03 years.

## "Email me this result"

`components/CalculatorEmail.astro`, under every calculator's results (Calculator.astro), while `site.calculatorEmail`
is true. A plain HTML form that posts to `/email/calculator` on the site's own origin; the web server forwards it to
the app (`infra/compose/Caddyfile`), which sends one email with the inputs, the result figures and a link that
reopens the calculator (`packages/cloud/src/marketing/`). An unticked box adds the visitor to the reminder list
only after they click the confirmation link in that email (double opt-in); its wording is
`CONSENT_TEXT` from `@glideworth/cloud/calculator-email`, stored with each consent record.

- **Without JavaScript** the form still works: its hidden fields hold the build-time default result, and the app
  answers with a page. With JavaScript, `lib/calculator-email.ts` posts with `fetch` and shows the answer in place;
  `ui/mount.ts` sends a `glideworth:calculator-result` DOM event (`ui/result-event.ts`) after each completed run,
  so the hidden fields hold the inputs and figures on screen. If the app is down the form says so; the
  calculator is untouched.
- **What the server accepts.** The address, the calculator id, the query string (read field by field against the
  catalog: numbers in range, choices from the options) and the figures. A figure is kept only when its label and
  value, with digits masked, match a shape the calculator is known to produce, so the email holds no words the
  visitor chose. The catalog is `packages/cloud/src/marketing/catalog.generated.ts`, built from these specs and
  this engine by `email-catalog.test.ts`. That test fails when a spec's inputs change or a default result shows a
  figure shape the catalog lacks; regenerate it with
  `UPDATE_EMAIL_CATALOG=1 pnpm --filter @glideworth/site exec vitest run src/tools/email-catalog.test.ts`, then
  `pnpm format`.
- **Trying it locally.** Run the API in cloud mode with `GLIDEWORTH_CALCULATOR_EMAIL_ORIGIN` set to the site's
  local origin (and the `file` email transport), build the site with `calculatorEmail: true`, and serve `dist/`
  behind a web server that forwards `POST /email/calculator` to the API, as `infra/compose/Caddyfile` does.
- **Analytics.** The server records the form's use (calculator, box ticked, confirmed, unsubscribed) as anonymous
  server-side events, never with the address. In the hosted build the page also sends
  `calculator_email_form_viewed` (once per page load, when the form is half in view) and
  `calculator_email_form_submitted`, with the calculator id as the only property (`src/lib/posthog-client.ts`).

- **Calculator use.** In the hosted build the page sends `calculator_used` with two properties only: `tool` (the
  calculator id) and `action`. `calculated` is sent the first time a calculator shows a result for the visitor's
  inputs in a page load; `planner_clicked` is sent on each click of the planner box's link. It reads only the tool
  id from the result event, never the query string or the figures (`trackCalculatorUse` in
  `src/lib/posthog-client.ts`). A self-hosted build, which has no PostHog config, does not listen at all.

## Hand-off into the planner

The first calculator on a page can link to guided setup through sign-up. The link uses the
calculator's own versioned fields in the URL fragment.

```
https://app.glideworth.com/signup#from=tool&tool=<id>&v=1&<key>=<value>&...
```

- The browser keeps the fragment out of the sign-up request. The app also accepts existing
  `?from=tool&…` links. It validates each field for that calculator and discards hidden controls,
  unknown keys and invalid values. It removes the inputs from the address bar after reading them.
- Confirm the email in the same browser. The app keeps the inputs there for up to seven days,
  clearing them on dismissal or successful setup. A signed-in user can keep their current plan.
  Setup asks for confirmation before replacing an existing household.
- All IDs in `SPECS` have a parser. The `guardrails` calculator shares the withdrawal page, whose
  planner button carries the first calculator's inputs. `sepp-72t`, `rule-of-55`, `k401-withdrawal`
  and `inherited-rmd` have no planner button. The box links to self-hosting when `site.cloudLaunched`
  is false.
- Money uses major units with no grouping. The field determines whether a figure is a balance,
  a one-off amount or a weekly, monthly or yearly flow. Percentages use display units
  (`ret=5` means 5%). Ages and calendar years are whole numbers. UAE service can include part years.

| Key                               | Meaning                                                                                                                                                  | Used by                                                         |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `cur`                             | Display currency, ISO 4217 (USD, GBP, EUR, CAD, AUD, NZD, CHF, AED, SGD); no conversion                                                                  | general calculators, uk-fire (GBP only), uae-gratuity           |
| `timing`                          | Cash-flow timing used by the calculator: `start`, `mid` or `end`                                                                                         | general calculators, rmd, uk-fire, uk-drawdown, uae-gratuity    |
| `age`                             | Age now (Barista: age leaving full-time work; Monte Carlo/withdrawal have none)                                                                          | coast-fire, fire, fat-fire, barista-fire, how-long              |
| `retire`                          | Retirement age                                                                                                                                           | coast-fire                                                      |
| `balance`                         | Invested today / portfolio at the start (rmd: balance at the end of the year before)                                                                     | portfolio calculators, rmd, inherited-rmd, sepp-72t             |
| `spend`                           | Yearly spending (how-long: yearly withdrawal; fat-fire: the fat level), today's money, rising with inflation                                             | FIRE, how-long, monte-carlo, guardrails, historical, Roth       |
| `wr`                              | Withdrawal rate used for the FIRE number, %                                                                                                              | coast-fire, fire, fat-fire                                      |
| `ret`                             | Steady return after inflation, % a year                                                                                                                  | coast-fire, fire, fat-fire, barista-fire, how-long, rmd         |
| `save`                            | Yearly saving into the portfolio until coast / FI, after tax                                                                                             | coast-fire, fire, fat-fire                                      |
| `tax`                             | Flat tax on portfolio withdrawals, %                                                                                                                     | fire, fat-fire, barista-fire, how-long, withdrawal, monte-carlo |
| `hy`                              | Retirement length (years) for the history test of the FIRE number                                                                                        | fire, fat-fire                                                  |
| `stocks`                          | Stock share of the portfolio in history runs, % (rest in 10-year Treasuries)                                                                             | fire, fat-fire, how-long, withdrawal, monte-carlo               |
| `lean`, `reg`                     | Yearly spending for the lean and regular comparison, today's money. Not applied by the planner.                                                          | fat-fire                                                        |
| `pt`                              | Part-time pay after tax, per year                                                                                                                        | barista-fire                                                    |
| `ptUntil`                         | Age the part-time pay stops                                                                                                                              | barista-fire                                                    |
| `planTo`                          | Age the plan runs to                                                                                                                                     | barista-fire                                                    |
| `rate`                            | Initial withdrawal rate, %                                                                                                                               | withdrawal                                                      |
| `years`                           | Length of retirement / plan, or years of 72(t) payments to show                                                                                          | withdrawal, monte-carlo, sepp-72t                               |
| `method`                          | Market model: `parametric`, `history` (random start years), `block` (5-year blocks, Monte Carlo only)                                                    | withdrawal, monte-carlo                                         |
| `mean`, `vol`                     | Log-normal real return: average and standard deviation, % (with `method=parametric`)                                                                     | withdrawal, monte-carlo                                         |
| `trials`                          | Number of simulations                                                                                                                                    | withdrawal, monte-carlo                                         |
| `seed`                            | Random seed (0 to 4294967295)                                                                                                                            | withdrawal, monte-carlo                                         |
| `inc`, `incFrom`                  | Other income after tax per year, starting after `incFrom` years                                                                                          | monte-carlo                                                     |
| `born`                            | Year of birth                                                                                                                                            | rmd                                                             |
| `died`, `ownerBorn`, `type`       | Owner’s year of death and of birth; beneficiary `designated` (10-year rule) or `eligible` (life expectancy)                                              | inherited-rmd                                                   |
| `year`                            | Calendar year of the RMD (rmd); premium year, `2026` or `2027` (irmaa)                                                                                   | rmd, irmaa                                                      |
| `magi`                            | Modified adjusted gross income of the income year (premium year − 2), dollars                                                                            | irmaa                                                           |
| `status`                          | Filing status: `single`, `married-joint`, `married-separate`, `head-of-household`, `qualifying-surviving-spouse`                                         | irmaa                                                           |
| `people`                          | Spouses on Medicare, `1` or `2` (joint returns only)                                                                                                     | irmaa                                                           |
| `interest`                        | Interest rate for 72(t) fixed amortization and fixed annuitization, %                                                                                    | sepp-72t                                                        |
| `growth`                          | Account growth before inflation, % a year                                                                                                                | sepp-72t                                                        |
| `life`                            | Life expectancy table: `single`, `uniform` or `joint`                                                                                                    | sepp-72t                                                        |
| `ben`                             | Beneficiary’s age in the first year, used when `life=joint`                                                                                              | sepp-72t                                                        |
| `leave`, `src`, `type`            | Year you leave your job; where the money is (`this-plan`, `old-plan`, `ira`); plan type (`qualified`, `gov457`)                                          | rule-of-55                                                      |
| `oldLeave`, `ps`, `svc`           | Year you left an earlier employer; public safety (`yes`, `no`); years of service under the plan (with `by`, `bm`)                                        | rule-of-55                                                      |
| `mode`, `access`                  | `gross` (amount taken out) or `net` (amount wanted after federal tax); age band `under`, `rule55` or `over` 59½                                          | k401-withdrawal                                                 |
| `amount`, `other`                 | The withdrawal or the sum wanted; other ordinary income for the year                                                                                     | k401-withdrawal                                                 |
| --------------------------        | ------------------------------------------------------------------------------------------------------------                                             | --------------------------------------------------------------- |
| `isa`, `isaSave`                  | ISA and other non-pension savings today; yearly saving into them until `retire`                                                                          | uk-fire                                                         |
| `pension`, `penSave`              | Pensions (SIPP, defined contribution) today; yearly contributions including tax relief and employer payments                                             | uk-fire                                                         |
| `sp`                              | Share of the full new State Pension, % (100 = full rate from `UK_TAX_YEARS`)                                                                             | uk-fire                                                         |
| `region`                          | UK income tax region: `ENG` (England, Wales, Northern Ireland) or `SCT`                                                                                  | uk-fire                                                         |
| `by`, `bm`                        | Year (1960 to 2010) and month (1 to 12) of birth                                                                                                         | uk-pension-age                                                  |
| `years`, `wage` (gratuity)        | Years of continuous service (decimals pro rata); last monthly basic wage                                                                                 | uae-gratuity                                                    |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `age2`                            | Spouse’s age (only with `status=married-joint`)                                                                                                          | retirement-tax, roth-conversion                                 |
| `ss`                              | Social Security per year, household total (roth-conversion: today’s money, from `ssAge`)                                                                 | retirement-tax, roth-conversion                                 |
| `ira`, `pen`, `int`, `qd`, `roth` | Traditional IRA/401(k) withdrawals, taxable pensions, interest, qualified dividends and long-term gains, Roth withdrawals, per year                      | retirement-tax                                                  |
| `target`                          | Bracket to fill with conversions, percent (`12` = top of the 12% bracket)                                                                                | roth-conversion                                                 |
| `ssAge`, `inc`, `qd`              | Social Security start age; yearly taxable pensions and other ordinary income (taxable, unlike monte-carlo’s `inc`); yearly qualified dividends and gains | roth-conversion                                                 |
| `trad`, `taxable`, `rbal`         | Traditional IRA/401(k), taxable and Roth balances today                                                                                                  | roth-conversion                                                 |
| `years`, `heir`                   | Years of conversions (unlike monte-carlo’s plan length); tax rate on traditional balances left at the end, %                                             | roth-conversion                                                 |
| `size`, `magi`, `bench`, `plan`   | ACA tax household size, MAGI, benchmark silver premium per month, chosen plan premium per month                                                          | aca-subsidy                                                     |
| `band`, `adj`                     | Guyton-Klinger guardrail width and cut/raise step, %                                                                                                     | guardrails                                                      |
| `lower`, `upper`                  | Risk-based guardrails: chance of success below which spending is cut, above which it is raised, %                                                        | guardrails                                                      |
| `incAge`                          | Age other income starts (at or before `age`: already started)                                                                                            | retirement-spending                                             |
| `rule`                            | Spending rule: `constant`, `guardrails` (Guyton-Klinger), `percent`, `vpw`                                                                               | historical-backtest                                             |
| `pot`                             | Pension pot (defined contribution), GBP, today's money                                                                                                   | uk-drawdown                                                     |
| `income`                          | Income wanted after tax per year, GBP, today's money, the State Pension included once it starts                                                          | uk-drawdown                                                     |
| `tfc`                             | Tax-free cash: `ufpls` (the tax-free share of each withdrawal) or `pcls` (lump sum at the start)                                                         | uk-drawdown                                                     |
| `other`                           | Other taxable pension per year (defined benefit, annuity), GBP                                                                                           | uk-drawdown                                                     |
| `infl`                            | Inflation, % a year (UK tools run in pounds of each year)                                                                                                | uk-drawdown                                                     |
| `sp` (UK drawdown)                | State Pension per week, GBP, today's money, from State Pension age (default: full new State Pension)                                                     | uk-drawdown                                                     |
| `region` (UK drawdown)            | Income tax rates: `ruk` (England, Wales, Northern Ireland) or `sct` (Scotland)                                                                           | uk-drawdown                                                     |
| `born`, `pia`, `claim` (SS)       | Year of birth (1955 to 2010); benefit at full retirement age **per month**, today's money; claiming age considered (62 to 70)                            | social-security                                                 |
| `cola`, `disc`                    | Cost-of-living increase and discount rate, % a year (0 = today's money, undiscounted)                                                                    | social-security                                                 |
| `spouse`                          | `yes` adds a spouse, `no` does not                                                                                                                       | social-security                                                 |
| `sborn`, `spia`, `sclaim`         | Spouse's year of birth, monthly benefit at full retirement age and claiming age                                                                          | social-security                                                 |

The new drawdown tools reuse existing keys: `guardrails` uses `balance`, `spend`, `years`, `stocks`, `seed`,
`tax`, `timing`, `cur`; `retirement-spending` uses `balance`, `age`, `planTo`, `inc`, `method`, `stocks`, `mean`,
`vol`, `trials`, `seed`, `tax`, `timing`, `cur`; `historical-backtest` uses `balance`, `spend`, `years`, `stocks`,
`inc`, `incFrom`, `tax`, `timing`, `cur`.

### How guided setup uses the inputs

The welcome screen, dashboard offer and first setup step show the matching fields and a separate
list of calculator inputs kept for reference. Review the starting values before saving.

- An age or birth year uses January as a placeholder. The UK pension age and Rule of 55 tools give
  an exact birth month. US year-end ages use the selected tax year. Joint returns and Social
  Security with a spouse can also supply a partner's birth year. A claiming age does not set retirement.
- General tools use the selected currency without conversion and suggest the usual country where
  possible. Check tax residence. Portfolio totals start in one taxable investment account. Yearly
  spending starts as essential spending today. Check both when the calculator models retirement.
  `retire` and Barista's `age` set retirement, and a compatible `planTo` sets the end age.
- UK tools use GB and GBP. Scottish tax inputs select Scotland. The combined rest-of-UK option
  starts at England and prompts residents of Wales and Northern Ireland to select their nation.
  UK FIRE uses an ISA and SIPP, and drawdown uses a SIPP and annual spending equal to the net income
  target. A full State Pension is included only when UK FIRE specifies 100%. Enter other pension
  amounts in the plan editor.
- UAE gratuity uses AE and the chosen currency. Salary starts at twelve times monthly basic pay.
  Check allowances and add any gratuity separately.
- US tools use US and USD. Roth conversion keeps traditional, taxable and Roth accounts separate.
  RMD balances are for a prior year end. Enter a current balance in setup. IRMAA and ACA supply
  only the location and currency. MAGI, monthly premiums and benefit estimates remain available
  for review.
- Setup uses the planner's own tax, savings and market assumptions. It does not copy calculator
  results, enter part-time pay or annual savings as salary, or schedule withdrawals or conversions.

## Adding a calculator (the country wave: UK take-home pay, UAE gratuity; UK drawdown is built)

1. Add the id to `ToolId` (`types.ts`), its inputs to `specs/index.ts`, an engine module in `engine/`
   returning a `ViewModel`, and register it in `engine/index.ts` and `registry.ts` (`group: 'country'`
   and a group heading on `pages/tools/index.astro`).
2. A country tool builds its own `SimulationInput` (household `location.country`, `tax.mode: 'estimate'`)
   instead of `model.ts`'s flat-tax household, and states what that country's model leaves out
   (`TAX_SIMPLIFICATIONS`).
3. Add the page in `pages/tools/` with `ToolPage`, an entry in `config/pages.ts`, tests next to the others.
4. Update the app's field allowlist and setup mapping in `apps/web/src/features/cloud/handoff.ts`.
   Run `pnpm exec vitest run apps/web/test/handoff-calculators.test.ts` to check the actual links.

## Tests

`npx vitest run apps/site` (project `site`): builders, formula-versus-engine agreement with stated
tolerances (`formula-engine.test.ts`), the articles' worked examples, determinism, URL round-trips,
edge cases and a seeded sweep that no input yields NaN or Infinity, the worker's progress and cancel
messages, and the privacy scan.
