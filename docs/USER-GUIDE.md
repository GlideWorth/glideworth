# Glideworth user guide

Glideworth answers one question: **will my money last, and what can I change?** This guide explains the ideas,
walks a UK household through a plan, explains how the numbers are calculated, and is blunt about what Glideworth
does not do. It is a planning tool, not financial, tax or legal advice.

## 1. Concepts

**Try with my numbers.** Open `/try` without signing in. Choose your country and region, enter your age,
investments, annual pay before tax and monthly spending, then move the retirement age. The first shortfall
is the first year the projection cannot pay every bill. If everything is covered, check the balance at the
age you chose to plan until. These are today’s values under steady returns. Markets can turn out differently.

The estimate assumes one person with a birthday this month, one taxable account, no built-in pension
income and spending that keeps pace with inflation. It invests what is left after tax and spending.
Choose **How this estimate works** to check the assumptions. You can add a partner, pensions, property
and debts in the planner.

The calculation runs in this tab. Continuing keeps your inputs in this browser for review for 24 hours.
If you sign up, confirm your email in the same browser and choose **Review my estimate**. Use **Back** to
edit the earlier answers. **Create my plan** saves the plan and clears the draft. An existing household
requires a separate replacement confirmation. **Forget estimate** removes the draft without creating a plan.

**Starting from a calculator.** Follow the planner link on a free calculator and confirm your email in the
same browser. Review which inputs map to guided setup and which are only shown for reference. Check your
tax residence, dates and account types before you finish. A calculator’s assumptions can differ from the
planner’s, so the two results may differ.

**Household.** The people you plan for (one, or two for a couple), their birth months, where they live and
the currency. Dependents (children, people you support) are separate from the people.

**Dependants and their costs.** Each dependant has a birth month and an "independent at" age (18 unless you change
it). In About you, **Add a cost** under a dependant creates childcare, school, college or support costs timed by
their age (from age 0 to 5 for childcare, say). You choose the ages and enter the amount yourself; Glideworth does
not guess what children cost. Add the cost to the current plan or to every plan at once. Because the dates follow
the dependant's age, changing the birth month moves every linked cost, and each dependant lists the costs linked
to them. Removing a dependant removes their linked costs (you are asked first, and can undo it).

**Who counts as a dependant in a year.** A dependant counts from the year they are born until the year they reach
their "independent at" age. US plans use this one rule for the child tax credit (which also applies its own
under-17 limit) and, when the ACA household size is **Automatic** (the default for new ACA cover), for the
household size: the adults on your tax return plus the dependants counted that year. So the size grows when a
child is born and shrinks when one becomes independent, and the two can never disagree. Choose **Set manually**
to fix a number for every year instead; plans saved before this change keep the size you typed. Each year's
detail shows the household size used next to the ACA credit.

**Current finances.** Where you are today: accounts (cash, ISAs, pensions, investments), real assets (a
home, a car, a rental) and debts, each with an owner. These are balances, not a forecast. You update them
(by hand, by CSV import, or from a script) and every plan that starts "now" reads them. Each update can
record a **progress snapshot** (at most one automatic snapshot per day), so you can compare reality with the
plan over time.

**Plan.** A scenario built on top of your finances: milestones, income, expenses, savings flows,
assumptions, tax settings and withdrawal rules. You can have many plans (retire at 60, retire at 57, downsize
at 70). A plan keeps a version history; every change is a new version you can go back to. A **branch** is a
plan that stores only its differences from a parent and follows the parent when it changes. One plan is the
**main plan**: the one the dashboard and every summary show. You can archive any other plan (it is kept with
its history and hidden from the lists); to archive the main plan, make another plan main first. The web app, the
API (`409 MAIN_PLAN`) and the assistant tools all refuse to archive the main plan.

**What would one more year of work buy me?** On the dashboard, choose **Compare options** to test
retiring a year earlier, as planned or a year later. Your pay must end at the retirement milestone.
Anything else tied to the same milestone moves with it. Items set to fixed dates stay put.

Each option faces the same market scenarios. Check how often every year is funded, how often essentials
fall short in weak markets and the median savings left. The monthly spending estimate compares how much
extra spending each retirement date could support while covering at least as many scenarios as the
current plan. If you have optional expenses, you can also see how often a flexible budget would require
cuts and how long those cuts could last.

Choose **Preview** to check the change before saving it as a separate branch. The original plan stays
unchanged. The extra monthly spending is an estimate and is never added to the branch automatically.

**Milestones.** Named moments the plan hangs things on: "Retirement" (say, at age 60), "Mortgage paid off",
"Life expectancy", "Financial independence" (say, when investments reach 25 times your spending). A milestone
is a date, an age, or a condition ("net worth at least ..."), or several joined by AND/OR. Income, expenses and
flows can start or end at a milestone, so moving retirement moves everything tied to it. If a milestone is
never reached, the plan says so. A milestone set on a condition is checked on each year's closing figures, so
the plan knows the year it is reached, not the month: pages show it as the year ("Mortgage paid off 2045"),
while one set on a date or an age shows its month ("Retirement Mar 2041"). Current finances, which works the
loan out month by month, can give the month within that year ("paid off Oct 2045"). Ages at a milestone are
whole years on the day it is reached, the same on every page.

