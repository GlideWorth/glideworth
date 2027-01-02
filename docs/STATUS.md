# Glideworth status

Where Glideworth stands, how to run it, and what not to trust yet. Feature-by-feature detail is in
[PARITY.md](PARITY.md); design is in [ARCHITECTURE.md](ARCHITECTURE.md).

## What is built

| Area                                                      | State                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Domain schema (`packages/core/src/schema`)                | Household, accounts, real assets, debts, income and expense events, flows, milestones, assumptions, tax settings, strategies, Monte Carlo settings; Zod, versioned, with migrations.                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Engine (`packages/core/src/engine`)                       | Annual deterministic projection with a full ledger, taxes, withdrawals, RMDs, Roth conversions, real assets and loans, survivor transfer, multi-currency.                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Tax plug-ins (`packages/core/src/tax`)                    | UK, US (federal, payroll, 50 states and DC, some cities), Canada, Australia, Germany, Netherlands, France, Spain, Israel, Ireland, New Zealand, United Arab Emirates, flat and custom.                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Cross-border (`tax/crossborder`, `engine/crossborder.ts`) | Fixed residence (the household's location, for the whole plan) with accounts, property, debts and income in other countries: source-country taxation of non-residents (UK high fidelity, US citizenship-based taxation with FEIE/FTC, others basic), treaty table with credit relief (UK-UAE article by article; UK-US/AU/CA/ES/FR and US-CA for pensions, social security, dividends, interest and gains, checked 2026-11-19; US saving clauses), foreign-wrapper recognition, non-resident contribution bars; audit checks, tax by country and basis, per-item explanation. Engine 0.6.0; single-country results byte-identical. |
| Stochastic (`packages/core/src/stochastic`)               | Monte Carlo (historical restart, sequential, block bootstrap, normal, lognormal, fat-tail), seeded, optional FX risk, failure analysis, milestone timing.                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Solvers and insights                                      | Spending solver, earliest retirement, required savings, safe withdrawal rate, guardrails, tax-strategy comparison, explain, audit, branches, diff and merge, survivor scenarios.                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Importers (`packages/importers`)                          | ProjectionLab JSON (with a key-path coverage report), CSV (Monarch, YNAB, generic), balance history per account (pasted cells, CSV, TSV; merge or replace), Glideworth JSON; exports JSON, CSV, report.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| API (`apps/api`)                                          | Hono REST + OpenAPI 3.1 (251 operations self-hosted, 302 on the hosted service), SQLite, worker-thread jobs (time and heap limits), scoped keys, sessions, OAuth 2.1, webhooks, scheduler, backup CLI. Cloud mode (`GLIDEWORTH_MODE=cloud`) integrated: one database per workspace, `@glideworth/cloud` loaded by dynamic import only, isolation sweep over every operation (`test/cloud-isolation.test.ts`).                                                                                                                                                                                                                      |
| MCP                                                       | 67 tools (49 read/compute, 18 write behind a switch), resources, prompts; stdio and HTTP.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Web (`apps/web`)                                          | React app: onboarding, plan editor, results, chance of success, cash flow, taxes, estate, compare, insights, progress, import, reports, settings, PWA; cross-border: citizenships and US green card per person, item countries, tax by country and basis, "how this is taxed and why".                                                                                                                                                                                                                                                                                                                                             |

PARITY.md counts: 216 features checked, 173 implemented, 35 partial, 5 missing, 3 removed.

### Annual balances and access

The plan chart, Compare overlay and Year detail use the same period-end balances in the selected basis.

- **Total net worth** includes all accounts and property, less all debts.
- **Liquid net worth** counts accounts marked liquid by the plan, less debts and property loans unless
  excluded. It can be negative. An account’s liquidity setting can differ from its withdrawal rule.
- **Withdrawable accounts** sums positive closing balances in open accounts that allow withdrawals that
  period. It includes investments and cash, before any taxes or penalties on a new withdrawal. No debt
  is deducted. **Withdrawable cash** is the cash-account subset.

A closing balance does not tell you how much the plan could spend earlier in the period. Year detail
shows each account’s status under the rules used for that period. A milestone reached at close can
change access for the following period. If a shortfall coincides with restricted balances, the plan
looks for the first later period allowing withdrawals from any of those accounts. Shortfalls before
that period use each period’s actual flow and starting price index in today’s money. A shortfall in the
access period is shown separately. The date describes projected eligibility, without promising a
particular payout or implying that earlier access would solve the shortfall. Annual totals can hide
monthly gaps.

### Compare

Compare remembers the order of saved plans in this browser per household, with the baseline first.
Session what-ifs are temporary. The summary shows the first shortfall, the lifetime shortfall and balances
in open, withdrawable accounts at plan end before taxes or penalties, all in today’s money. The retirement
milestone can precede the last year of household earnings. Hide amounts replaces Compare labels and hides
change descriptions.
Names and notes elsewhere can still show figures, and exports retain their values.

### Added on 2026-11-23

- **Long-term-care expense type** (`long-term-care`). It works like a healthcare expense: it counts as qualified
  medical use for HSA withdrawals, and new events (editor default, the long-term-care what-if) grow at
  healthcare inflation. No tax deduction for care costs or long-term-care insurance premiums is modelled, the
  same as for healthcare. ProjectionLab imports do not map to it: the export format we have seen has no care
  type.
- **Bonus as a percentage of a salary** (`percentOfSalary` on a `bonus`). Each year the bonus is the given
  share of the linked salary's pay that year, after the salary's growth. A year without the salary pays no
  bonus. The bonus is taxed as before. A link to a missing or non-salary income stops the projection with a
  clear error.

### Removed on 2026-11-19 (no evidence of demand)

- **Moving country**: the residency timeline (`Plan.residency`), the `relocate` milestone effect (it also
  switched US state or Canadian province mid-plan), past residence and state-pension records on a person, the
  relocation what-if and the stay-or-move comparison, departure taxes and arrival rebasing, UK temporary
  non-residence, the UK State Pension freeze abroad, UK IHT long-term-residence scope, the State Pension gap /
  voluntary NI finding and split-year proration. The household now lives at its location for the whole plan;
  items in other countries are still taxed there (ARCHITECTURE.md §4.6). Stored data migrates on read (document
  schema version 2).
- **Debt payoff comparison** (minimum vs avalanche vs snowball). The avalanche / snowball allocation on a debt
  paydown flow remains.
- **72(t) method comparison**. 72(t) SEPP distributions on an account remain.
- **OFX / QFX / QIF bank-statement import**. CSV (including the bank-statement presets), ProjectionLab JSON and
  Glideworth JSON imports remain.
- In the web app, the Monte Carlo method picker moved under a collapsed "Advanced" disclosure; the default
  ("Historical, random start years") is stated in one line. API and MCP are unchanged.

## How to run

- **Development**: `pnpm install`, `cp .env.example .env`, `pnpm dev` (API :8787, web :5173).
- **Production, one port**: `pnpm build`, `pnpm start` (web, `/api`, `/mcp`, `/docs` on :8787). First visit asks for a
  passphrase (12+ characters). Set `GLIDEWORTH_SETUP_TOKEN` if the port is reachable by others.
- **Docker**: `docker compose up -d` (image `ghcr.io/glideworth/glideworth`); data in the `glideworth-data` volume; health check on `/health`.
- **Backups**: `pnpm backup`, `pnpm restore -- --from <file> --force` (stop the server first).

## Importing from ProjectionLab

Export JSON from ProjectionLab, then use Import in the web app (review the report, then apply), or
`POST /api/v1/import` with `{"format":"projectionlab","dryRun":true,"data":<file>}` first. The report lists issues
by key path and never echoes values. Re-importing needs `"mode":"replace"`. Anything the report marks approximated
or unsupported must be checked by hand.

## Importing balance history from a spreadsheet

Progress → Recorded values → **Import history** takes pasted cells or a CSV/TSV file of balances over time: a date
column and one column per account (or dates across the top, or one row per date and account). It reads the dates and
numbers, matches columns to accounts, assets, loans and debts by name, flags problem cells, and shows what Merge or
Replace would add, update and remove before anything is saved. **Export** writes the same layout back. Choices made,
and what to check by hand:

- **Dates are never guessed.** A column where every date fits both month-first and day-first (`03/04/2024`) blocks the
  import until you choose; the dialog shows how the first date reads each way. Month-only and year-only dates are dated
  on the last day of the period (or the first, by choice); a period that has not ended is dated today.
- **Blank is not zero.** A blank cell is no value: Merge ignores it, Replace clears a saved value there. `0` and an
  accounting dash (`-`) are zero balances.
- **Debts and loans are amounts owed**, stored as positive numbers. A column of negative numbers is read as positive;
  a single negative cell in a positive column is read as its size and flagged.
- **Totals move with the values.** Changing an account by N moves that date's assets and net worth by N (converted at
  today's FX rate for a foreign-currency item), so hand-entered totals keep whatever the accounts did not cover. Totals
  columns in the file (net worth, assets, liabilities) win for their date. A new date records only the accounts in the
  file: nothing is estimated for the others, and the preview says so.
- **Replace** clears, for each mapped column only, saved values the file does not have between its first and last
  date. Cells skipped because of errors are never cleared, and Replace refuses a file with unreadable dates.
- **Today's balances** change only when you tick "Also update current balances from today's row". An automatic daily
  snapshot that the import changes becomes an `import` snapshot, so the next balance update does not overwrite it.
- Over the API: `POST /api/v1/households/{id}/snapshots/history` (`dryRun` defaults to `true`; repeating an apply
  changes nothing). MCP: `preview_balance_history_import`, then `apply_balance_history_import`.

## Connecting an AI assistant (MCP)

Create a least-privilege key (`pnpm keys:create -- --name claude --scopes read`) and either
`claude mcp add --transport http glideworth http://localhost:8787/mcp --header "Authorization: Bearer <key>"`, or use
stdio after `pnpm build`: `node apps/api/dist/mcp/stdio.js` with `GLIDEWORTH_DB_PATH` set and
`GLIDEWORTH_MCP_ALLOW_WRITES=false`. Plan edits are proposals (change sets) you approve. See [MCP.md](MCP.md).

## Tests

`pnpm test` runs 1,399 tests in 94 files, all passing (one importer suite runs only when you have a ProjectionLab
export locally, and its 10 tests are skipped otherwise). `pnpm typecheck`, `pnpm lint` and `pnpm build` pass.

## Before you rely on the numbers

This is an estimator, not tax or investment advice. Treat every output as a model of your assumptions.

### Market data

| Data set                      | Coverage                | Licence                                                                                                    |
| ----------------------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------- |
| `us-1928` (default, incl. UK) | 1928 to 2025            | Damodaran, free with attribution; BLS CPI (fetched from BLS) public domain                                 |
| `uk-1983`                     | 1983 to 2025 (43 years) | ONS and Bank of England (OGL v3.0), Fed H.10 (public domain); shares are US shares in sterling             |
| `us-1871-local` (optional)    | 1871 on, if downloaded  | Shiller, no licence: not bundled; self-hosters may download it for personal use (`fetch_shiller_local.py`) |

Withdrawn: `uk-1871` (Jordà-Schularick-Taylor, non-commercial) and the bundled `us-1871` (Shiller, no licence).
Old plans naming them are read as `uk-1983` / `us-1928` and show a `DATASET_REPLACED` notice. UK plans default to
`us-1928` because `uk-1983` is short and optimistic (`docs/design/uk-dataset-replacement.md`). Canada, Australia
and the euro area have no history of their own, so they test against US history. Datasets are not updated
automatically. Crypto has no history and is sampled from a distribution.

**Chance of success timing.** The first missed year and primary person's age at period start appear
alongside the count of unsuccessful trials that first missed the goal that year. Only the annual funding
goal dates a spending gap. A final balance target is assessed at plan end. The engine groups and ranks
missed final targets by first depletion or, without depletion, by the final year.

**Adjusted history outside the US** (`MonteCarloSettings.historicalReturns`, schema 8). New plans for households
outside the US replay US history's sequence of good and bad years, with each year's growth after inflation scaled
by the same factor every year, so the compound (annualised) average real return of shares, bonds and cash, and
average inflation, equal the plan's own assumptions (`stochastic/adjust.ts`); the averages are weighted by how often
the chosen method uses each year, so the simulated average matches the plan for every method. Results carry `returnsAdjustment` with a label, shown wherever the
chance of success is. US plans, and every plan saved before schema 8, replay history as recorded; a plan can switch
in its Monte Carlo settings. Saved plans cannot show whether their method was chosen or just the default, so none
was switched automatically. What the shift keeps from US history: the size and order of its swings, its crashes
and inflation shocks, and how shares, bonds and inflation moved together; not the level of its returns.

**Browser simulations.** Chance of success remembers the latest run and its settings in the current
tab. Reloading restores it for the same household, finances and saved plan version. An independent tab
does not share it. If storage is full, the app tries saving without individual trial rows and warns on
the Chance page if the result only survives in memory. Plan in brief uses a current run and separates
one-off and temporary expense lines from the annual amount in the illustrated year. The structured
`spending.yearly` field still gives the full projected total for that year.

### Tax-year coverage

Later years carry the last known rates forward and index thresholds with inflation (or per the threshold policy);
that is wrong whenever the rules change. Someone must add new years each spring.

| Country              | Years in the tables                                                                                                      |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| UK                   | 2025/26, 2026/27 including rental relief; 2027/28 as announced (Finance Bill 2026-27, Scottish Budget 2027-28); 2029/30  |
| US federal, payroll  | 2026 and 2027 (OBBBA; Rev. Proc. 2025-32 and 2026-35); a TCJA-sunset what-if is an **estimate** (2017 law x 1.33)        |
| US states, cities    | 2026; 2027 changes enacted or published by 12 states (list below)                                                        |
| Canada               | 2026; base CPP 4.75% from 2027 (Bill C-30)                                                                               |
| Australia            | 2025-26, 2026-27, legislated 2027-28                                                                                     |
| Germany, Israel      | 2026                                                                                                                     |
| Netherlands          | 2026, 2027 (the Belastingdienst's figures for the voorlopige aanslag 2027)                                               |
| Ireland              | 2026; 2027 as in Budget 2027 and the Finance (No. 2) Bill 2026 passed by both Houses (Act No. 46 of 2026)                |
| New Zealand          | 2026-27; ACC earners' levy 2027-28                                                                                       |
| France               | 2026 finance law (taxes 2025 income), 2026 social rates                                                                  |
| Spain                | State IRPF scales 2025 and 2026 (law in force); regional scales 2025 and 2026 (Valencia also 2027); 2026 social security |
| United Arab Emirates | 2026 (no personal tax; gratuity, DEWS, savings scheme, GPSSA Law 57 of 2023)                                             |
| Cross-border tables  | UK non-resident rules 2026-27 (gov.uk); US FEIE 2025-2027; treaty texts and non-resident pages read 2026-11-19           |

Figures that could not be confirmed or are provisional:

- Israel (checked 2026-11-19): the 2026 tables also apply to 2027, because the Income Tax Ordinance's amounts are not
  indexed in 2025-2027 (s. 120B(e)). The brackets, credit point, surtax threshold, pension credit cap and National Insurance
  rates are now confirmed, from the Knesset Book of Laws (nos. 3511 and 3342), the Knesset Research and Information
  Center and the National Insurance Institute's rates page (read from its Internet Archive copy; gov.il and btl.gov.il
  still refuse automated access). Confirmed 2026-12-08: the 25% rates on capital gains, dividends and interest (Book of
  Laws 2324, Law for Changing the Tax Burden 2011, ss. 6, 10 and 12, amending Ordinance ss. 91(b)(1), 125B and
  125C(b)), and how indexation resumes in 2028 (Book of Laws 3342, s. 120B(e)(2): from the 2027 level with no
  catch-up, as Glideworth does). **Not confirmed**: the partial exemption for qualifying pension annuities (not
  applied, so pensions are taxed in full; a Knesset Research and Information Center paper of 5 January 2025 mentions
  a 52% exempt share for 2025, which no Book of Laws checked sets); and how the Bituach Leumi old-age allowance is
  taxed (taxed as ordinary income). Both need the Tax Authority or National Insurance pages, which refuse this network.
- US states (rechecked 2026-12-08 and 2026-12-14): **confirmed** Arizona's 2.5% rate (A.R.S. 43-1011(A)(9) as quoted in HCR 2012, and
  the Department's highlights page from its Internet Archive copy; HCR 2012's 2.0% rate from 2027 was held in committee
  in 2025 and never went to voters); Colorado allows the federal senior deduction (the State Auditor's report 2026-TE5,
  29 June 2026: it "will automatically apply to Colorado taxable income"; only overtime was decoupled in advance).
  **Corrected**: South Carolina's 2026 dependent exemption is $5,040 (dor.sc.gov; $4,930 was the 2025 amount).
  **Corrected 2026-12-14**: Louisiana's final 2026 standard deduction is $12,838 / $25,676 (Revenue Information
  Bulletin 26-019 of 28 September 2026; the provisional $12,875 / $25,750 of the withholding tables had been used);
  Rhode Island's 2026 income limits for the Social Security and pension modifications are $110,500 / $138,100 joint
  (advisory ADV 2026-24 of 25 November 2026, p. 4, and the 2026 RI-1040 instructions, both read from Internet Archive
  copies; the 2025 limits had been used); Vermont's brackets now use the Department's "2026 Preliminary Vermont Tax
  Rates" (2026 Form IN-114 instructions: $50,750 / $122,850 / $256,300 single, $84,700 / $204,750 / $312,050 joint;
  the 2025 schedules had been used), and stay labelled not confirmed until the final 2026 schedules are published.
  **Still not confirmed, not yet published on 2026-12-14** (the 2025 amounts are used): Idaho's 2026 zero-rate band
  (the Tax Commission's rate schedule, in an Internet Archive copy of 2026-12-09, still ends at 2025: $4,811 / $9,622;
  Idaho's 5.3% rate, federal standard deduction and federal senior deduction were confirmed on 2026-11-22 from Idaho
  Code 63-3024, 63-3022 and 63-3004); Maine's pension deduction phase-out thresholds (indexed under 36
  M.R.S. 5403(11); the 2026 forms page lists Schedule 1S without a file yet); Montana's senior subtraction (the
  Department's tables stop at 2025, $5,660; not modelled); and Ohio's exemptions (indexed each August under R.C.
  5747.025(C); the draft 2026 IT 1040 booklet, "subject to change until January 2027", shows the 2025 amounts,
  $2,400 / $2,150 / $1,900). Idaho, Ohio,
  Arizona, Colorado and Rhode Island official sites refuse automated access or do not answer from this network; their
  pages were read through the legislature's own sites or Internet Archive copies, labelled as such. Each is named in
  that state's simplifications. **Rechecked 2026-12-28**: none of the five is published yet (Idaho's schedule still
  ends at 2025; Maine has no 2026 Schedule 1S; Montana's tables stop at 2025; Ohio's 2026 IT 1040 booklet is still
  the draft of 12 November; Vermont lists no 2026 schedules).
