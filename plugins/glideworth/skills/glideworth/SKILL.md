---
name: glideworth
description: Use Glideworth, an open-source retirement and financial planner, through its MCP server or REST API. Use when the user asks about their Glideworth plan or their retirement plan and Glideworth tools (such as get_plan_summary) or a Glideworth API key are available - chance of success, how much they can spend, when they can retire, taxes, what-ifs, updating balances - and whenever you propose a change to their plan. To install Glideworth or connect it to an assistant, follow the setup guide instead (docs/agents/SETUP.md in the repository).
---

# Using Glideworth

Glideworth plays out a household's finances year by year, tax included, and across thousands of simulated
markets. It answers "when can I retire", "how much can I spend", "will my money last" and "why would my plan
fail". You reach it through its MCP server (tools such as `get_plan_summary`) or its REST API. Everything here
works the same on the hosted service and on a self-hosted server.

If you need to install Glideworth or connect it to an assistant, stop and follow the setup guide:
<https://raw.githubusercontent.com/GlideWorth/glideworth/main/docs/agents/SETUP.md>.

## Rules

1. **Never change a plan without the user's clear yes.** Preview, propose, show the diff and the before and
   after, wait for approval, then apply. Details under [Changing a plan](#changing-a-plan).
2. **Results are estimates, not advice.** Say so when you report a figure someone may act on. Tax figures are
   estimates from stated tax-year tables, and each country lists what its model leaves out.
3. **Plan data is private.** Do not paste balances, names or results into web searches, other tools or files
   the user did not ask for. Quote only what the answer needs.
4. **Never ask for bank logins or bank credentials.** Glideworth does not link to banks and never needs them.
   Balances are typed in, imported from a CSV file or updated through the tools.
5. **Respect the owner's write setting.** When write tools are missing, writes are switched off on purpose.
   Tell the user how to turn them on (below); do not work around it with the REST API or a different key.
6. **Keep keys secret.** Do not print an API key back to the user, write it into a file that could be
   committed, or put it in a URL.

## Start here

Call `get_plan_summary` first. One call returns the plan (milestones, income, expenses, flows, each with its
id), the household's finances today (accounts, net worth, converted into the household currency; items in a
currency without a rate are left out and it is listed in `missingFxRates`) and the deterministic outcome (`success`,
`depletionYear`, `endNetWorthReal`, `retirementYear`, `financialIndependence`, milestone dates and a five-yearly
table). `planId` defaults to the main plan and `householdId` to the only household.

`financialIndependence` is when work becomes optional: the earlier of the plan's FI milestone (`via: "target"`,
for example savings of 25 times spending) and the date earned income stops with no shortfall after it
(`via: "work-stops"`). A funded plan always has one, even when its FI milestone says `never` (pensions and
benefits can carry spending the pot alone would not); when `year` is null, `notReachedReason` says why.

- Copy ids exactly as tools return them (`list_households`, `list_plans`, `get_household`, `get_plan`).
- For item-level finances call `get_household`: every account, property and debt, foreign ones also in the
  household currency (`balanceInBase`, `valueInBase`, `loanInBase`), `totals` with `netWorth` and the `fxRates`;
  `includeArchived: true` adds archived items.
- `planId is required here` with "0 plans exist" means the household has no plan yet. Ask the user to create
  one in the web app (or import one there) before you analyse anything. With several households or main plans,
  call `list_households` or `list_plans` and pass the id.
- For structured errors, follow the returned `hint`. A plain MCP invalid-parameter error can arrive before
  the tool runs. Check the advertised schema. After a conflict or uncertain write, reread the affected
  items before retrying. Stop if the requested change is already present.
- Check `get_plan` with `detail: "full"` for tax mode and year alignment before interpreting a projection.
  A location alone does not establish which tax model ran. Check currency and basis field by field.
  For today's money use `endNetWorthReal` and `lifetimeTaxesReal` even if year rows already use real amounts.

## Check income and pension assumptions

Separate each person’s accrued entitlement from a conditional maximum that requires future contributions.
Ask which amount to use for planning. A saved event is an assumption. Never derive an entitlement from
qualifying years alone or infer uprating or a freeze from residence. Keep the forecast’s date, currency,
frequency and price basis. State any conversion convention. Glideworth annualises weekly amounts with
52 weeks. Dividing that annual figure by 12 gives a monthly average, which can differ from a forecast
using calendar days.

- Check `change` even without `recurrence`. Read omitted growth settings from `eventDefaults`.
  With `growFromToday` on, growth starts at plan start.
  Off, it starts at the event start (or plan start if already active). A real amount still converts
  at the anchor’s prices. Avoid applying growth twice to a future quote.
