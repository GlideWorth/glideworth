import { GlideworthDocument, Plan } from "@glideworth/core";
import { type McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { allows } from "../auth.js";
import { compactPlan, planViewContext } from "../views.js";
import type { McpContext } from "./server.js";

const GUIDE = [
  "HOUSEHOLD: get_household is every account, property and debt (foreign rows also in the base currency), totals with netWorth and the FX rates in one call (includeArchived=true for archived items).",
  'COMMON QUESTIONS: "chance of success / why does it fail" -> run_monte_carlo (failureAnalysis gives timing and patterns). Never attribute a failed trial to explain_year, which shows only the deterministic baseline; "how much can I spend" -> solve kind=max-spending; "retire N years earlier" -> preview_changes templateId=early-retirement for before/after, preview_scenarios for multiple unsaved options. Use compare_plans only for saved IDs. Create a branch only when requested; "problems with my assumptions" -> audit_plan (each finding may carry a suggested change you can preview with preview_changes); "update balances" -> update_account_balances; "I opened an account / sold the car / my mortgage rate changed" -> preview_household_change then apply_household_change; "overpay the mortgage or invest / which savings changes let me retire earliest" -> optimise_plan, then preview_changes with its ops.',
  "MULTI-CURRENCY: rates and converted totals come with get_household; change a rate with set_fx_rate (rate=null removes it); move an item into another currency with a convertCurrency operation in preview_household_change (it converts every amount); sync many balances at once, each in its own currency, with update_account_balances.",
  "INCOME: Match enabled streams by owner, month, currency and basis. Check explain_year with full detail in transition years. Never sum non-overlapping rates or extrapolate a partial year. Separate accrued pension, conditional maximum and chosen assumption. Check growFromToday, change, triple lock, benefitColaModifier and paying country. For a policy delay without a bonus set deferral.kind=none. Residence alone does not select uprating.",
  "CHECK-INS: what_changed_since_checkin (byCause=true: why a result moved, by cause), get_plan_health_history, list_notifications; create_share_link for read-only sharing.",
  "ANALYSE: simulate_plan (deterministic), run_monte_carlo (chance of success), explain_projection / explain_year (one year, or a range without year), audit_plan, sensitivity, compare_plans (attribute=true: the gap per edit; outcomes=false: inputs only), solve (kind: max spending, earliest retirement, required savings / portfolio, safe withdrawal rate, goal-seek), optimise_plan (which flow levers best meet a goal), guardrails (method risk / guyton-klinger), optimise_tax_strategy, strategy_matrix, tax_report (view breakdown / by-rate), plan_roth_conversions (US: a conversion amount per year with the reason).",
  "PREVIEW RESULTS: Quote the saved household baseline, unsaved scenario and delta separately. Use endingMonth, currency and basis. Cash includes restricted accounts. Use endingWithdrawableCashReal for accessible cash under period rules. Check endingRealAssets for actual ownership and sale periods, including automatic liquidation.",
  "WHAT-IF: list_whatif_templates -> preview_changes with templateId and params (nothing stored). Only if asked to save, use create_branch with the same inputs; survivor_scenarios for couples.",
  "ASSETS ABROAD: the household lives in one country for the whole plan; accounts, property and income in another country are taxed there as a non-resident, with treaty relief at home. tax_report view=by-country (rows by country and basis), explain_item_taxation (how one item is taxed and why), cross_border_rules (non-resident rules, treaties, wrapper recognition).",
  "DATA: export_table / export_report for tables and report data; preview_csv_import (dry run) before apply_csv_import; balance history per account (a spreadsheet of dates x accounts): preview_balance_history_import before apply_balance_history_import.",
  "EDITS: plan changes are never overwrites. Use preview_changes for what-ifs, then propose_change_set -> show the user the diff + before/after -> apply_change_set only after they agree. Same edit in all plans: propose_change_set allPlans=true (or planIds), then apply_change_set groupId. Edits are RFC 6902 ops; address list items by id: /income/[id=salary]/amount/value. Plans themselves: duplicate_plan, rename_plan, set_main_plan, set_plan_archived.",
  "Household data (balances, snapshots, CSV imports) is written directly by update_account_balances / record_progress_snapshot / apply_csv_import; other household edits (accounts, property, debts, people) by preview_household_change -> apply_household_change; plan edits always go through change sets or branches.",
  "Read-only unless the server enables writes; write tools are absent otherwise.",
  'Tools return compact JSON; pass detail="full" only when you need everything.',
  "Compare independent patches with preview_scenarios. Default to text. Use display_result at most once when a finished chart or adjustable comparison helps. Keep progress, approvals and confirmations in chat. Summarise multiple proposals together. If the user already acted in a widget, check get_change_set before any further action.",
].join("\n\n");

export const GLOSSARY = `# Glideworth glossary

- **Household**: the people (1-2), dependents, location and currency being planned for.
- **Dependent**: a child or other dependent in \`household.dependents\` (birth month, \`independentAtAge\`). They count for tax credits and the automatic ACA household size from birth until that age. Costs can follow their age: an expense with \`dependentId\` and \`{ "kind": "dependentAge", "dependentId", "age" }\` dates moves when their birth month changes.
- **Current finances**: starting balances. Accounts (balance, cost basis), real assets (value, loan) and debts.
- **Plan**: a scenario on top of the finances: milestones, income, expenses, flows, assumptions, tax and Monte Carlo settings. Plans have a numeric \`version\` that increases on every write.
- **Branch**: a plan that stores a patch over a parent and follows it (a what-if scenario).
- **Milestone**: a named point in time, resolved from ages/dates/metrics (e.g. "Retirement" at age 60). Events can start or end at a milestone.
- **Flow**: the ordered savings waterfall applied to each period's surplus (contributions, debt paydown, transfers). Index 0 has the highest priority.
- **Real vs nominal**: *real* = today's money (inflation removed); *nominal* = actual future currency. User-entered amounts carry a basis; engine results are nominal with a per-period \`priceIndex\`; compact tool outputs default to real.
- **Success rate**: share of trials meeting the selected success definition. All years funded uses annual totals. Later income or sale proceeds can mask an earlier monthly cash gap.
- **Sales** move value from an asset into cash. An asset-sale inflow is excluded from recurring income. Do not add it again.
- **Shortfall**: expenses the plan could not fund in a period. Any shortfall means the deterministic plan failed that year.
- **Change set**: a proposed list of edits (RFC 6902 patch ops) with a diff and before/after preview. Apply only after the user agrees.
- **Progress snapshot**: recorded actuals (net worth etc.) at a date, to compare against the plan.
`;

export const UNITS = `# Units and conventions

- Money: major units (1234.56). Use the event currency when set, otherwise the household currency. Projections convert to the household currency.
- Rates: decimal fractions per year (0.07 = 7%).
- Amount: \`{ value, basis: "real" | "nominal" }\` plus a frequency (once, weekly, biweekly, semimonthly, monthly, quarterly, semiannually, yearly). "$20k/month" is value 20000 with frequency "monthly", NOT yearly.
- Months: "YYYY-MM". Dates: "YYYY-MM-DD".
- Ages may be fractional (59.5).
- Patch paths address list items by id: \`/income/[id=salary-1]/amount/value\` (indexes are fragile).
`;

export const CHANGE_SET_WORKFLOW = `# Editing plans safely

1. Read: get_plan_summary(planId). Note \`version\` and the ids of the items to change.
2. What-if (optional): preview_changes(planId, ops) shows the diff and before/after outcome without storing anything.
3. Propose: propose_change_set(planId, ops, summary, rationale). Returns a readable diff and before/after.
4. Show the user the changes and outcome. Ask before applying.
5. Apply: apply_change_set(changeSetId). If the plan changed meanwhile you get CHANGESET_CONFLICT: re-read and propose again.
6. Undo: list_plan_versions then propose_revert(planId, version), then apply it.

The same edit in several plans (a one-time income for every plan): propose_change_set(allPlans: true, ops, summary), or planIds: [...] for some of them. One change set per plan, sharing a groupId; if the ops fail on any plan nothing is proposed and the error names each failing plan. Show the user, then apply_change_set(groupId): every plan or none. discard_change_set(groupId) drops them.

Explore with preview_changes. Save with create_branch only after approval.
`;

export const EDIT_PATHS = `# Common plan edits (RFC 6902 ops; ids come from get_plan)

- Change an expense amount: { "op": "replace", "path": "/expenses/[id=EXPENSE]/amount/value", "value": 2500 }  (keep the item's own frequency: a monthly expense is a monthly number)
- Change an income amount: { "op": "replace", "path": "/income/[id=INCOME]/amount/value", "value": 95000 }
- Stop/start an item: { "op": "replace", "path": "/expenses/[id=EXPENSE]/enabled", "value": false }
- Move retirement: { "op": "replace", "path": "/milestones/[id=MILESTONE]/criteria/0/age", "value": 58 } (or preview_changes with templateId early-retirement)
- Add an expense: { "op": "add", "path": "/expenses/-", "value": { "id": "exp-care", "type": "healthcare", "name": "Care", "owner": "joint", "amount": { "value": 5000, "basis": "real" }, "frequency": "yearly", "range": { "start": { "kind": "age", "personId": "PERSON", "age": 80, "offsetMonths": 0 }, "end": { "kind": "planEnd", "offsetMonths": 0 } }, "change": { "kind": "inflation", "plus": 0.02 }, "spendingType": "essential" } }
- Add a child's cost by age (no amount is assumed: use the user's figure): { "op": "add", "path": "/expenses/-", "value": { "id": "exp-robin-college", "type": "education", "name": "Robin's college", "owner": "joint", "dependentId": "DEPENDENT", "amount": { "value": USER_AMOUNT, "basis": "real" }, "frequency": "yearly", "range": { "start": { "kind": "dependentAge", "dependentId": "DEPENDENT", "age": 18, "offsetMonths": 0 }, "end": { "kind": "dependentAge", "dependentId": "DEPENDENT", "age": 22, "offsetMonths": 0 } } } }  (end is exclusive: the cost stops on the 22nd birthday)
- ACA household size: { "op": "replace", "path": "/expenses/[id=EXPENSE]/healthcare/householdSize", "value": "auto" } follows the tax household each year (adults on the return + dependents still dependent); a number fixes it for every year. explain_year states the size used.
- Add a one-time income in a month: { "op": "add", "path": "/income/-", "value": { "id": "inc-gift", "name": "Gift", "type": "windfall", "owner": "joint", "amount": { "value": 10000, "basis": "nominal" }, "frequency": "once", "range": { "start": { "kind": "date", "date": "2027-01" }, "end": { "kind": "never" } } } }  (a month is "YYYY-MM", never a day; "in 2027" is "2027-01")
- Fixed growth for one account in this plan: { "op": "add", "path": "/accountSettings/ACCOUNT", "value": { "growth": { "kind": "fixed", "rate": 0.045 } } }  (replaces the plan's other overrides for that account; for every plan, set it on the account with preview_household_change)
- Change an assumption: { "op": "replace", "path": "/assumptions/stockReturn", "value": { "kind": "fixed", "rate": 0.05 } }
- Monte Carlo settings: { "op": "replace", "path": "/monteCarlo/trials", "value": 2000 }

Do not guess other paths: read glideworth://plans/{planId} for the exact shape, or glideworth://schema/plan (large, about 100 KB) for the full schema. A wrong path is PATCH_CONFLICT and changes nothing.
`;

/** Resource URI scheme. */
export const RESOURCE_SCHEME = "glideworth://";
/**
 * The scheme before the rename. A client may have stored such URIs, so `cairn://<path>` still reads the same
 * resource as `glideworth://<path>`; it is not listed.
 */
export const LEGACY_RESOURCE_SCHEME = "cairn://";

type Contents = { body: string; mimeType: string };

export function registerResources(server: McpServer, ctx: McpContext): void {
  const { services } = ctx;
  const text = (uri: string, { body, mimeType }: Contents) => ({
    contents: [{ uri, mimeType, text: body }],
  });
  const schemaOf = (schema: z.ZodType): Contents => {
    let json: unknown;
    try {
      json = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" });
    } catch (err) {
      json = { error: `schema generation failed: ${err instanceof Error ? err.message : "error"}` };
    }
    return { body: JSON.stringify(json), mimeType: "application/schema+json" };
  };
  const markdown = (body: string): Contents => ({ body, mimeType: "text/markdown" });
  const json = (value: unknown): Contents => ({
    body: JSON.stringify(value),
    mimeType: "application/json",
  });

  /** Readers by path (the URI after the scheme), shared by the current and the pre-rename scheme. */
  const staticReaders: Record<string, () => Contents> = {
    "schema/document": () => schemaOf(GlideworthDocument),
    "schema/plan": () => schemaOf(Plan),
    "docs/guide": () => markdown(GUIDE),
    "docs/edit-paths": () => markdown(EDIT_PATHS),
    "docs/glossary": () => markdown(GLOSSARY),
    "docs/units": () => markdown(UNITS),
    "docs/change-sets": () => markdown(CHANGE_SET_WORKFLOW),
  };
  const readPlan = (planId: string) => json(services.plans.get(planId));
  const readPlanSummary = (planId: string) => {
    const plan = services.plans.get(planId);
    return json(compactPlan(plan, planViewContext(services.households.get(plan.householdId))));
  };
  const readHouseholdDocument = (householdId: string) =>
    json(services.households.getDocument(householdId));
  const canRead = allows(ctx.scopes, "read");

  server.registerResource(
    "document-schema",
    `${RESOURCE_SCHEME}schema/document`,
    {
      title: "GlideworthDocument JSON Schema",
      description:
        "JSON Schema of the full document (household, finances, plans, progress, settings). Very large (about 100 KB): only needed to author whole documents.",
      mimeType: "application/schema+json",
    },
    (uri) => text(uri.href, staticReaders["schema/document"]!()),
  );
  server.registerResource(
    "plan-schema",
    `${RESOURCE_SCHEME}schema/plan`,
    {
      title: "Plan JSON Schema",
      description:
        "JSON Schema of a single plan (large, about 100 KB: prefer glideworth://docs/edit-paths and get_plan).",
      mimeType: "application/schema+json",
    },
    (uri) => text(uri.href, staticReaders["schema/plan"]!()),
  );
  server.registerResource(
    "guide",
    `${RESOURCE_SCHEME}docs/guide`,
    { title: "Glideworth tool guide", mimeType: "text/markdown" },
    (uri) => text(uri.href, staticReaders["docs/guide"]!()),
  );
  server.registerResource(
    "edit-paths",
    `${RESOURCE_SCHEME}docs/edit-paths`,
    {
      title: "Common plan edits",
      description:
        "Ready-to-adapt JSON Patch ops for the edits people ask for most (small; read this before the big schemas).",
      mimeType: "text/markdown",
    },
    (uri) => text(uri.href, staticReaders["docs/edit-paths"]!()),
  );
  server.registerResource(
    "glossary",
    `${RESOURCE_SCHEME}docs/glossary`,
    { title: "Glossary", description: "Terms used by Glideworth.", mimeType: "text/markdown" },
    (uri) => text(uri.href, staticReaders["docs/glossary"]!()),
  );
  server.registerResource(
    "units",
    `${RESOURCE_SCHEME}docs/units`,
    {
      title: "Units and conventions",
      description: "Money, rates, bases, frequencies and patch addressing.",
      mimeType: "text/markdown",
    },
    (uri) => text(uri.href, staticReaders["docs/units"]!()),
  );
  server.registerResource(
    "change-set-workflow",
    `${RESOURCE_SCHEME}docs/change-sets`,
    {
      title: "Editing plans safely",
      description: "The propose / review / apply workflow.",
      mimeType: "text/markdown",
    },
    (uri) => text(uri.href, staticReaders["docs/change-sets"]!()),
  );

  if (canRead) {
    server.registerResource(
      "plan",
      new ResourceTemplate(`${RESOURCE_SCHEME}plans/{planId}`, {
        list: () => ({
          resources: services.plans.list().map((p) => ({
            uri: `${RESOURCE_SCHEME}plans/${p.id}`,
            name: `plan: ${p.name}`,
            description: `Plan document, version ${p.version}`,
            mimeType: "application/json",
          })),
        }),
      }),
      {
        title: "Plan document",
        description: "The full plan JSON (milestones, income, expenses, flows, assumptions, tax).",
        mimeType: "application/json",
      },
      (uri, vars) => text(uri.href, readPlan(String(vars.planId))),
    );
    server.registerResource(
      "plan-compact",
      new ResourceTemplate(`${RESOURCE_SCHEME}plans/{planId}/summary`, {
        list: () => ({
          resources: services.plans.list().map((p) => ({
            uri: `${RESOURCE_SCHEME}plans/${p.id}/summary`,
            name: `plan summary: ${p.name}`,
            mimeType: "application/json",
          })),
        }),
      }),
      {
        title: "Plan summary",
        description: "Compact plan: ids, amounts, date ranges.",
        mimeType: "application/json",
      },
      (uri, vars) => text(uri.href, readPlanSummary(String(vars.planId))),
    );
    server.registerResource(
      "household-document",
      new ResourceTemplate(`${RESOURCE_SCHEME}households/{householdId}/document`, {
        list: undefined,
      }),
      {
        title: "Household document",
        description: "The whole workspace as a GlideworthDocument (large).",
        mimeType: "application/json",
      },
      (uri, vars) => text(uri.href, readHouseholdDocument(String(vars.householdId))),
    );
  }

  // Pre-rename URIs (cairn://...): same resources, same access rules, not listed.
  const legacyRead = (path: string): Contents | null => {
    const fixed = staticReaders[path];
    if (fixed) return fixed();
    if (!canRead) return null;
    const segments = path.split("/").map((s) => decodeURIComponent(s));
    if (segments[0] === "plans" && segments.length === 2) return readPlan(segments[1]!);
    if (segments[0] === "plans" && segments.length === 3 && segments[2] === "summary")
      return readPlanSummary(segments[1]!);
    if (segments[0] === "households" && segments.length === 3 && segments[2] === "document")
      return readHouseholdDocument(segments[1]!);
    return null;
  };
  server.registerResource(
    "legacy-uri",
    new ResourceTemplate(`${LEGACY_RESOURCE_SCHEME}{+path}`, { list: undefined }),
    {
      title: "Pre-rename resource URIs (deprecated)",
      description: `${LEGACY_RESOURCE_SCHEME}<path> reads the same resource as ${RESOURCE_SCHEME}<path>.`,
    },
    (uri) => {
      const path = uri.href.slice(LEGACY_RESOURCE_SCHEME.length);
      const contents = legacyRead(path);
      if (!contents) throw new Error(`Resource ${uri.href} not found`);
      return text(uri.href, contents);
    },
  );
}