**One figure on every page.** The dashboard, Plan in brief, Full report and Compare plans show the same chance of
success: your latest run on the plan as it is now (or the last check-in's, when you have not run it since).
The dashboard's "Things to check" and Insights' "Checks on your inputs" run the same checks, and Plan in brief
lists the most important of them among its risks.

**Flows.** What happens to money left over each year, in priority order: top up the emergency fund to a
target, contribute to the workplace pension (with the employer match), fill the ISA, then the SIPP, then
invest the rest. The order is the priority. Whatever is left after the last flow is saved to cash, or counts
as spending, as you choose.

**Drawdown.** When spending exceeds income, money comes out of your accounts in a set order (by default
cash, then taxable investments, then pensions, then tax-free accounts). You can reorder it, and you can set
when each account can be touched (pensions cannot be drawn before the minimum pension age, for example).
Withdrawals are taxed according to the account type. To draw from several accounts in the same year, add an
entry that draws **accounts together** (in proportion to their balances) or **pre-tax accounts up to a tax
ceiling**: pensions or traditional IRAs are drawn only while taxable income stays within a band you choose (the
personal allowance, the basic-rate band, the 12% bracket) or an income you set, for each partner separately where
income is taxed individually, and the next entry in the order pays the rest. The year detail shows which rule
decided each withdrawal.

**Today's money versus future money.** Every amount you enter says which it is. "Today's money" (real) is
what it would buy at today's prices; "future money" (nominal) is the actual number of pounds in that year.
Glideworth calculates in future money and shows either: the toggle is only a change of view and does not change
the plan. Prefer today's money when you think about whether you can afford a lifestyle, because a pound in
2060 is not a pound today. Be careful when you type "£2,000 a month": the frequency matters as much as the
number.

**Finding a page.** The sidebar and the phone menu use the same groups in Simple and Detailed.
On a phone, tap **More** to open the full menu.

- **Overview** includes Dashboard and Progress.
- **Planning** includes Current finances, My plans and Edit plan. Open **My plans** to create or branch
  a plan. **Edit plan** opens the active plan.
- **Projections** includes Results, Cash flow, Taxes and Estate.
- **Analysis** includes Chance of success, Compare plans, Insights and Custom charts.
- **Reports** includes Plan in brief and Full report.

**Import & export** and **Settings** stay at the bottom. Press **Cmd+K** or **Ctrl+K** to search for
a page or an editor section. Older names such as “Plan editor” and “Flows” still work in search.

**Simple and Detailed view.** Both views list the same pages, editor sections and settings in the same order.
**Simple** uses plain words and keeps busy pages short: a page that could overwhelm leads with a sentence or two
that answers its question and its one key chart, and folds the rest (extra charts, controls and big tables)
under **Show details**. Nothing is out of reach; it is one click further. **Detailed** shows everything at once,
with the precise financial terms. You choose once on the welcome screen (Simple is preselected) and can switch at
any time from the Simple / Detailed switch at the top of the sidebar (or the phone menu) or in Settings → Appearance.
Switching only changes how pages are shown: your plans and numbers are never changed. The choice is saved with
your sign-in, so it follows you to other devices. If you used Glideworth before this choice existed, you stay in
Detailed until you switch.

In Simple view, **Show details** starts closed, and each page remembers in this browser whether you opened it.
What each page leads with:

- **Progress**: what you were worth at your latest record and how much that has moved, then the chart of your
  net worth against what the plan expected. Details: the totals, other series and ranges, each account's history
  and the list of records with import and export.
- **Cash flow**: what comes in during a year and where it goes (tax, spending, debts, savings), then the flow
  diagram with its year slider. Details: the totals, a range of years, every line, money over time and
  withdrawals by account type.
- **Taxes**: the tax you pay over the plan and as a share of your income, then tax by type each year. Details:
  rates, bands, the year inspector, the lifetime table and the sources.
- **Compare plans**: how much more or less each plan ends with than the first one, and when you stop working in each,
  then the chart. Details: every figure side by side, what differs and where the difference comes from.
- **Estate**: what would reach your heirs at the year on the slider, then the chart. Details: tax,
  what the estate is made of, the year inspector and who gets what.
- **Chance of success**: the gauge and how the replays end. Details: the method and settings, the spread of
  outcomes, single replays, failures and every trial.
- **Insights**: why the plan works, checks on your inputs and the goal-seek solvers. Details: tax
  strategy, Roth conversions, other ways to run the plan, scenarios, survivor, sensitivity and guardrails.
- **Custom charts**: tick what to draw and see it. Details: chart style, today's or future money, and axes.

Full report uses plainer wording in Simple. In both views, open **Edit plan → Expenses** for spending
and **Edit plan → Savings and transfers** to decide where surplus income goes.

**Results in Simple view.** The Results page opens with one sentence on whether every year's spending is covered
(or the year the money runs short), then a single line of what you have over time, the same chart as the plan
editor's, with milestones marked and the years after you stop working shaded. **Next 15 years / Whole plan** sets
how much time it shows. **Show what it's made of** swaps the line for the stacked chart by account type in the
same place, without switching the app to Detailed; **Show one line** goes back. Point at the line, or click it and
use the arrow keys, to read a year, and click (or press Enter) to open it. The year-by-year table starts with the
year, each person's age, money in, spending, tax and what you have; **Columns** adds any other column and **CSV**
downloads it. Simple and Detailed remember their columns separately. The chart type, series, axis, patterns,
Annualised and the other zoom ranges are in Detailed.

**Net worth breakdown.** The stacked chart groups balances by account type. Retirement accounts can include
both traditional and Roth accounts. Savings and investments include brokerage accounts, ISAs and workplace
savings schemes such as DEWS. Generic accounts with only a tax designation appear under Other accounts.
These groups say nothing about tax due. Choose **By tax treatment** in Detailed view to see the plan's tax
classifications.

**The dashboard in Simple view.** The dashboard opens with one sentence from the same figures as Results: when you
stop working and how long your money lasts ("You can stop working in 2041, and your money lasts to age 94"; for a
couple, "until Jordan is 94"), or the year the money runs short. Under it are three tiles: **What you have now**
(net worth today, and how much it has moved since you last recorded it), **Stop working** (the year, and how many
years away) and **Chance it lasts** (with **Run it** until it has been run). The chart is the same single line as
Simple Results, with **Show what it's made of** to see the breakdown by account type. Then come two next steps,
**Edit plan** and **Current finances**, the check-in card, upcoming milestones and things to check.
Financial independence, Withdrawal rate, Spending in a year, the Coast FI line, Assets & liabilities, Plans and
Quick actions are in Detailed. **Financial independence** is when work becomes optional: the earlier of the year your
savings reach your financial-independence milestone (say, 25 times spending) and the year work stops in a plan
whose money then lasts to the end. A fully funded plan always has a date, even if the 25× target is never met,
because pensions and benefits can cover part of the spending. When there is no date, the tile says why ("Money runs
short in 2061", "Work continues to 2080"). Compare plans, Full report and check-ins show the same year. Simple's dashboard layout is fixed, so **Customise** appears only in Detailed, and
what you choose there is kept as it is when you switch.

**Before creating your plan.** Guided setup skips empty investment and pension accounts unless you choose to keep them.
Surplus goes to your first cash account. Setup adds an empty cash account if needed. You can switch on the
suggested savings rules after reviewing their order, amounts and destinations. The optional emergency target
uses six months of the essentials entered at setup, in today's money. Check it again after changing your budget.
Existing plans keep their own rules. The quick estimate keeps its single investment account.
For a couple you can set a separate age for the partner's salary to stop. Other rules tied to Retirement
still follow the main retirement date.

**Check personal amounts.** US setup shows the filing status used for tax estimates. Adding a
partner initially selects joint filing. Choose the status that fits your household. When you create a plan in guided setup, the full UK State Pension estimate
is optional. Include it only if it fits each person’s forecast. If your plan uses another currency,
add the pension in GBP after setup and check the exchange rate. You can enter the share held in bonds
and, for relevant accounts, the original purchase cost or contributions to date. Blank purchase costs
use the opening balance and blank contributions use zero. Enter a known zero explicitly. A blank
property purchase price uses the current value. Those approximations can affect the tax on a sale or
withdrawal. The quick estimate keeps its original assumptions when you save it.

New entries in Current finances start without example balances or mortgage payments. Check the interest
rate and payment against your statement. In the property editor, add a maintenance or property tax
estimate only if you need it. The preview shows each annual charge before you add it. Enter rent and
insurance separately. Individual income and spending entries start at zero. Changing the type keeps the amount.
New savings rules, debt overpayments and transfers also start at zero. Sample households and
plan templates still include examples. Existing plans keep their saved amounts.

**Assumptions we made for you.** After guided setup, the dashboard shows three things to check
at a time. Expand **More to review** for the rest, including the tax method, investment mix,
annual rates, pension income, borrowing terms and purchase costs where applicable. Choose **Keep**
to put a line in **Reviewed**, or open the relevant editor to change it. **Review again** brings a
line back. A change to the underlying figures reopens that item the next time you view the card.
Closing the card leaves outstanding items open. Reopen it in Settings → Planning defaults or in
the plan’s Assumptions section.

**Your input** marks choices made in setup. **Default**, **Example** and **Estimate** identify
starting assumptions recorded when an item was created. **Changed** means the saved inputs
differ from the last recorded values. **Plan setting** means the original source is unknown,
including for older plans. Review status is a personal preference, separate from your plan and
its calculations. It follows your sign-in when connected. The browser keeps an offline copy.
New household items appear on plans using Current finances. A fixed starting snapshot keeps
its original figures.

**Item forms in Simple view.** In the plan editor, the form for an income, a spending item (including a one-off)
or a saving shows only what every item needs: its name, the amount and how often, the currency, and when it
starts and ends (a one-off shows when it happens; a saving shows the account it goes into and how much). Every
other setting, such as the owner, how it grows, tax, repeats, the employer contribution, limits and notes, is
under **More options** in the same form. When any of those settings differs from what a new item of that type
starts with, **More options** says how many ("2 settings changed"), and it opens by itself when a field inside it
needs fixing. Folding a setting away never changes it. Detailed view shows every field without the fold.

The forms on Current finances work the same way in Simple view. An account shows its name, type, owner, currency
and balance, and its contributions; the country, ISA type, provider, cost basis, contributions to date, how it
grows and pays out, and notes are under **More options**. A debt shows who owes it, its currency, balance,
interest and repayments; the lender's country, when payments start and what pays them, a write-off and notes are
folded. Property shows its details and mortgage; how its value changes, running costs, rent, selling and notes
are folded.

**Loan payments under Expenses.** The plan editor's Expenses section also lists the mortgage and loan payments
from Current finances (a property's loan, a credit card, a student loan and so on), below your expenses, with
when each one ends ("until 2045") or "does not pay it off" when the payment never clears the balance. You do not
enter them as expenses: the projection pays them from the property or debt itself. They are read-only here; the
arrow on each opens the property or debt on Current finances, where they are edited. The figure at the top counts
them ("$106,080 a year today, including $34,680 of loan payments"), using the plan's payment override if it has
one; an item the plan leaves out is shown but not counted. Amounts are in the loan's own currency and converted
with your exchange rates for the yearly figure. The timeline does not draw them.

**Income dates and source.** When you switch Starts or Ends to Age, the picker initially selects the
income owner if that is one person. You can still choose someone else. Set Source country separately
from Currency. The income form shows the entered amount in household currency at the plan-start rate.
Rates saved in Current finances apply to plans using live finances unless the plan overrides that pair
in Assumptions. A missing source-country tax line does not establish a tax exemption.

**UK pension withdrawals.** Under Access & withdrawals, check the rule and first eligible period.
The projection checks access at each period start. With the penalty off, the penalty age has no effect.
For a later lock, select From a date or milestone → Specific month. This replaces the age test, so check
the chosen date against your scheme. An eligible period only means the plan can draw if needed.

**Items in another currency.** An income, expense, account, property or debt in its own currency is shown in
that currency everywhere it is listed ("€9,000 /yr", "Taxable brokerage · £164,000"). The Income and Expenses
figures at the top convert each such item to your household currency with your exchange rates, the way the
projection does. An item whose currency has no exchange rate yet is left out of that figure, and the figure says
so ("€9,000 is not included: EUR has no exchange rate to USD"); add the rate on Current finances.

**The plan editor's chart and timeline.** At the top of **Edit plan**, a chart
shows what you have over time, and the timeline of your milestones, income, spending and saving sits right under
it on the same time axis: a bar that ends in 2035 lines up with 2035 on the chart. The chart stays pinned at the
top while you scroll through the sections below, so you can watch it as you edit. Point at the chart (or click it
and use the arrow keys) to pick a year: a line runs through the chart and the timeline and shows that year's ages
and what you have at the end of it. Milestones are marked on the chart line as well as in the timeline. **Next 15
years / Whole plan** sets how much time both show, and the arrow next to the chart's title folds it away; both
choices are saved with your sign-in.

In the timeline each row has one colour (income, spending, saving) and the item's name says which item it is. A
thicker bar is a larger yearly amount compared with the other items in its row. Anything that lasts a year or less,
and single payments, appear as labelled dots in the **One-offs** row. Identical items that follow each other (same
name and amount) are drawn as one bar; clicking it opens the part you clicked. Saving bars show their place in the
saving order (#1, #2, …) while the **Savings and transfers** section is open. When a plan has amounts in more
than one currency, every amount names its currency by its code (AED 5,000/mo, GBP 7,600/yr); amounts are never
converted on the timeline.

After an edit that changes the projection, the chart keeps the line from before your change as a dashed line and a
short note above it says what you changed (for example "Living expenses: $5,200/mo → $4,500/mo") and what moved:
when you can stop working, what is left at the end of the plan and the chance it lasts, each as before → after.
Only outcomes that changed are listed. The chance of success is worked out a moment after you stop editing, so it
appears last. **Undo** in the note takes the change back; the cross closes the note. The next edit replaces it.

**Percentages and saving.** Type percentages as you would say them: 30 for 30%. Fields that are a share of a
whole (a bond share, occupancy, the share of a home that is let) accept 0 to 100%; rates such as growth or
interest accept -100% to 1,000%. A value outside that range stays in the field with a red note under it saying
what is allowed, and is not used until you fix it. Everything else you change keeps saving as usual. While a field
needs fixing, the save label above the page says so ("Not saved: 1 field needs fixing"), and leaving or reloading
the page asks you to confirm first.

**Hiding amounts.** To share your screen with a partner or an adviser, stream, or post a screenshot without
showing what you have, press **⇧H** (or the eye in the top bar, or **Hide amounts** in Settings → Appearance).
Every amount then shows as the currency symbol and five dots ("£•••••"), whatever its size, so not even the
number of digits gives it away. Charts keep their shape but lose their money axis values. Percentages, ages,
years, dates and the chance of success stay visible. A money field shows its figure only while you are editing
it. An "Amounts hidden" badge stays in the top bar until you turn it off. The setting is for this device only.
Downloads (CSV tables, backups) always contain the real figures, because you asked for them; a printed or PDF
report is hidden if amounts are hidden when you print it. The relative shape of a chart still shows, for example
that net worth doubles or that spending falls at retirement.

**Default returns.** A new plan assumes shares return about 5% a year above inflation in total (price growth plus
1.5% dividends), and bonds about 2% above inflation. The plan audit treats about 5% as normal for shares and warns
above 7%. Change them under Assumptions; plans you already have keep the returns they were saved with.

**Chance of success.** One projection uses one fixed set of assumptions (say 5% a year). Reality varies, so
Glideworth also replays your plan many times with different market histories and counts how often **every year's
spending is fully funded**. "85% chance of success" means 85 of 100 replays never ran short. It is a measure
of how fragile the plan is, not a forecast. Glideworth can also say _when_ the failures happen, whether bad early
returns (sequence-of-returns risk) separate success from failure, and what the typical failure looks like.

## 2. A UK walkthrough

This follows the synthetic UK sample, "Sam": born June 1978, an easy-access savings account, a stocks and
shares ISA, a general investment account, a small crypto holding, a SIPP and a workplace pension; a £58,000
salary, a State Pension, living costs of £2,300 a month plus £4,000 a year of travel; retire at 60, plan to 92. Load it with `pnpm seed` (it appears as `hh-uk-sample`, plan `uk-plan-main`). You can click through the
same steps in the web app, or use the API/MCP calls shown.

1. **Check your finances** (Current finances). Account types matter: an ISA is tax-free, a SIPP is taxed as
   income when drawn (with a quarter tax-free), a GIA pays capital gains and dividend tax. Set realistic
   balances; update them whenever you like (Progress, **Update balances**, records a snapshot).
2. **Choose how taxes are calculated** (Edit plan → Taxes). The default is a single flat rate per kind of
   income, which is simple but crude. For UK rules choose **estimate** with country United Kingdom: income
   tax and National Insurance by band, the personal allowance and its taper, dividend and savings allowances,
   capital gains tax, ISA and pension allowances, and the State Pension.
3. **Choose the market history** (Chance of success, Settings, or Edit plan → Chance of success). The
   default is US history since 1928, adjusted so its average returns match your plan's assumptions (see the
   limits below). **UK since 1983** uses UK inflation, gilts and Bank Rate with
   US shares in sterling; it is short and more optimistic than long UK history. See the limits below.
4. **Read the deterministic result** (Results). It shows net worth year by year, the milestone dates, and any
   year money runs short. For Sam the plan is funded to the end; the first questions to ask are where the
   money comes from in your sixties (the Cash flow page) and how much tax is paid (Taxes).
5. **Check the chance of success** (Chance of success). Read the headline, then the _Failures_ and
   _Sequence of returns_ panels: they say when a failing trial runs short and whether early returns decide it.
   Via the API: `POST /plans/uk-plan-main/monte-carlo?wait=60`, then `GET /jobs/{id}/result`. Via MCP:
   `run_monte_carlo`.
6. **Ask "how much can I spend?"** (Insights). At a 90% target the solver says, in pounds a year, what you
   could spend instead of today's £31,600 (about £36,100 on the sample), and offers the change.
7. **Ask "can I retire earlier?"**. The earliest-retirement solver gives a month and an age (for Sam, about
   56 and a half at 85%). To explore it safely, make a **branch** ("Retire three years earlier"): the main plan
   is untouched, and **Compare plans** shows both side by side.
8. **Look for mistakes** (Insights, audit). The audit flags things like "nothing pays for care costs in your
   80s" or a very high early withdrawal rate, and offers a fix you can preview before applying.
9. **Save what you decide** as a new plan version or branch; undo is always one step back through the history.

### Importing balances and transactions from CSV

You can bring in a spreadsheet or an export from a bank or budgeting app instead of typing figures in. In the
web app, go to **Import**, open the **CSV files** tab and choose the file: it is read in your browser and nothing
is saved until you press **Apply import**. OFX, QFX and QIF files are refused there; export a CSV instead.
Through the API it is `POST /households/{id}/import/csv` (see
[API.md](API.md#csv-import-dry-run-first)); through MCP, `preview_csv_import` then `apply_csv_import`.

**Three kinds of file.** Pick the one that matches what the file holds:

- **Account balances** (`account-balances`). One row per account: a name and a balance, optionally a date and an
  account type. Rows are matched to your existing accounts and debts by name (case and punctuation are
  ignored); if a name appears more than once, the newest date wins. An account that does not exist yet is
  added (**Add accounts that do not exist yet**, `createMissing`), mapped to one you choose (`accountMap`), or
  skipped. A row whose type reads like a credit card, loan, mortgage or overdraft becomes a debt.
- **Net-worth history** (`progress-snapshots`). One row per date with a net worth, or with assets and
  liabilities (net worth is then assets minus liabilities). Columns for cash, taxable, tax-deferred, tax-free,
  crypto, debt and loans are kept as a breakdown. Each date becomes a progress snapshot. With `mode: "merge"`
  (the default) a snapshot on the same date as an existing one replaces it and the rest are kept; with
  `mode: "replace"` the whole history is replaced by the file.
- **Transactions → spending** (`transactions`). A bank or budgeting-app export with a date and an amount (one
  signed amount column, or separate money-out and money-in columns). It is summarised by category into yearly
  expenses, in today's money, added to the plan you choose; the plan's existing expenses are left alone, so
  importing the same file twice adds them twice. Transfers, card payments, income and savings categories are
  left out, and so is money coming in with no category. Money coming in with a category (a refund) is netted
  against that category. The yearly figure comes from the last 12 months (the default, scaled up when the file
  covers less), the latest full calendar year, or an average over all the data. You can leave out any other
  category too.

**Recognised exports.** When the headers match one of these, the columns (and, where the app needs it, the
date format and the sign of amounts) are set for you, and the preview names the preset it picked:

| Kind              | Preset                                      | id                         |
| ----------------- | ------------------------------------------- | -------------------------- |
| Transactions      | YNAB register export                        | `ynab-register`            |
| Transactions      | Monarch Money transactions                  | `monarch-transactions`     |
| Transactions      | Mint transactions                           | `mint-transactions`        |
| Transactions      | Copilot Money transactions                  | `copilot-transactions`     |
| Transactions      | Actual Budget transactions                  | `actual-budget`            |
| Transactions      | Lunch Money transactions                    | `lunch-money-transactions` |
| Transactions      | Monzo transactions                          | `monzo`                    |
| Transactions      | Starling Bank transactions                  | `starling`                 |
| Transactions      | UK bank statement (Debit / Credit columns)  | `uk-bank-debit-credit`     |
| Account balances  | Account balances (Date, Account, Balance)   | `generic-balances`         |
| Account balances  | Glideworth account balances                 | `glideworth-accounts`      |
| Net-worth history | Glideworth progress export                  | `glideworth-progress`      |
| Net-worth history | Generic net-worth tracker (Date, Net Worth) | `networth-tracker`         |

**Lunch Money and the sign of amounts.** Lunch Money does not document whether its CSV export shows money
spent as positive or negative, so Glideworth reads it from your file: spending categories are mostly
purchases, and income categories have the opposite sign. The preview says which way it read the amounts and
why. If the file does not settle it, the import stops until you choose **Money spent is** (`"outflow":
"negative"` or `"positive"` in the options). That choice also overrides any other preset. Rows whose category
or category group reads as income or a transfer are left out; the export has no income or "exclude from
totals" flag, so leave out any other such category yourself.

Any other file still works: the columns are found from the header names and, failing that, from the values.
You can also choose a preset yourself, or **No preset** (`"preset": "none"`).

**Preview before you apply.** Every import is a dry run first. The web app shows what would change (matched,
new and unmatched accounts with balances before and after, the snapshots, or the yearly spending per category)
along with any problems, row by row. Through the API, `dryRun` defaults to `true`: you get the same preview and
nothing is written. Send the same request with `"dryRun": false` to apply it; it is applied all at once or not
at all.

**Overriding a column.** If a column was picked wrongly or not found, choose the right one under **Column
mapping**, or pass `columns` in the options, mapping a field to the header text in your file. A column you name
always wins over the preset and the detection. For example, for a file with the headers
`Posted,Shop,Spent,Group`:

```json
{
  "kind": "transactions",
  "planId": "plan-main",
  "text": "Posted,Shop,Spent,Group\n2026-01-05,Corner Shop,-12.40,Groceries\n",
  "options": { "columns": { "date": "Posted", "amount": "Spent", "category": "Group" } }
}
```

The fields are `date`, `account`, `accountType` and `balance` for balances; `date`, `netWorth`, `assets`,
`liabilities`, `cash`, `taxable`, `taxDeferred`, `taxFree`, `crypto`, `debt` and `loans` for history; and
`date`, `amount`, `debit` (money out), `credit` (money in), `category`, `description`, `account` and `type` for
transactions.

**Dates and numbers.** Dates can be `2026-03-31`, `31/03/2026` (day first) or `03/31/2026` (month first). The
format is worked out from the values; when every date fits both orders (`03/04/2026`), it is read day first
unless the locale is US style (**Locale fallback** in the web app; `"locale": "en-US"` in the API, where a US
app's preset also sets it), and the preview says so. Set `dateFormat` (**Dates** in the web app) to override it.
Numbers can use a decimal point (`1,234.56`) or a decimal comma (`1.234,56`); set `decimalSeparator` (**Number
format**) if it is read wrongly. Currency symbols, thousands separators and negatives written as `(12.40)` are
understood. The file can be separated by commas, semicolons, tabs or `|`.

## 3. How results are calculated

### Time

- The engine steps **one calendar year at a time** (or a custom fiscal or rolling year). A plan that starts in
  November has a short first period of two months. Within a period, an event that starts in March counts for
  the months it is active, so the amounts are **prorated by month**.
- **Partial years are labelled.** Because the plan starts in the month your balances are dated and ends at
  its horizon, the first and last years usually cover fewer than 12 months, so their income, spending and
  taxes look low next to full years. Wherever one year's figures are shown (chart tooltips, the year table,
  the year drill-down, Cash flow and its Sankey) such a year says so, for example "2026 (Nov–Mar, 5 months)",
  and charts and tables mark it "2026*". The **Actual months / Annualised** switch shows a partial year's
  money moved scaled to a full year so it compares with the others. Balances, rates, totals over several
  years and CSV exports always use the actual months.
- **Cash flow and Taxes open on the first full year.** A plan that starts in November opens on the next
  year, not on two months of figures. The partial first year is still there: pick it on the year slider or
  with **Back to first year**, and it keeps its note saying it covers only those months.
- A plan runs to the last life-expectancy milestone (or the end you set), never more than 100 years.
- There is no monthly or daily mode: sequence effects inside a year (a crash in March and a recovery by
  December) are not seen.

### Cash flow inside a year

- Each period adds income, takes off tax and expenses, and the surplus goes down the **flows**; a shortfall is
  drawn from accounts in the **drawdown** order. Tax depends on the withdrawals and the withdrawals depend on
  the tax, so Glideworth repeats the calculation until the two agree to a fraction of a penny.
- Growth is applied to the **opening** balance. Money added or taken out during the year is credited with part
  of the year's return according to the **cash-flow timing** setting: `mid` (default) assumes flows happen
  mid-year and earn half a year's return, `start` a full year, `end` none. Different tools choose differently,
  which is one reason two planners give different answers for the same inputs.
- The first year's amounts equal what you entered; later years grow by inflation (or by the change you set).
  Amounts entered in today's money are inflated to the year they are paid.
- **Automatic property costs.** In Current finances, open the property to see yearly amounts and the
  percentages used. New properties start without these charges. Older plans may have editable examples. If your budget already includes an item, expand
  **Already in your budget?** and remove just that automatic cost. Review any plan overrides separately.
- **Money from a sale.** When a home or other asset is sold (on its sale date, or by **Sell if needed** to cover
  a shortfall), open that year in Results for the price, fees, loan payoff and net proceeds before tax.
  Proceeds may pay expenses before what is left goes to your accounts. That is not saving, so Results
  shows it as **Sale money saved**: its own column in the table, its own band in the cash-flow chart and its own
  figure in the year detail, which also says "… from selling Home went into the household's accounts".
  **Contributions** and **Saved** count only what was put away out of income. The cash-flow page's **Saved**
  tile says how much of it came from sales and windfalls.
- **Ages in sentences.** Ages worked out from a birth month are whole years, rounded down: someone 90 years and
  2 months old is "90". Ages you set in a plan or that a rule sets keep their months, in words: "retire at 55
  and 6 months", "penalty-free from 59 and 6 months". Money in sentences uses your household's own currency
  style, so a US plan says "$645,897", never "US$645,897", in the app, the API and the assistant tools alike.

### Tax years

- Glideworth's periods are calendar years unless the plan uses a fiscal year (new UK plans align to April, Australian
  plans to July and New Zealand plans to April by default). Where the periods are calendar years, the UK tax
  year runs 6 April to 5 April, so a period year _Y_ uses the tax year _Y/Y+1_, which overlaps nine of its
  twelve months. Thresholds that are frozen by law stay frozen for
  the stated years and are then indexed with inflation.
- Tax is computed per period from the jurisdictions you chose: US federal, state and local; the UK; Canada
  (federal and province); Australia; Germany; the Netherlands; France; Spain (state and region); Israel;
  Ireland; New Zealand; a single flat rate; or your own brackets. A new household in one of these countries
  starts on its own preset, currency, tax year, pension wrappers and state-pension age. Each applies its own allowances,
  credits and rules for the income, gains and dividends in that period.
- Tax can be paid in the same period (the simplest) or settled in the next one (more like real life: tax
  withheld during the year, balance paid after).
- Statutory limits come from the account's country regardless of tax mode, for every country above:
  contribution limits, pension access ages, home-sale exclusions and minimum distributions. Pension wrappers
  that cannot legally be drawn early (UK pensions, German bAV / Riester / Rürup, Dutch pensions, the French
  PER, Israeli and Irish pensions, KiwiSaver) stay locked until their access age unless you model an early
  withdrawal penalty. French PEA and assurance-vie income stays inside the wrapper and is taxed as part of the
  gain when you withdraw.

### Chance of success

- Each trial replays the plan with a different sequence of market returns, dividends and inflation, drawn from
  history (starting at a random year and continuing; or every start year once; or blocks of consecutive
  years) or from a statistical distribution. A trial succeeds if every year's spending was funded (you can
  choose stricter or looser definitions). Results are reproducible: the same seed gives the same answer, and
  by default Glideworth uses a fixed seed so "same plan, change one number" compares like with like.
- The settings say which market paths are used in one line: "Market paths: Historical, random start years
  (default)". The other methods (every start year once, block bootstrap, random returns from a normal
  distribution) are under **Advanced**, which is closed unless you open it, both on the Chance of success page
  and under Edit plan → Chance of success. A plan that already uses another method keeps it, and the
  line names it. The API and MCP offer every method as before.
- Only the market varies (and, if you switch it on, exchange rates: Chance of success → Settings →
  Exchange-rate risk, a yearly volatility per foreign currency, about 8–10% is typical). Your income,
  spending, tax rules and dates are the plan's, in every trial.
- A chance of success belongs to the plan **and** your Current finances as they were when it ran. After you
  change a balance, a person, an exchange rate or anything else in Current finances, the figure is marked
  "Out of date" (on the dashboard, Chance of success, Compare plans and Full report) and a fresh run starts in the
  background with the same trials and seed; it replaces the old figure when it finishes. A check-in's figure
  is marked the same way when your finances changed after the check-in.
- The **Historical data set** and **Returns** pickers stay in view. What the chosen history is, where it comes
  from (source and licence) and how the returns are used are under **About this data**, closed until you open
  it.
- The **Percentile fan** opens scaled to the typical outcome: its top is the highest of the 75th percentile,
  the median, the plan with fixed assumptions (and a trial you are inspecting), plus 15%, rounded up to a round
  number. The lightest band, the luckiest trials between the 75th and 95th percentile, can then run off the
  top. Tick **Show full range** to scale the chart to the 95th percentile instead. The tooltip always shows
  every percentile.

### Spending guardrails

Edit plan → Withdrawals → **Risk-based guardrails** cuts or raises flexible spending when the plan drifts
off track. Switching **Use guardrails** on works out, in the background, when that should happen: it runs the
chance of success for your plan and turns your guardrails (for example 70% and 95%) into two withdrawal
rates, shown on the card: "Spending is cut when withdrawals go above 8.1% of your investments in a year, and
raised when they fall below 3.2%." The rates are set around what your plan withdraws in the first year the
guardrails apply (usually retirement). Changing any guardrail setting works them out again; **Work out again**
does it after other changes to the plan. Until they are worked out, every page projects the plan without
adjusting spending and says so in a note.

### Reading the charts

- **Milestone flags** above the Results chart are labelled beside their flag. A label that would touch another
  moves up a line, a label near either edge goes on the side with room, and when you zoom the labels are laid
  out again for the years in view. The plan editor's timeline uses the same rules.
- The dashboard's **Projected net worth** chart has the same legend as Results, so every colour is named.
- **A year of capital gains from a property sale.** When a year's capital gains tax comes from selling a home
  or other property, the Taxes chart's tooltip for that year says so: either the sale was planned, or the
  property was sold to pay for spending once the savings ran out (its **Sell if needed** setting). In the US
  sample household this is the home, in the plan's last year.

### "This adds up"

Every year's drill-down ends with a reconciliation: money in equals money out, each account's opening balance
plus its flows and growth equals its closing balance, and last year's net worth plus the changes equals this
year's. In today's money the money moved during the year is valued at the prices when the year began and the
closing balances at the prices when it ended (as everywhere else in Glideworth), so an **Inflation** line shows the
buying power the year's money lost in between; every figure matches the one shown elsewhere.

### What is and is not modelled

Modelled: accounts by type with their tax rules; contribution limits; employer matches; pensions (defined
benefit and state), the UK State Pension with its triple lock; US Social Security estimates; required
minimum distributions; real assets with loans, rent, costs and sales; debts; milestones and their effects;
a partner's death (assets pass to the survivor, filing status changes); withdrawal rules (fixed percentage,
guardrails, VPW and others); flexible spending; Roth conversions and similar tax strategies; estate tax and
net legacy; fees; dividends.

Not modelled, or only roughly:

- Anything that happens **within** a year.
- **Inflation by category is optional**: healthcare, education, housing or your own categories can follow
  their own rate (and move with general inflation in chance-of-success runs); everything else follows one
  inflation path.
- **Currency risk is optional.** Accounts, property, debts and events can be in another currency, converted
  with your exchange-rate table and an assumed yearly drift. Exchange rates vary in chance-of-success runs only
  when you give a currency pair a volatility (and optionally a correlation between pairs); by default they
  follow the drift.
- **Randomised lifespan or care costs** in the Monte Carlo (you set a life expectancy; a care scenario is a
  what-if).
- **Law changes.** Rules are as stated for the tax years in the tables, plus the changes already legislated
  that the tables encode. Anything else is your assumption.
- Behaviour: panic selling, windfalls, a marriage or divorce you have not planned.
- Many local rules and edge cases (some US localities; the simplifications listed for each country in §4).
- Survivor pensions beyond what you enter (survivor benefits are **not** added automatically in a survivor
  what-if; the scenario says so).
- Investment fees beyond the percentage or amount you set; product charges you did not enter.

### Money in more than one country

Glideworth plans for a household that lives in one country, its location in Current finances, for the whole
plan. It does not model moving country. (A residency timeline, relocation milestones and a "stay or move"
comparison existed until 2026-11-19; they were removed because there was no evidence anyone needed them. Plans saved with them
open with the moves dropped, at the household's location.) What can be abroad is your money. Two things drive
it:

1. **Where each thing is.** Every account, property, debt and income has a country. It defaults to your
   household's country (or the account type's: an ISA is British). Set the country when you hold something
   abroad (a UK pension while you live in Spain, a let flat in Manchester while you live in Dubai, a US brokerage
   account).
2. **Which country may tax what.** The country you live in taxes your worldwide income. A country where something
   is may also tax it under its rules for non-residents (rent and property gains almost everywhere; UK pensions
   unless a treaty says otherwise). Glideworth's treaty table says who keeps the right to tax each kind of income, and
   your country gives a credit for tax already paid elsewhere, so the same income is not taxed twice.
   US citizens and green-card holders living outside the US also pay US tax, after the foreign earned income
   exclusion and a credit for foreign tax. The tax results show every line by country and by reason (residence,
   source, citizenship, relief), and each rule has a "how this is taxed and why" explanation with its official
   source.

What else applies to things held abroad:

- **Wrappers.** A foreign wrapper keeps its own country's shelter there, but you cannot pay into an ISA, a LISA,
  a UK pension, a Canadian TFSA, RRSP, FHSA or LIRA while you live in another country, so Glideworth stops those
  contributions. (The UK allows relief on up to £3,600 a year into a pension for five tax years after leaving;
  Glideworth does not know when you left, so it does not model this.) The country you live in may not recognise
  a foreign tax-free account at all: by default Glideworth taxes the growth when you take money out.
- **Rules that follow the account.** Contribution limits and access ages come from the account's country, so a
  UK pension keeps its UK minimum pension age. Main-home relief follows the home's country.
- **Exchange rates.** Taxes in each country are worked out in its currency with your exchange-rate table, so add a
  rate for every currency involved (the audit lists missing ones). When you set an account, property, debt,
  income, expense or event to a currency that has no rate yet, its form asks for one right there ("1 EUR = …
  USD", **Save rate**). Until a rate exists, the analysis pages say which currency needs one, with an **Add the
  rate** button that opens Exchange rates in Current finances.
- **Changing an item's currency.** When you change the currency of an account, property, debt, income or
  expense that already has amounts, the form asks what you meant. **Convert to …** converts every amount at
  today's rate from your exchange rates, and shows the rate and an example first ("£500,000 becomes AED
  2,450,000 at 1 GBP = 4.9 AED"); use it when the money moved or you want to see it in another currency.
  **Keep the numbers as typed** only changes the label; use it when you entered them in the wrong currency. With
  no rate between the two currencies the form asks for one before it can convert. Converting covers the
  balance, cost basis, a property's value, purchase price, past valuations, loan and running costs and rent, a
  debt's payments, and an income or expense's amount, cap and scheduled amounts. Amounts that are always in
  your household currency stay as they are: a specific assessed value for property tax, a fixed yearly account
  fee and a custom SEPP amount. A new item with no amounts yet just switches.

The **United Arab Emirates** is supported in full: no income, capital gains, dividend, interest, wealth or
inheritance tax for individuals; the end-of-service gratuity on a salary (21 days of basic pay a year for five
years, 30 after, capped at two years); DEWS and the federal savings scheme as accounts; GPSSA pensions for UAE
nationals at a basic level; the dirham's US-dollar peg pre-filled. Corporate Tax on a business or freelance
licence above AED 1 million of turnover, and VAT, are out of scope.

Where to find it in the app:

- **Current finances → About you**: "Tax residence" is where you live, for the whole plan. Per person,
  "Citizenship" (collapsed until you use it): citizenships and a US green card.
- **Accounts, property, debts and income** each have a **Country** field. When it implies another currency
  Glideworth offers to switch (and asks for an exchange rate if it has none). A property's value, purchase price,
  loan balance and payment, running costs and rent are all in the property's currency, and every field in its form
  shows that currency; a specific assessed value for property tax is the one exception, in your household currency.
  Property abroad also takes the month you
  bought it and past valuations (the UK taxes non-residents only on the gain since April 2015 for homes when you
  give that value). A salary in the UAE can carry the **end-of-service gratuity** (service start, basic-wage
  share). A pension can be marked as a government pension.
- **Edit plan → Taxes**: with tax estimation on and something abroad, a switch turns the cross-border rules on
  or off.
- **Taxes**: for a plan with something abroad, what the estimate leaves out comes first, then tax by country and
  reason for the whole plan and the selected year, relief shown as its own negative column so you can see nothing
  is taxed twice, and **How this is taxed, and why** for any account, property or income in any year: the
  non-resident rule, the treaty article with its source, how the country you live in sees a foreign account, and
  warnings. The Results year drill-down shows the same table. Cross-border audit findings (Insights) link to the
  place to fix them.

A household that holds nothing abroad sees none of this except the country fields.

## 4. Limitations

- **Money abroad is an estimate of the tax mechanics, not of your status.** Glideworth does not apply any
  residence test (the UK statutory residence test, 183-day rules, tie-breakers): you are resident where your
  household's location says, for the whole plan, and moving country is not modelled. Treaty relief is assumed
  claimed. Only UK-UAE is implemented article by article; UK-US, UK-Australia,
  UK-Canada, UK-Spain, UK-France and US-Canada are basic; any other pair uses the credit method with a warning.
  Non-resident rules are detailed for the UK, basic for the US and the other countries (no withholding on
  interest or dividends, resident rates used for non-residents). US citizens abroad pay federal tax only (no
  state tax), with one foreign-tax-credit basket and no carry-forward.

- **UK history starts in 1983 and uses US shares in sterling.** The UK set (1983-2025) has UK inflation (ONS),
  Bank Rate and 10-year gilts (Bank of England), all openly licensed, but no openly licensed UK share history
  exists, so its shares are the US market converted to sterling. It is 43 years long, has no 1970s inflation or
  wartime years, and US shares beat UK shares over the period, so it is markedly more optimistic than long UK
  history. A plan longer than 43 years cannot use "every start year once" on it.
- **Every country defaults to US history 1928-2025, including the UK.** For UK plans that is a deliberate choice:
  US 1928-2025 is longer and includes the Depression and the 1970s, so it is less optimistic than the UK set.
  The reasoning, with numbers, is in `docs/design/uk-dataset-replacement.md`.
- **Outside the US, new plans adjust that history to your own assumptions.** US shares did better than most
  other markets over the last century, so replaying it as it happened would score a plan elsewhere against
  returns it does not assume. New plans for households outside the US keep the pattern of good and bad years
  (the crashes, the recoveries, the inflation of the 1970s) but lower (or raise) every year's growth in the same proportion, so that
  over the long run shares, bonds, cash and inflation grow at the plan's assumed yearly rates. The chance of success then says "Uses
  the ups and downs of US market history 1928-2025, adjusted so average returns match this plan's assumptions".
  US plans, and plans made before this change, use history as recorded. Switch with **Returns** in the
  chance-of-success settings: "Adjusted to this plan's returns" or "As recorded (unadjusted)".
- **Two older data sets were withdrawn.** UK 1871-2020 (Jordà-Schularick-Taylor, non-commercial licence) and US
  1871-2025 (Shiller, no explicit licence). Plans that used them now run on UK 1983-2025 and US 1928-2025
  respectively and show a notice saying so; results differ from before. Self-hosters can download the Shiller
  data for personal use (`packages/core/src/stochastic/data/scripts/fetch_shiller_local.py`); it is never part of
  the hosted service. Deterministic "historical" rate sequences now start no earlier than 1928.
- **Tax tables are for stated tax years and must be updated.** UK 2025/26 and 2026/27 with the announced
  2027/28 and 2029/30 changes; US federal, payroll and every state 2026 (plus the sunset variant of the 2017
  law); Canada 2026; Australia 2025-26 to 2027-28 (`packages/core/src/tax/data`). Rates, thresholds and allowances change
  every year, often at short notice: someone has to add the new year each spring, and results for later years
  index the last known thresholds with inflation, which will be wrong whenever the rules change.
- **The UK, US, Canadian and Australian estimates leave things out too**, each listed with its tax results
  (Taxes page and plan tax settings). The main ones:
  - _UK:_ no carry-forward of unused pension annual allowance; Class 1 employee and Class 4 NI only; one
    pair of CGT rates for all assets (no Business Asset Disposal Relief); no blind person's or married
    couple's allowance, trading or property allowance, Gift Aid band extension; student-loan interest ignored.
  - _US:_ itemised deductions are what you enter (the SALT cap is not applied for you); AMT adds back only
    the standard deduction; QBI is simplified; credits are the child tax credit and the ACA premium credit
    only (no EITC, education or care credits); states start from federal AGI with no state-specific
    additions or subtractions, and some state rows carry a noted approximation; local tax only for the
    cities in the table.
  - _Canada:_ no AMT; GIS is an amount you enter (no income test); provincial low-income reductions and the
    Quebec return's own amounts are not modelled.
  - _Australia:_ residents only; no SAPTO, HELP repayments or Medicare levy surcharge; Medicare levy uses
    single thresholds; no carry-forward concessional cap or transfer balance cap.
  - _Everywhere:_ gains are realised pro rata to cost basis and treated as long-term; losses are never
    realised, so there is no loss relief.
- **Germany, the Netherlands, France, Spain, Israel, Ireland and New Zealand are estimated at a basic
  level.** Tax years: Germany, Israel and Ireland 2026; the Netherlands 2026 and 2027; New Zealand 2026-27; France uses the
  2026 finance law (which taxes 2025 income, the latest enacted barème) with 2026 social rates; Spain uses
  the 2025 income-tax scales (the latest the tax agency has published) with 2026 social security. Each
  country's full list of simplifications is shown with its tax results; the main ones are:
  - _Germany:_ statutory health insurance at the average supplementary rate (no private insurance);
    no Kindergeld / child-allowance comparison; investments assumed to be equity funds (30% partial
    exemption, switchable) and no Vorabpauschale; Riester allowance not modelled; tax not rounded to
    whole euros; self-employed pay no social contributions.
  - _Netherlands:_ box 3 uses the 2026 and 2027 deemed returns (provisional savings and debt rates) without the
    actual-return counter-evidence route; savings, taxable investments (with investment property) and debts
    other than the main-home mortgage come from your accounts, pensions excluded; pension contributions are deducted without checking
    the jaarruimte; no mortgage-interest or own-home rules; box 2 only for income you tag as such.
  - _France:_ salaries are gross with employee pension contributions and CSG/CRDS (other contributions
    not modelled); pensions pay full-rate CSG; PEA and assurance-vie are assumed held 5 / 8 years
    (switchable), and their income is kept inside the wrapper automatically; the PER is available from 64
    (the 2023 reform's legal age; its 2025 suspension is not modelled); flat tax is 31.4% from 2026;
    no high-income contribution or IFI.
  - _Spain:_ only Madrid, Cataluña, Andalucía, Valencia and Galicia have their own scales (others use a scale equal
    to the state one); individual returns only; no regional minimums or deductions; wealth tax is off by
    default and ignores the main-home exemption and the large-fortunes solidarity tax.
  - _Israel:_ capital gains are taxed on the nominal gain (Israel taxes only the real, inflation-adjusted
    gain, so long-held assets are over-taxed); pensions are taxed in full because the partial exemption
    could not be confirmed from an official source; only the basic 2.25 credit points.
  - _Ireland:_ CGT averages 33% and 31% by days in 2026 (the rate fell on 7 October 2026) and is 31% from 2027; no exit tax on
    funds; no reduced USC rates for over-70s; the 25% tax-free retirement lump sum is not applied
    automatically (set a tax-free withdrawal share on the account to model it).
  - _New Zealand:_ no capital gains tax at all (no bright-line or FIF rules); dividends assumed fully
    imputed; no independent earner tax credit.
- **None of the presets has been checked against every official calculator.** They are tested against
  worked examples (`packages/core/test/tax-*.test.ts`, `golden-*.test.ts`); treat a figure as an estimate and
  check anything you will act on.
- **Past returns do not predict the future.** A plan that works in every historical replay can still fail, and
  one that fails in some can work. The chance of success is a stress test, not a probability of the future.
- **It is a model of you, not you.** Garbage in, garbage out: the audit catches common mistakes (counting
  housing twice, mixing today's and future money), not every one.
- **Self-hosted means you are responsible.** Back up the database (`pnpm backup`), keep the server up to date,
  and keep the port off the public internet unless you have set a passphrase, a setup token and TLS.
- **No advice.** Glideworth does not know your circumstances, your tax residence in detail or your risk
  tolerance. Talk to a regulated adviser before acting on a projection.