- US states, tax year 2027 (checked 2026-12-28): a state row can now hold later years (`later` in
  `data/us-states.ts`; the table of the plan year is used as published and indexed from its own year, as the
  federal tables are). Applied, each cited on its row: Indiana 2.90% (Departmental Notice #1); Mississippi 3.75%
  (HB 1 of 2025); North Carolina 3.49% (S.L. 2026-41, NC-30 for 2027); Nebraska's top rate 3.99% (Neb. Rev. Stat.
  77-2715.03, Internet Archive copy); New York's five lowest rates, each 0.1 point lower (L. 2025 c. 59 Part A,
  NYS-50-T-NYS 1/27); Montana 4.7% to $65,000 and 5.4% above (HB 337); Maine's and Minnesota's 2027 brackets,
  standard deductions and exemptions (Maine Revenue Services, 5 November 2026; Minnesota Revenue's 2027
  inflation-adjusted amounts); Rhode Island's 2027 brackets, standard deduction, exemption, the new 1% surtax above
  $1,000,000 and the end of the age test for the Social Security modification (ADV 2026-24, Internet Archive
  copy); Kentucky's standard deduction $3,470; Virginia's $9,200 / $18,400; Georgia's $70,000 retirement exclusion
  from 65 (HB 463, section 2-3). Where a state changed only a rate, its 2027 thresholds are not published and stay
  at 2026 until they are. **Not applied**: Hawaii's 2027 brackets (Act 24, SLH 2026; Announcement 2026-06 gives the
  rates, the schedule was not transcribed); Missouri's 2027 brackets (only the 2027 withholding formula is out);
  Georgia's next rate cut and standard deduction rise (HB 463 makes each depend on a determination by the Office of
  Planning and Budget, not found); South Carolina's top rate (set by the forecast of 15 February 2027, Information
  Letter 26-20); steps enacted for 2028 and later (Mississippi 3.5%, Virginia $9,300 / $18,600, Rhode Island's 2%
  surtax). **Not confirmed**: Colorado's change from a flat 4.4% to graduated rates in 2027 (a 2027 withholding
  worksheet with graduated rates was reported, but neither it nor the vote on the measure could be read from an
  official page on 2026-12-28; 4.4% stays); the 2027 amounts of states not named here.