- For a fixed future pension in its own currency, use nominal money, `change.kind="none"`, no
  triple lock and no deferral uplift. Check limits, shares and repeat scaling. The amount can
  still change in household currency or today’s money. Check plan FX overrides and the starting
  finances, including any snapshot, with `get_plan` and `detail="full"`.
- Check `uprating`. Triple lock replaces the change rule. Otherwise `benefitColaModifier` adds to
  `change.plus` only for inflation-linked state pensions. `countrySource` shows whether the paying
  country was set on the event or defaulted from the household. Automatic deferral can raise a
  later claim where modelled. For a policy delay with no bonus, move the start and explicitly set
  `deferral` to `{"kind":"none"}`. Compare voluntary deferral separately.
- Before quoting combined income, check enabled streams, owners, start and end months, the sale
  and rental settings, and the plan’s year alignment. Use `explain_year` with `detail="full"` to
  match inflows by `refId` in the transition and following years. Use the same period, currency
  and basis. Support can end before pensions start in the same year. Exclude sale proceeds,
  never sum non-overlapping monthly rates and never extrapolate a partial year as a full year.
  Report each person’s income separately from the saved household baseline, temporary scenario
  outcome and its delta. A preview saves nothing.

## Compare and present

Use `preview_scenarios` for up to ten named alternatives. Each item in `scenarios` has a distinct `name` and
an `ops` array applied independently to the original plan. Read FI and retirement by milestone ID and check
the criteria. Total net worth includes home equity. The FI result can also come from funded years after work stops. A year-only result has no precise month or age. Metric triggers and cash minima use annual period ends.
The cash window starts at plan start and defaults to five years. Quote the dates in `cashWindow`.
`minimumPeriodEndCash` includes restricted cash and only samples period ends within that window.

For `preview_scenarios` and `preview_changes`, report the saved household baseline, unsaved alternative
and difference separately. Quote `endingMonth`, household `currency` and `basis`. `endingCashReal` includes
restricted balances. `endingWithdrawableCashReal` counts only open cash accounts whose rules permit
withdrawals that period. `endingLiquidNetWorthReal` can include investments and subtract debts.
`endNetWorthReal` also reflects property equity. Check `endingRealAssets` by ID and `owned` before
saying a house was kept. Removing a planned sale can still allow automatic liquidation. `lastSale`
gives the reason and annual period bounds, never an exact sale date. A recurring purchase can follow
a sale. An absent asset or an unowned future purchase alone does not establish a sale.

Annual funding pools the year's income and expenses. A late sale or pension can mask an earlier
unpaid bill. Never promise that cash lasts each month from an annual result. Cash includes restricted
accounts. Check withdrawal rules before calling a balance spendable. An asset sale transfers value
to cash, so never add its proceeds again as income. For Monte Carlo, report the share reaching
the milestone alongside timing percentiles, which cover only trials reaching it.

Answer in chat by default. A number, explanation, progress update or confirmation rarely needs a widget.
In MCP Apps hosts, use `display_result` at most once when the user wants a visual or can learn something
by exploring it. For example, show a spending trajectory to explain when funds run short, or let the user
adjust a retirement date. Give the main takeaway in text so the answer works without the widget.

Keep searches, previews and polling quiet. For Monte Carlo and solver jobs, wait for `get_job` to succeed,
then use `{"source":"get_job","arguments":{"jobId":"..."}}` if a visual helps. For an adjustable what-if,
use `preview_changes` with its plan ID, template and parameters. Deterministic views recalculate the
current plan. Leave widgetData unset.

Keep approvals in the conversation. Summarise the changes and outcomes for all affected plans together,
ask what to apply and wait. A user who selects “Review changes” inside a widget can decide there. If
they already acted, check `get_change_set` and report the result without repeating the action.

## Units

| What        | How it is written                                                                            |
| ----------- | -------------------------------------------------------------------------------------------- |
| Money       | Major units such as `1234.56`. Use the event currency when set, otherwise household currency |
| Rates       | Fractions: `0.07` is 7% a year                                                               |
| Basis       | `real` is today's money, `nominal` is future money. Outputs are in today's money by default  |
| Frequencies | "20k a month" is `20000` with frequency `monthly`                                            |
| Dates       | Months are `YYYY-MM` (`2027-01`; "in 2027" is `2027-01`); only snapshot dates take a day     |

Report money in today's money unless the user asks otherwise, and say so.

Three headline figures have one meaning everywhere (the web app, `simulate_plan` series, `explain_year`):

- **Spending** (`spending`): what the household paid for living costs that year, with loan and debt payments in
  full (principal and interest). Not taxes, money saved, or asset purchases. `expenses` is wider: every
  outgoing, purchases included.
- **Withdrawal rate** (`withdrawalRate`): money taken out of invested savings (every non-cash account) in the year
  divided by their balance at the start of it. The home never counts.
- **Savings rate** (`savingsRate`): money saved out of take-home pay (income after tax) divided by take-home pay.
  Sale proceeds, inheritances and windfalls are left out. `contributions` is gross: everything paid into
  accounts, sale proceeds included.

## Which tool answers which question

| The user asks                                                                   | Call                                                                                                                                                    |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Summarise my finances and plan"                                                | `get_plan_summary`; `get_household` for every account, property and debt                                                                                |
| "What is my chance of success? Why does it fail?"                               | `run_monte_carlo` (read `headline`, the success criterion and `failureAnalysis`)                                                                        |
| "How much can I spend?"                                                         | `solve` with `kind: max-spending` and a `targetSuccessRate` such as `0.9`                                                                               |
| "When can I retire?"                                                            | `solve` with `kind: earliest-retirement`                                                                                                                |
| "How much do I need to save?"                                                   | `solve` with `kind: required-savings` or `required-portfolio`                                                                                           |
| "What withdrawal rate is safe?"                                                 | `solve` with `kind: safe-withdrawal-rate`; `guardrails` with `method: risk` or `guyton-klinger`                                                         |
| "What if I retire three years earlier?"                                         | `preview_changes` with template `early-retirement`. Compare the returned before and after directly.                                                     |
| "What if markets crash the year I retire?"                                      | `list_whatif_templates`, then `preview_changes` with the template                                                                                       |
| "What if one of us dies early?"                                                 | `survivor_scenarios`                                                                                                                                    |
| "Where did the money go in 2041?"                                               | `explain_year`; a range with `explain_year` and `fromYear`/`toYear`                                                                                     |
| "Why did the plan end up here?"                                                 | `explain_projection`; `sensitivity` for the assumptions that matter most                                                                                |
| "What is wrong with my assumptions?"                                            | `audit_plan`; preview a finding's fix with `preview_changes`                                                                                            |
| "How much tax will I pay? How do I pay less?"                                   | `tax_report` (`view: breakdown` or `by-rate`), `optimise_tax_strategy`, `strategy_matrix`                                                               |
| "Should I convert to Roth? How much each year?"                                 | `plan_roth_conversions` (US; omit `targets` to let it choose), then `propose_change_set` with its `patch` if the user agrees                            |
| "How is my flat abroad taxed?"                                                  | `explain_item_taxation`, `tax_report` with `view: by-country`, `cross_border_rules`                                                                     |
| "Why do these two plans differ?"                                                | `compare_plans` (`attribute: true` sizes each edit; `outcomes: false` lists input differences only)                                                     |
| "What changed since my last check-in?"                                          | `what_changed_since_checkin`, `get_plan_health_history`, `list_notifications`                                                                           |
| "Why did my chance of success change?"                                          | `what_changed_since_checkin` with `byCause: true` (splits the movement by cause; read-only)                                                             |
| "Give me the year-by-year table"                                                | `export_table`; report data with `export_report`                                                                                                        |
| "Update my balances"                                                            | `get_household` for ids, then `update_account_balances` with all of them at once (a write tool)                                                         |
| "I opened an ISA / sold the car / my rate changed"                              | `preview_household_change`, then `apply_household_change` with its `householdVersion` (a write tool)                                                    |
| "Overpay the mortgage or invest? Which savings changes let me retire earliest?" | `optimise_plan` with the flows as levers (`toggle`, `scale`, `redirect`), then `preview_changes` with `best.ops`                                        |
| "Copy, rename, archive this plan; make it the main one"                         | `duplicate_plan`, `rename_plan`, `set_plan_archived`, `set_main_plan` (write tools); the main plan cannot be archived, so `set_main_plan` another first |
| "Import this CSV or spreadsheet"                                                | `preview_csv_import`, then `apply_csv_import`; balance history per account with `preview_balance_history_import`, then `apply_balance_history_import`   |
| "Which exchange rates does the plan use?"                                       | `get_household` (`fxRates`, each foreign row in the household currency, `totals.netWorth`); `set_fx_rate` changes one (a write tool)                    |
| "Share my results with my partner"                                              | `create_share_link` (a write tool): an expiring, read-only link                                                                                         |

The deterministic projection itself is `simulate_plan`. Monte Carlo uses a fixed default seed, so repeated
runs agree and are cached.