- Canada (checked 2026-11-19; rechecked 2026-12-08): Quebec's four rates (14% / 19% / 24% / 25.75%) are confirmed
  on Revenu Québec's 2026 rates page and its thresholds and basic amount by Quebec's Ministère des Finances. Quebec's
  dividend tax credits are **not confirmed from an official source** (Revenu Québec rate-limits this network and
  LegisQuébec is blocked). Manitoba's brackets are 47,000 / 100,000, fixed for 2024 and later years by the Income
  Tax Act (Manitoba), s. 4.1(2); CRA's current-year rates page (47,564 / 101,200) is overridden by the Act.
  Newfoundland and Labrador's basic amount is 15,000 indexed by the CPI for 2027 (Income Tax Act, 2000, s. 9(6), added
  by Bill 16, SNL 2026 c. 14); the plan's indexation stands in for the CPI amount. Provincial dividend tax credits
  are CRA's 2025 rates (2026 worksheets not published on 2026-12-08). QPP's 2027 rate is not published by Revenu
  Québec; under the QPP Act (s. 44.1, per Finances Québec Bulletin 2025-8) the 2026 rate holds unless the
  equilibrium rate moves, and no 2026 bulletin changes it, so the 2026 rate is kept (not confirmed). Federal, other provincial, CPP, EI, OAS,
  RRSP/TFSA and RRIF figures were confirmed from CRA. RRIF minimums use the owner's age on 1 January; the election
  to use a younger spouse's age and the pre-1993 qualifying-RRIF factors are not modelled.
- Netherlands (checked 2026-11-19 against the Belastingdienst; rechecked 2026-12-21 and 2026-12-28): the 2027 table is the
  Belastingdienst's figures for the voorlopige aanslag 2027 (box 1, credits, box 2 at 23.5% / 29%, box 3 allowance
  €60,280, bijdrage Zvw 5.02% up to €82,543), read 2026-12-21. The Box 3 deemed returns for savings and debts are
  provisional in both years (2026: 1.28% and 2.70%; 2027: 1.27% and 2.85%); the definitive ones are set after the
  year ends, the 2027 ones "begin 2028". The 2027 return on other assets, 6.38%, is final. The counter-evidence
  route (Wet tegenbewijsregeling box 3) is not applied, so Box 3 is always the deemed return. The Wet werkelijk
  rendement box 3 (tax on the actual return) passed the Eerste Kamer on 15 December 2026 and is law: Wet van 16
  december 2026, Stb. 2026, 488, published 21 December 2026 (zoek.officielebekendmakingen.nl, read 2026-12-28). Its
  artikel IX leaves the start to a royal decree, **not yet published**; the Belastingdienst's 2027 pages expect it
  to start "waarschijnlijk per 1 januari 2029". It is
  **not applied**: the model assumes the deemed-return system continues. AOW age is set to 2032 (67y3m); later
  cohorts are assumed to stay at 67y3m. The SVB page on AOW deductions confirms the Zvw contribution is withheld
  from the AOW; the Belastingdienst Zvw page names pensions and benefits but not the AOW by name.