**Risk and timing.** Report the trial count, seed, method, dataset, adjustment and definition of success
when available. Interpret `failureAnalysis.firstFailureYears` using the success criterion. For `end-floor`,
the target is checked only at plan end. The engine groups misses by first depletion or, without depletion,
the final year. Only `all-funded` dates a spending gap. Leave unknown dates unspecified.
A year in `explain_year` describes the deterministic baseline. Never use it to
infer the cause of a failed trial. A successful fixed projection can coexist with failed market paths.

**Unsaved alternatives.** Read the preview at `result.preview ?? result`. Use `preview_scenarios` for
several temporary options. Use `compare_plans` only for saved IDs. Save a branch only when requested.

**Long jobs.** Monte Carlo, the solvers, `optimise_plan`, guardrails, tax strategy and sensitivity wait up to `wait` seconds
(default 30). If the result is not ready they return a `jobId`; call `get_job` with that id and `wait: 60`
(and `detail: "full"` if you want everything).
Use numeric seconds for `wait`. Check the job succeeded, matches the intended plan and household versions
and is current before quoting it. If `stale` is true, rerun on current inputs or label the result historical.
Fewer `trials` make a run faster and noisier.

**Output size.** Tools return compact JSON. Pass `detail: "full"` only when you need everything.

## Changing a plan

Plan edits are never overwrites. They are RFC 6902 operations, checked against the plan version they were
written for.

1. **Try it without storing anything:** `preview_changes` with the operations. It returns the readable
   changes and the outcome before and after.
2. **Propose it:** `propose_change_set` with the same operations and the `baseVersion` you read. Nothing is
   applied yet.
3. **Show the user** the readable changes and the before and after, in plain words and today's money, and ask
   whether to apply it. Wait for a clear yes.
4. **Apply only after that yes:** `apply_change_set`. If it answers `CHANGESET_CONFLICT`, the plan changed in
   the meantime: call `get_plan_summary` again, propose again and ask again. Use `discard_change_set` if the
   user says no.

**The same edit in several plans** ("add this refund to all my plans"): one proposal, so no plan is missed.
Call `propose_change_set` with `allPlans: true` (every active plan of the household) or `planIds`, and no
`planId` or `baseVersion`. It is all or nothing: if the operations fail on any plan, nothing is proposed and
the error lists each failing plan and why; leave those plans out with `planIds`, or fix the operations. The
answer has a `groupId`, the changes once and each plan's before and after; a branch that follows a plan in
the group takes the change from that plan (`inherited`). Show the user, then `apply_change_set` with the
`groupId`: every plan changes or none does. `discard_change_set` takes the `groupId` too.

```json
{
  "allPlans": true,
  "summary": "Deposit refund in January 2027",
  "ops": [
    {
      "op": "add",
      "path": "/income/-",
      "value": {
        "id": "inc-deposit-refund",
        "name": "Deposit refund",
        "type": "windfall",
        "owner": "joint",
        "amount": { "value": 3461.5, "basis": "nominal" },
        "frequency": "once",
        "range": { "start": { "kind": "date", "date": "2027-01" }, "end": { "kind": "never" } }
      }
    }
  ]
}
```

For a what-if the user wants to keep alongside the main plan, create a branch instead
(`create_branch`, with ops or with the template you previewed with `preview_changes`); the main plan is untouched. Undo
is a proposal too: `list_plan_versions`, then `propose_revert`.

Address list items by id, never by position:

```json
[{ "op": "replace", "path": "/expenses/[id=exp-living]/amount/value", "value": 5700 }]
```

An operation whose target does not exist is `PATCH_CONFLICT`; check ids with `get_plan`. The resource
`glideworth://docs/edit-paths` lists the common edits, ready to adapt.

Household data is different: `update_account_balances`, `record_progress_snapshot` and `apply_csv_import`
write directly, because they record what happened rather than assumptions. Read the figures back to the user
and get their confirmation before you call them. Other household edits (a new account, a property sold, a new
mortgage rate, a partner) go through `preview_household_change`, which stores nothing and lists each change
with the main plan before and after; after the user agrees, `apply_household_change` with the same operations
and the `householdVersion` the preview returned. Household operations are not RFC 6902: each is
`{"action": "add" | "update" | "remove", "kind": "account", ...}`, and `update` takes a merge patch of the
fields to change, such as `{"behaviour": {"growth": {"kind": "fixed", "rate": 0.045}}}` for a fixed 4.5% a
year on a savings account. To move an account, property or debt into another currency, use
`{"action": "convertCurrency", "kind": "account", "id": "<id>", "to": "AED"}`: it converts every amount held in
the item's currency at the household's FX rates (`set_fx_rate` first). An `update` of `currency` alone relabels
the item and leaves its amounts as they were; the result's `warnings` names them, and any plan settings to review.
Something a plan still uses cannot be removed: archive it (`update` with `{"archived": true}`) or change the plan
first.