- Germany (checked 2026-11-19 against gesetze-im-internet.de, the Bundesregierung, BMG and DRV, and the BMF
  Lohnsteuer interface): the Einkommensteuerreformgesetz 2027 (Grundfreibetrag €12,564 in 2027 and €12,900 in 2028,
  Arbeitnehmer-Pauschbetrag €1,430) is a cabinet draft of 2 September 2026, **not enacted and not applied** (2026
  indexed); on 2026-12-08 it was still in committee (DIP Vorgang 338787) and not in the Bundesgesetzblatt. The
  Altersvorsorgereformgesetz (BGBl. 2026 I Nr. 156) sets §10a at €1,800 plus the allowance for contracts concluded
  from 2027, while contracts concluded before 2027 keep €2,100 including the allowance until payout (§52(50a) EStG);
  Glideworth keeps €2,100 for every year (existing contracts) and does not model the new rule. The Aktivrente (§3
  Nr. 21 EStG, €24,000 a year) is in the Aktivrentengesetz, BGBl. 2025 I Nr. 361. Health insurance rates for 2027 are
  confirmed unchanged (BMG: average Zusatzbeitrag 2.9% for 2027; general rate 14.6%; care 3.6%).
- France (checked 2026-11-19 against service-public.gouv.fr, BOFiP and Légifrance; impots.gouv.fr was down for
  maintenance): the projet de loi de finances pour 2027 (barème for 2026 income; a proposed €3,000 sub-cap on the 10%
  pension allowance) is **not enacted and not applied** (the 2025-income barème is indexed). The 2027 PASS of €48,900
  announced by service-public.gouv.fr is not applied (2026 indexed). AGIRC-ARRCO rates and the PER ceilings were
  **not re-read** in this pass (the AGIRC-ARRCO site's certificate failed); they are unchanged since 2019. The 18.6%
  social-contribution rate on PEA gains is the general rate from service-public F2329; the PEA pages do not state a
  rate. The CDHR (minimum 20% tax above €250,000 / €500,000) is extended by the 2026 finance law per secondary
  sources only; it is not modelled.
- US TCJA-sunset variant: an estimate, not law.
- US Social Security claiming rules (checked 2026-11-26): full retirement age, early-claiming reductions, delayed
  retirement credits and the spouse's reduction in `packages/core/src/engine/tables.ts` are now cited to 20 CFR
  404.409, 404.410 and 404.313 (eCFR) and checked against SSA's tables by year of birth (read from Internet Archive
  copies; ssa.gov refuses automated access). Births on 1 January are not moved to the year before, as SSA does, and
  the 8% delayed credit is right only for births after 1942. **Corrected 2026-12-08**: when the spouse claims their own benefit after full retirement age, SSA's operating
  manual (POMS RS 00615.694, "DRCs in Dual-Entitlement Cases", secure.ssa.gov) adds the delayed credits to the own
  benefit and takes them out of the top-up: together the spouse gets their own benefit without credits plus half the
  worker's PIA less their own PIA, or their own benefit with credits if that is more. The engine and the calculator
  had added the top-up to the benefit with credits; both now follow the manual. The engine also reduces a spousal top-up for the months before full retirement age at the spouse's own
  claim, while the calculator uses the month the top-up starts (20 CFR 404.410(b)); they differ only when the
  worker claims after the spouse. **Corrected 2026-12-14**: the earnings test used the 2025 exempt amounts
  ($23,400 / $62,160) as if they were the plan's first-year money; it now uses the published amounts for the plan's
  first year, $24,480 / $65,160 for 2026 and $25,560 / $67,920 for 2027 (SSA, 91 FR 67380 of 26 October 2026, and
  SSA's "Receiving Benefits While Working" page, whose two worked examples are test vectors), indexed with prices
  after that. The amounts follow average wages in law, so later years are estimates.
- Ireland (checked 2026-11-19; rechecked 2026-12-28): CGT is 33% to 6 October 2026 and 31% from 7 October 2026 (Revenue); with no disposal
  dates, 2026 uses the average by days (32.53%) and 2027 onward 31%. The 2027 table is Budget 2027
  (Department of Finance Tax Policy Changes book and summary, Parliamentary Budget Office paper), **confirmed
  2026-12-28** against the Finance (No. 2) Bill 2026 "as deemed to have been passed by both Houses of the Oireachtas"
  (No. 98c of 2026, 16 December 2026, data.oireachtas.ie): ss. 2, 3 and 41 carry the same USC band, cut-offs,
  credits and CGT rate, and s. 3(b) now states the married person's credit in words ("€4,250" for "€4,000" in
  s. 461(a) and (b)). The Irish Statute Book lists it as Act No. 46 of 2026, text "not yet available"; the date it
  was signed is **not confirmed** (president.ie refuses this network). Revenue's 2027 rate pages are not out. Class A
  PRSI is 4.5% from 1 October 2027 (the agreed increases in the same book). **Corrected 2026-12-08**: the rise after
  that is in law: the Social Welfare (Miscellaneous Provisions) Act 2024, s. 3 and Table, sets 4.7% from 1 October
  2028 (irishstatutebook.ie), so 2028 uses 4.55% (the average by months) and 2029 on 4.7%; the Act sets no later rise. The State Pension (Contributory) is €299.30 a week in 2026 and €309.30 in
  2027 (Citizens Information); it is an income you enter. ARF imputed distribution rates and the standard fund
  threshold are not modelled. The exit-tax figures (38% in 2026, 35% for 2027, s. 34 of the Bill as passed) are cited but not modelled.
- UK rental income (checked 2027-01-02) follows [HMRC allowable expenses](https://www.gov.uk/guidance/income-tax-when-you-rent-out-a-property-working-out-your-rental-income)
  and [PIM2058 steps 1–5](https://www.gov.uk/hmrc-internal-manuals/property-income-manual/pim2058).
  [Schedule 1 paragraph 40](https://bills-api.parliament.uk/api/v1/Publications/65354/Documents/8003/Download)
  ties residential interest relief to the property basic rate from 2027/28, so its value depends on the
  provisional rates below. No opening balances, rental loss carry-forward, partnerships or unequal joint shares.
  Cross-border `tax_report` uses residence-only `taxableIncome` to avoid double-counting. Use
  `view=breakdown` with `detail=lines` for `ukRentals` by owner, including source-country profit and credit.
- UK (checked 2026-11-19; rechecked 2026-12-14): the 2027/28 savings and property rates of 24%, 44% and 49% are
  clause 3 of the Finance Bill 2026-27 (Bill 173, published 4 November 2026, in Commons committee on 2026-12-14; **not
  enacted**; Finance Act 2026 enacted 22%, 42% and 47%). The Bill was read from an Internet Archive copy of the
  official PDF, because parliament.uk answers this network with a verification check. **Corrected 2026-12-14**: the
  Pension Tax Allowance follows clause 24 of the Bill and HMRC's explainer of 28 October 2026: £94 in 2027/28, less a
  third of total income above £13,036.40 (£250.70 x 52), rounded up to a whole pound, so it is gone at £13,319 (this
  resolves the £13,317 / £13,319 question; Glideworth had used 20% of £13,037 less the personal allowance,
  unrounded). For 2028/29 and 2029/30 it is 20% of the annual new State Pension above £12,570; those rates
  are not published, so the 2027/28 threshold is indexed with prices. The 2027/28 State Pension
  (£250.70 a week) is still the DWP's proposed rate (no uprating order on 2026-12-14). **Corrected 2026-12-14**:
  Scotland's 2027/28 bands (limits £4,106 and £17,547 above the personal allowance; higher, advanced and top
  thresholds unchanged and frozen to the end of 2028/29) and its first property income rates (25%, 26%, 27%, 48%,
  51% and 54%) are the Scottish Government's proposals of 3 December 2026 (draft Scottish Rate Resolution 2027-28 and
  technical factsheet, gov.scot); **proposed, not yet passed by the Scottish Parliament**. Wales proposes to keep its
  rates at 10p (Draft Budget, 17 November 2026), so Welsh rates stay equal to the rest of the UK. **Corrected
  2026-12-14**: the Plan 5 student loan threshold is £26,025 for 2027/28 (Department for Education, 12 November
  2026; £25,000 had been carried forward); Plan 2 is fixed at £29,385 to April 2030 by SI 2026/1175; the Plan 1 and
  Plan 4 thresholds for 2027/28 are **not published** (indexed with prices). The salary sacrifice NI cap from April
  2029 is in the National Insurance Contributions (Employer Pensions Contributions) Act 2026; its regulations are not
  made. State Pension age
  follows the legislated timetable; the government's third review has not reported. Class 1 NI stops in the month
  State Pension age is reached (earnings taken as spread evenly over the year, birth dates as months) and Class 4
  from the 6 April after it.
- Spain (checked 2026-11-19): the state IRPF scales, savings scale, minimums, work-income reduction and pension-plan
  limit are confirmed for 2025 and 2026 from the BOE consolidated text of the IRPF law; social security for 2026 from
  the Seguridad Social; the wealth tax and the solidarity tax on large fortunes from the AEAT 2025 manual and Ley
  38/2022. Regional rules for 2026 (checked 2026-12-08 in the BOE consolidated regional laws): Madrid, Cataluña,
  Andalucía and Galicia keep their 2025 IRPF scales, and none of the five regions changed its wealth tax rules.
  **Corrected**: Valencia's Ley 5/2026 sets a new scale for 2026 (8.8% to 29.35%) and another from 2027 (8.7% to
  29.25%); both are now applied (Glideworth had used the 2025 scale, 9% to 29.5%).
  Only five regions have their own scales (Galicia's 2025 scale checked 2026-11-22 against the AEAT 2025 manual and
  art. 4 of Decreto Legislativo 1/2011 in the BOE; Galicia's own wealth tax scale and 50% bonificación are not
  modelled); any other region is assumed to have a scale equal to the state scale.