Enter nominal account balances in the account’s own currency. Use `balance` from `get_household`, never
`balanceInBase`. Send `currency` with an account update or `currencies` keyed like `values` on a mapped
history row to check the units. Review any `history.currency.converted` warning before applying an import.
Totals use household currency. History uses the rate saved on the date, falling back to the household rate
when no quote was recorded. Each day has one snapshot. Explicit records take priority over automatic ones.

New plans use residence estimates where a preset is available. Flat mode applies across all taxable income,
including investment income and taxable gains, without residence or treaty rules. Check `audit_plan` and
use `includeAnnualTax: true` in `preview_changes` or `compare_plans` to see `annualTaxNominal` pairs of
year and tax in household currency.

When a `run_monte_carlo` result has `returnsAdjustment`, the run used US market history shifted to the plan's own
assumed returns (the default for new plans outside the US). Its `headline` already ends with the label; if you
quote the chance of success without the headline, quote `returnsAdjustment.label` with it.

`optimise_plan` only searches the levers you give it, with the deterministic projection (no Monte Carlo):
say so when you report its answer, and check the chance of success of the result with `run_monte_carlo` on a
branch before the user acts on it.

**Write tools are missing?** They exist only when writes are on and the key or connection has the `write`
scope. On a self-hosted server the owner sets `GLIDEWORTH_MCP_ALLOW_WRITES=true` and uses a key with `write`;
on the hosted service the workspace owner turns on "Allow AI assistants to make changes" under Settings, then
Workspace. The client must reconnect afterwards. Check the advertised tools. Plan previews can be available even when
`preview_household_change` is absent. If a required preview is unavailable, explain the limitation and stop.

## Reporting results

- Lead with the answer in one sentence, then the two or three numbers behind it.
- Name the plan, period, currency and money basis. State the target success rate where one applies.
- Quote the share of trials meeting `successDefinition` with the counts, seed and dataset. Only
  `all-funded` checks that spending was covered every year. Check the job's plan and household versions
  and `stale` flag before quoting a result. These are simulated outcomes, not a forecast.
- For a fixed cash receipt, check the nominal ledger across all repeats. A real amount anchored at
  each occurrence can rise even with zero annual growth. Never infer a cap from a name.
- If a tool is unavailable, refresh discovery and follow its replacement hint. Check the change set
  or household version after a timed-out write before considering a retry.
- For tax, check the actual jurisdictions in `tax_report`. State the model's limits. For cross-border
  treatment use `cross_border_rules` with `kind: "simplifications"` and the country code. Check
  `returnsAdjustment` before describing US historical paths for another market.
- Do not tell the user what they should do with their money. Show the trade-off and let them decide.

## REST API instead of MCP

Every MCP tool has a REST twin. Send `Authorization: Bearer <key>` to the same origin:

| Task                     | Request                                                                                                   |
| ------------------------ | --------------------------------------------------------------------------------------------------------- |
| Who am I, which scopes   | `GET /api/v1/me`                                                                                          |
| Households and plans     | `GET /api/v1/households`, `GET /api/v1/plans`, `GET /api/v1/plans/{id}`                                   |
| Deterministic projection | `POST /api/v1/plans/{id}/simulate`                                                                        |
| Chance of success        | `POST /api/v1/plans/{id}/monte-carlo?wait=60`, then `GET /api/v1/jobs/{id}/result`                        |
| What-if, storing nothing | `POST /api/v1/plans/{id}/preview`                                                                         |
| Propose, then apply      | `POST /api/v1/plans/{id}/change-sets`, then (after the user agrees) `POST /api/v1/change-sets/{id}/apply` |

The full list is the OpenAPI document at `/openapi.json` on the same origin (hosted:
<https://app.glideworth.com/openapi.json>). Send an `Idempotency-Key` header on writes so that a retry is
safe, and `If-Match` with the version you read on direct edits; see
<https://glideworth.com/docs/api-and-mcp/api-overview/>.

## More

- MCP setup for each client: <https://glideworth.com/docs/api-and-mcp/mcp-setup/>
- Every tool: <https://glideworth.com/docs/api-and-mcp/mcp-tools/>
- Worked examples: <https://glideworth.com/docs/api-and-mcp/mcp-examples/>