- No preset has been checked line by line against an official calculator for every case.
- UAE (checked 2026-11-19): no personal income tax, so no rate is modelled; the gratuity, savings scheme, DEWS and
  GPSSA figures were confirmed on the government portal, the DIFC Employment Law and GPSSA. The gratuity's daily wage
  (monthly basic / 30) is Glideworth's convention, and whether the two-year cap uses basic or total wage is not settled
  on the government portal (basic is used); the DEWS voluntary-savings cap and GPSSA eligibility ages could not be
  confirmed and are not modelled.
- Assets abroad (checked 2026-11-19 against the treaty texts on gov.uk and canada.ca, HMRC DT4604/DT4610, IRS
  Publications 54, 514 and 519 and Rev. Procs. 2025-32 and 2026-35, Revenue.ie, the Agencia Tributaria, BOFiP and
  §50 EStG). Australia's foreign-resident rates, and that foreign residents get no LITO or Medicare levy, were read
  in the Income Tax Rates Act 1986 Schedule 7 Part II, ITAA 1997 s 61-110 and ITAA 1936 ss 251T and 251U on
  legislation.gov.au on 2026-11-22; the 50% CGT discount is still applied to a foreign resident's Australian property
  gains, so that tax is too low. US social security agreements (rechecked 2026-12-08, SSA POMS GN 01701.005, TN 20,
  09/2026): 31 countries, including the UK, Canada, Australia, Germany, the Netherlands, France, Spain and Ireland;
  Israel, New Zealand and the UAE have none. Contributions to agreement countries cannot be credited against US tax
  (Publication 514); Glideworth credits no foreign social security contributions at all, so for Israel, New Zealand
  and the UAE the US credit may be understated. **Not confirmed**: whether the US exempts the UK tax-free lump sum of
  a US resident under UK-US Art. 17(1)(b) (taxed in full here). Art. 1(5)(a) of the treaty keeps Art. 17(1)(b) out
  of the saving clause, but the only IRS text found, information letter INFO 2008-0024 (GENIN-111967-08, not a
  ruling), says the saving clause lets the US tax a UK lump sum paid to a US resident under Art. 17(2) and does not
  discuss 17(1)(b). Also **not confirmed**: whether the UK applies the UK-US saving clause to its residents' US lump
  sums (not applied); HMRC's International Manual INTM163160 (pension lump sums) does not mention the US treaty; the 7.5% French levy for EEA residents rests on BOFiP's reference to EU social
  security coordination (EEA states assumed included). The treaty pairs are checked for pensions, social security,
  dividends, interest and gains only, not every article or condition. Non-resident rules of the Netherlands,
  Israel and New Zealand are not checked (resident rates and allowances are used).
- Cross-border tax is an estimate of the tax mechanics only: residence is the household's location for the whole
  plan (no statutory residence test, no 183-day rules, no moves), and treaty relief assumes it is claimed.

Tax sources, checked 2026-11-16 and 2026-11-19 (the status of each country's sourcing; licences are in `DATA-LICENSES.md`):

| Country                           | Sourcing status                                                                                                   |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| US federal, payroll               | ok (IRS, SSA, CMS; 2027 figures checked 2026-11-19)                                                               |
| US states and cities              | ok for 50 states, DC, 5 cities (2026-11-19; rechecked 12-28); 2026 amounts of 5 states not final; 2027 for 12     |
| Canada                            | ok (CRA, provinces; 2026-11-19); Quebec lower rates and Manitoba bracket conflict not confirmed (above)           |
| Israel                            | ok on brackets, credit point, surtax and NI (Knesset, NII; 2026-11-19); capital-income rates not confirmed        |
| United Arab Emirates              | ok (u.ae, FTA, DIFC, GPSSA; 2026-11-19)                                                                           |
| Australia                         | ok on facts (legislation, 2026-11-19; super caps from the ATO, 2026-11-22)                                        |
| Ireland                           | ok on facts for 2026 (Revenue); 2027 from Budget 2027 and the Bill as passed (2026-12-28); gaps above             |
| New Zealand                       | ok (IRD, 2026-11-19: rates from 1 April 2025, ACC levy 2026-27 and 2027-28)                                       |
| UK                                | ok (gov.uk, legislation.gov.uk, Budget 2026, gov.scot; checked 2026-12-14); gaps above                            |
| Germany                           | ok (statutes, Bundesregierung, BMG, DRV; BMF Lohnsteuer cross-check; 2026-11-19); gaps above                      |
| Netherlands                       | ok (Belastingdienst, SVB, Rijksoverheid, Eerste Kamer; 2026-11-19; 2027 on 12-21); Box 3 provisional, gaps above  |
| France                            | ok (service-public.gouv.fr, BOFiP, Légifrance; 2026-11-19); gaps above                                            |
| Spain                             | ok (BOE, AEAT, Seguridad Social; 2026-11-19); 2026 regional scales from the BOE (2026-12-08)                      |
| Assets abroad (`tax/crossborder`) | ok for the treaty pairs and the US, UK, Irish, Spanish, French and German rules checked on 2026-11-19; gaps above |

US traditional IRA deduction phase-out (IRC 219(g), checked 2026-11-23): the statute (26 U.S.C. 219(g), United
States Code 2024 edition on govinfo.gov), the 2026 ranges in IR-2025-111 and the 2027 ranges in IR-2026-136 on
irs.gov, and Publication 590-A for the qualifying-surviving-spouse and head-of-household ranges and the MAGI worksheet.
Not modelled: defined benefit pension coverage (a person is covered only when money goes into a defined contribution
workplace account in the year), married people filing separately who lived apart all year (the separate-return
range is used), the Roth IRA contribution phase-out, and Form 8606 aggregation of basis across all of an owner's
IRAs (basis is tracked per account).

Each country's full list of simplifications is `TAX_SIMPLIFICATIONS`
(`packages/core/src/tax/data/simplifications.ts`) and is shown with the tax results. Highlights: US SALT cap and
itemised phase-outs not applied, AMT adds back only the standard and senior deductions, no EITC or education credits; Canada no
AMT, GIS is an amount you enter; Australia no SAPTO, HELP, Medicare levy surcharge or Division 296 tax; UK no pension allowance
carry-forward, Class 1 and 4 NI only, one pair of CGT rates; everywhere gains are realised pro rata to basis, all
long-term, and losses are never realised.

### Calculation conventions

- **Annual steps.** The engine steps by year; monthly resolution is reserved and rejected. Events are prorated by
  month inside a year.
- **Mid-year cash-flow timing** by default (`cashFlowTiming`: start, mid, end): flows earn half a year's return.
- **Today's money.** Entered amounts carry a basis. Outputs are nominal with a price index, so any series can be
  shown in today's money; flows deflate by the start-of-period index, balances by the end-of-period index.
- **Partial first year.** The plan starts in the month balances are dated, so the first (and last) year may be
  short. It is labelled (for example 2026*) and can be shown annualised.
- Monte Carlo uses a fixed default seed so comparisons share random draws; results are cached per plan version.
- **Dependents.** A dependent counts in a year when they are born by the year's end and younger than their own
  "independent at" age at its start (`engine/dependents.ts`). The US child tax credit, the automatic ACA household
  size (living adults on the return plus these dependents) and survivor filing status all read this one rule; no
  IRS qualifying-child test beyond each credit's own age limit is applied (engine 0.7.0). A stored ACA household
  size is a manual override (schema 6).

### Not modelled

Monthly or daily resolution; randomised lifespan and care shocks in Monte Carlo; account aggregation (by design);
live sync with budgeting apps; server-side PDF; municipal/Treasury bond-income split; the US EITC and education
credits; means-tested benefits (UK Universal Credit, Pension Credit); loss harvesting and specific-lot selling;
end-to-end encrypted sync; per-person privacy within a household.

### Partial features (see PARITY.md)

US federal tax, Canada CPP/OAS/GIS, Germany, Netherlands, France, Spain, Israel, Ireland and New Zealand (basic
level); debt payoff strategies (allocation only); datasets; drawdown-order editor graphs; Flex vs No-Flex table; tax optimizer depth (the US Roth conversion plan chooses a bracket per block of years by local search, not a global optimum);
strategy and income-by-rate heatmaps; table export (four tables, not any plot); reports (browser print only);
share links; re-run on plan change (on request, not on every edit); household collaboration (roles are
instance-wide; a view-only partner gets the plan in brief); onboarding data-quality checks; scheduled re-runs (no e-mail; use webhooks); open test vectors
(no published validation report).

## Cross-border plans: what is exposed

Core plus API, MCP and web. API: `/plans/{id}/cross-border/items`, `insights/explain-taxation`,
`tax-breakdown/by-country` (and country/basis in `tax-breakdown`), rule tables under `/cross-border/*`; citizenships
and the US green card are fields of the person routes; the result cache keys on the engine version. MCP:
`cross_border_rules`, `tax_report` (by-country), `explain_item_taxation`, `get_household` (rates), `set_fx_rate` (`rate: null` removes).
Web: see USER-GUIDE.md "Where to find it in the app". Core: `explainItemTaxation`, `crossBorderItems`,
`taxByCountry`, `CROSS_BORDER_SIMPLIFICATIONS`, country names (not codes) in explanations and person names (not ids)
in cross-border tax-line labels.

Known gaps for cross-border users: residence is the household's location for the whole plan (no statutory
residence test, no moves); the bracket and marginal-rate analytics on the Taxes page describe the household
country's calculation only; planned real assets and plan-level account overrides have no country field in the plan
editor (set it on the item in Current finances); the gratuity is UAE-only; the UK's 5-year pension relief after
leaving is not modelled (contributions to UK pensions stop while you live abroad).

## What remains, in priority order

1. Tax depth and verification against official calculators: US SALT cap, itemised phase-outs, AMT items, EITC;
   GIS income test; AU SAPTO and HELP; each country's `TAX_SIMPLIFICATIONS`; yearly table updates.
2. Datasets: Canadian, Australian and euro-area history; UK after 2020 (and the non-commercial licence).
3. Direct integrations for balance sync (Lunch Money, YNAB, Monarch, Actual).
4. Optimizer depth and the Flex vs No-Flex comparison.
5. Randomised lifespan and care shocks inside Monte Carlo.
6. Monthly resolution.
7. Server-side PDF. (The "results changed because" report is built: `what_changed_since_checkin` with `byCause`, the dashboard's
   check-in card; maximum spending and the earliest-retirement solver are not split yet.)
8. Completeness score and data-quality nudges in onboarding.
