/**
 * MCP server exposing Glideworth to AI agents. Same Services layer as REST (every tool has a REST twin).
 *
 * Safety model:
 *  - Read-only by default. Write tools register only when the server allows writes
 *    (GLIDEWORTH_MCP_ALLOW_WRITES=true) AND the caller's key has `write` scope.
 *  - Writes are change sets: propose (diff + before/after preview) -> apply. There is no
 *    whole-plan overwrite and no delete tool; "revert" is itself a proposal.
 *  - Outputs are compact JSON (no pretty-printing); heavy tools take `detail: 'summary' | 'full'`.
 */
import {
  type Actor,
  ENGINE_VERSION,
  financesPosition,
  type FinancesPosition,
  financialIndependence,
  fxRateTo,
  GoalSeekRequest,
  type MonteCarloResult,
  type ProjectionResult,
  PatchOp,
} from "@glideworth/core";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { allows, type Principal, type Scope } from "../auth.js";
import { ApiError, describeError } from "../errors.js";
import { summarise, widgetOf } from "../jobs/kinds.js";
import { findUnsafeInput } from "../security.js";
import {
  BalanceHistoryImportBody,
  type BalanceHistoryImportResult,
  HistoryParseOptions,
  HistoryRowBody,
} from "../services/history.js";
import { HouseholdChangeOp, householdActionError } from "../services/household-changes.js";
import type { JobView } from "../services/jobs.js";
import type { Services } from "../services.js";
import {
  compactAttribution,
  compactPlan,
  compactProjection,
  compactYearNarrative,
  type Detail,
  FUNDING_CHECK,
  outcomeOf,
  planViewContext,
  roundMoney,
} from "../views.js";
import { GlideworthMcpServer } from "./tool-errors.js";
import { registerPrompts } from "./prompts.js";
import { registerResources } from "./resources.js";
import {
  registerWidgetResource,
  type WidgetEnv,
  outcomeNumbers as numbers,
  tweakableParams,
  WithWidget,
  widgetBuilders,
  widgetMeta,
  widgetToolMeta,
  withWidget,
} from "./widgets.js";

export interface McpContext {
  services: Services;
  /** Opt in to the original automatic calculation and proposal templates. */
  automaticWidgets?: boolean;
  /** Scopes of the caller's key (stdio: derived from the allow-writes flag). */
  scopes: Scope[];
  /** Whether write tools may be registered (server flag && key scope). */
  canWrite: boolean;
  actor?: Actor;
  /** The authenticated caller (HTTP): writes are recorded in the audit log under this person. */
  principal?: Principal | undefined;
  /**
   * Public origin of the web app (GLIDEWORTH_PUBLIC_URL, or this server's origin when it serves the web app).
   * Chat widgets link into the app from it; null or absent = no links.
   */
  webUrl?: string | null | undefined;
}

export const SERVER_INSTRUCTIONS = [
  "START: get_plan_summary. MAJOR currency units, event currency overrides household. Rates are fractions. Real = today's money. Check basis and tax mode via get_plan.",
  "Use preview_scenarios or preview_changes for what-ifs. compare_plans needs saved IDs. For edits propose_change_set, show diff and outcomes, apply_change_set only after approval. For household edits preview_household_change before apply_household_change. Balance updates and imports write directly.",
  "Check get_job for success and staleness. run_monte_carlo failureAnalysis describes risk. explain_year is deterministic only. See glideworth://docs/guide.",
  "Use chat for answers and approvals. Use display_result once only if useful. Estimates only, not financial, tax or investment advice. Say so before action.",
].join("\n");

const DISPLAY_SOURCES = [
  "simulate_plan",
  "preview_changes",
  "compare_plans",
  "explain_year",
  "tax_report",
  "get_job",
] as const;

const asText = (value: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(value) }],
});
/** Currencies the totals leave out because no rate converts them (omitted when there are none). */
const missingRates = (p: FinancesPosition) =>
  p.unpriced.length ? { missingFxRates: p.unpriced.map((u) => u.currency) } : {};
/** What an agent should do next, by error code: errors that say how to recover get recovered from. */
const HINTS: Record<string, string> = {
  NOT_FOUND:
    "Ids must be copied exactly from the list_* tools (list_plans, list_households, get_household, get_plan). Call the matching list tool and retry.",
  VALIDATION:
    'Fix the field the message names and retry. Money is a plain number in major units; rates are fractions (0.045 = 4.5%); plan and account dates are months "YYYY-MM" (a year: "2027-01"); only snapshot dates take "YYYY-MM-DD".',
  VERSION_CONFLICT:
    "It changed since you read it. For a plan, call get_plan_summary for the current version and try again; for a household, run preview_household_change again for the current householdVersion.",
  CHANGESET_CONFLICT:
    "The plan changed after this proposal. When details.followsPlanId is set, the plan is a branch that took its parent's change: check get_plan before proposing again, so the edit is not made twice. Otherwise call get_plan_summary, then propose_change_set again against the new version (for a group: discard_change_set the groupId first). To edit several plans at once, propose once with planIds or allPlans.",
  CHANGESET_PLANS_FAILED:
    "Nothing was proposed. details.failures gives each failing plan and why: leave those out of planIds, or fix the ops, and propose again.",
  CHANGESET_NOT_PROPOSED:
    "Only proposed change sets can be applied or discarded. Call get_change_set to see its status.",
  PATCH_CONFLICT:
    "An op path does not exist or a test op failed. Read get_plan for item ids and address list items as /expenses/[id=<id>]/amount/value (never by index).",
  SCENARIO:
    "The plan or request is inconsistent (dangling id, unknown person, non-scalable flow). Read the message, check ids with get_plan, and retry.",
  JOB_NOT_FINISHED: "Call get_job with this jobId and wait=60.",
  NOT_IMPLEMENTED:
    "The plan uses an engine feature that is not available yet; details.feature names it. Remove that feature or skip this analysis.",
  RATE_LIMITED: "Slow down and retry after the delay in details.retryAfterSeconds.",
  ACCOUNT_READ_ONLY:
    "Read tools still work. Tell the user the workspace is read-only and that the workspace owner can change that in the Glideworth app; do not retry.",
  IMPORT_FAILED: "Run preview_csv_import first and fix the blocking issues it lists.",
  MAIN_PLAN:
    "The main plan cannot be archived. Ask the user which plan should be main, call set_main_plan on it, then archive this one.",
};
/**
 * A lapsed cloud workspace refuses jobs with ACCOUNT_READ_ONLY. The REST API adds the billing URL; an assistant
 * gets a neutral explanation instead, because the ChatGPT and Claude directories do not allow upgrade prompts or
 * subscription selling inside the chat (OpenAI plugin guidelines 5; Anthropic directory policy 4).
 */
const forAssistant = (e: ReturnType<typeof describeError>): ReturnType<typeof describeError> =>
  e.code === "ACCOUNT_READ_ONLY"
    ? {
        code: e.code,
        message:
          "this workspace is read-only in Glideworth, so it cannot start new analyses or change data here",
      }
    : e;
/** Patch ops from a tool argument; error paths start with the argument (`ops.0.op`), not a bare index. */
const parseOps = (ops: unknown, arg = "ops"): PatchOp[] => {
  const parsed = z.array(PatchOp).safeParse(ops);
  if (parsed.success) return parsed.data;
  throw new z.ZodError(parsed.error.issues.map((i) => ({ ...i, path: [arg, ...i.path] })));
};
/**
 * What an agent needs to write plan ops first time, shared by every tool that takes them. Each example is run
 * by apps/api/test/mcp-edit-examples.test.ts.
 */
export const PLAN_OPS_DESCRIPTION =
  'RFC 6902 ops; list items by id, never index. Months "YYYY-MM" (no day; a year = "2027-01"); money a plain number in major units; rates fractions (0.045 = 4.5%); amount basis "real" (today\'s money) or "nominal". Unknown fields are dropped. Change one field: {"op":"replace","path":"/income/[id=inc-avery-salary]/amount/value","value":95000}. One-time income in a month: {"op":"add","path":"/income/-","value":{"id":"inc-gift","name":"Gift","type":"windfall","owner":"joint","amount":{"value":10000,"basis":"nominal"},"frequency":"once","range":{"start":{"kind":"date","date":"2027-01"},"end":{"kind":"never"}}}}. Fixed growth for an account in this plan only (replaces its plan overrides): {"op":"add","path":"/accountSettings/acc-cash","value":{"growth":{"kind":"fixed","rate":0.045}}}.';
const asError = (err: unknown, validIds?: (message: string) => string[]) => {
  const e = forAssistant(describeError(err));
  const hint = HINTS[e.code];
  let ids: string[] | undefined;
  if (e.code === "NOT_FOUND" && validIds)
    try {
      ids = validIds(e.message);
    } catch {
      /* best effort */
    }
  return {
    isError: true as const,
    content: [
      {
        type: "text" as const,
        text: JSON.stringify({
          error: { ...e, ...(hint ? { hint } : {}), ...(ids?.length ? { validIds: ids } : {}) },
        }),
      },
    ],
  };
};

type Extra = {
  _meta?: { progressToken?: string | number };
  sendNotification: (n: never) => Promise<void>;
};

export function createMcpServer(ctx: McpContext): McpServer {
  const { services } = ctx;
  const actor: Actor = ctx.actor ?? { kind: "mcp", label: "mcp" };
  const server = new GlideworthMcpServer(
    { name: "glideworth", version: "1.1.0" },
    { instructions: SERVER_INSTRUCTIONS },
  );
  const canRead = allows(ctx.scopes, "read");
  const canSim = allows(ctx.scopes, "simulate");
  const widgetEnv: WidgetEnv = { services, canWrite: ctx.canWrite, webUrl: ctx.webUrl ?? null };

  const mainPlans = () => services.plans.list({ status: "active" }).filter((p) => p.isMain);
  /** `planId` omitted -> the main plan, when that is unambiguous (one household, or a single plan). */
  function defaultPlanId(): string {
    const mains = mainPlans();
    const all = services.plans.list({ status: "active" });
    const pick = mains.length === 1 ? mains[0] : all.length === 1 ? all[0] : undefined;
    if (pick) return pick.id;
    throw new ApiError(
      400,
      "VALIDATION",
      `planId is required here: ${all.length} plans exist${mains.length ? ` (main plans: ${mains.map((p) => p.id).join(", ")})` : ""}. Call list_plans and pass one id.`,
    );
  }
  function defaultHouseholdId(): string {
    const all = services.households.list();
    if (all.length === 1) return all[0]!.id;
    throw new ApiError(
      400,
      "VALIDATION",
      `householdId is required here: ${all.length} households exist (${all.map((h) => h.id).join(", ")}). Call list_households and pass one id.`,
    );
  }
  /** The ids that would have worked, for a NOT_FOUND on a plan or household (other kinds list nothing). */
  const validIds = (message: string) =>
    message.startsWith("plan '")
      ? services.plans.list({}).map((p) => p.id)
      : message.startsWith("household '")
        ? services.households.list().map((h) => h.id)
        : [];

  /** A friendlier version of the solver's "no scalable amount" failure: say which flows can be solved for. */
  function assertScalableFlow(planId: string, flowId: string): void {
    const plan = services.plans.get(planId);
    const scalable = plan.flows.filter(
      (f) =>
        (f.kind === "contribution" &&
          (f.method.kind === "amount" ||
            f.method.kind === "percentOfRemaining" ||
            f.method.kind === "percentOfIncome")) ||
        (f.kind === "debtPaydown" && f.method.kind === "amount"),
    );
    const flow = plan.flows.find((f) => f.id === flowId);
    if (!flow)
      throw new ApiError(404, "NOT_FOUND", `flow '${flowId}' not found in plan '${planId}'`, {
        flowIds: plan.flows.map((f) => f.id),
      });
    if (!scalable.some((f) => f.id === flowId))
      throw new ApiError(
        422,
        "SCENARIO",
        `flow '${flowId}' has no fixed amount or percentage to solve for (its method is '${"method" in flow ? (flow.method as { kind: string }).kind : flow.kind}'). Pick one of: ${scalable.map((f) => f.id).join(", ") || "(none in this plan)"}.`,
        { scalableFlowIds: scalable.map((f) => f.id) },
      );
  }
  /** Plans compared or diffed must belong to the same household (people and accounts must line up). */
  function assertSameHousehold(a: string, b: string): void {
    const pa = services.plans.get(a);
    const pb = services.plans.get(b);
    if (pa.householdId !== pb.householdId)
      throw new ApiError(
        422,
        "SCENARIO",
        `plans '${a}' and '${b}' belong to different households (${pa.householdId}, ${pb.householdId}); compare plans of one household, e.g. a plan and its branch.`,
      );
  }

  /** MCP tool annotations. `destructive` is true for anything that overwrites or removes existing state (the spec:
   *  false means "only additive updates"); `openWorld` for a tool whose effect reaches outside the workspace. */
  type Hint = {
    readOnly: boolean;
    idempotent?: boolean;
    destructive?: boolean;
    openWorld?: boolean;
    /** Record each call in the audit log (default: every tool that is not read-only). */
    audit?: boolean;
  };
  /**
   * Tools that start a calculation (Monte Carlo, solvers, sensitivity, Roth conversions, optimise_plan...). Each
   * call stores a job record and counts against the job quota, so they are NOT read-only: OpenAI's tool scan
   * flagged them as "marked readOnlyHint: true, but its behavior appears to have a user-visible side effect"
   * (twice, Nov 2026: #150 fixed it, #167 reverted it, optimise_plan was flagged again). Do not set this back to
   * read-only. They change no plan or household data and repeat the same result, so they are idempotent and not
   * destructive, and they stay out of the audit log, which records changes to data. Scopes, not this hint, decide
   * who may call them: a read-and-simulate key still can.
   */
  const CALCULATION: Hint = { readOnly: false, idempotent: true, audit: false };
  // Only explicitly allowed, registered read handlers can be replayed. Jobs are looked up by ID.
  const views = new Map<string, (input: Record<string, unknown>, extra: Extra) => unknown>();
  function tool<S extends z.ZodRawShape>(
    name: string,
    cfg: { title: string; description: string; input: S; hint: Hint },
    handler: (args: z.infer<z.ZodObject<S>>, extra: Extra) => unknown | Promise<unknown>,
  ) {
    // Hosts choose a template from tools/list before they know the result. Keep chat edits
    // template-free even when the same tool can advance an already open widget.
    const automatic = ctx.automaticWidgets === true || name === "display_result";
    const meta = widgetToolMeta(name, automatic);
    const inView = ["get_job", "preview_changes", "explain_year", "propose_change_set"].includes(
      name,
    );
    if (
      (cfg.hint.readOnly || name === "compare_plans") &&
      DISPLAY_SOURCES.some((source) => source === name)
    ) {
      views.set(name, (input, extra) => {
        // Attribution can start a quota-consuming job. Only the side-by-side comparison is a view.
        if (name === "compare_plans" && (input.attribute || input.outcomes === false))
          throw new ApiError(
            400,
            "VALIDATION",
            "Display a comparison with outcomes and no attribution.",
          );
        const args = z.strictObject(cfg.input).parse(input);
        if (cfg.input.planId === planId && !("planId" in args && args.planId !== undefined))
          Object.assign(args, { planId: defaultPlanId() });
        return handler(args, extra);
      });
    }
    server.registerTool(
      name,
      {
        title: cfg.title,
        description: cfg.description,
        inputSchema: inView
          ? {
              ...cfg.input,
              widgetData: z.boolean().optional().describe("Open widgets only."),
            }
          : cfg.input,
        annotations: {
          // Claude's directory reads the title from the annotations; other clients read the top-level one.
          title: cfg.title,
          readOnlyHint: cfg.hint.readOnly,
          destructiveHint: cfg.hint.destructive ?? false,
          idempotentHint: cfg.hint.idempotent ?? cfg.hint.readOnly,
          openWorldHint: cfg.hint.openWorld ?? false,
        },
        ...(meta ? { _meta: meta } : {}),
      },
      (async (args: z.infer<z.ZodObject<S>>, extra: Extra) => {
        try {
          const a = args as Record<string, unknown>;
          const unsafe = findUnsafeInput(a);
          if (unsafe)
            throw new ApiError(
              400,
              "VALIDATION",
              `forbidden key or path segment at ${unsafe} (__proto__, constructor, prototype)`,
            );
          if ("planId" in cfg.input && cfg.input.planId === planId && a.planId === undefined)
            a.planId = defaultPlanId();
          if (
            "householdId" in cfg.input &&
            cfg.input.householdId === householdId &&
            a.householdId === undefined
          )
            a.householdId = defaultHouseholdId();
          const includeWidget = automatic || (inView && a.widgetData === true);
          if (inView) delete a.widgetData;
          const out = await handler(args, extra);

          if (cfg.hint.audit ?? !cfg.hint.readOnly)
            services.audit.record({
              userId: ctx.principal?.userId ?? null,
              userName: ctx.principal?.userName ?? null,
              via: ctx.principal?.via === "oauth" ? "oauth" : "mcp",
              credentialId: ctx.principal?.keyId ?? actor.id ?? null,
              action: `mcp:${name}`,
              resourceType: "planId" in a ? "plan" : "householdId" in a ? "household" : null,
              resourceId:
                (a.planId as string | undefined) ?? (a.householdId as string | undefined) ?? null,
              status: 200,
            });
          if (out instanceof WithWidget) {
            // The model reads the same text as without a widget; the payload rides in `_meta`.
            const payload = includeWidget ? widgetMeta(name, out) : undefined;
            return { ...asText(out.text), ...(payload ? { _meta: payload } : {}) };
          }
          return asText(out);
        } catch (err) {
          return asError(err, validIds);
        }
      }) as never,
    );
  }

  // Optional at runtime (the `tool` wrapper fills in the main plan); typed as required for the handlers.
  const planId = z
    .string()
    .optional()
    .describe("Default: the main plan (list_plans).") as unknown as z.ZodString;
  const householdId = z
    .string()
    .optional()
    .describe("Default: the only household (list_households).") as unknown as z.ZodString;

  // Balance-history import: one input shape for the preview and the apply tool.
  const historyInput = {
    householdId,
    mode: z
      .enum(["merge", "replace"])
      .default("merge")
      .describe(
        "merge: add and update values only. replace: also clear saved values of the imported keys that the import does not have between its first and last date.",
      ),
    text: z
      .string()
      .max(2_000_000)
      .optional()
      .describe(
        "CSV/TSV text or pasted spreadsheet cells: a Date column and one column per account (or dates across, or date/account/balance rows). Give this or rows.",
      ),
    rows: z
      .array(HistoryRowBody)
      .max(5000)
      .optional()
      .describe(
        'Already-mapped values: [{date:"2026-01-31",values:{"account:<id>":1234.5,"debt:<id>":800,"loan:<realAssetId>":null}}]. Ids from get_household. null = blank (replace clears it).',
      ),
    // A fresh object without the schema's registry id: an id becomes a JSON Schema $ref, and directory checks
    // (Claude's) read a $ref'd parameter as having no type.
    options: z
      .object(HistoryParseOptions.shape)
      .optional()
      .describe(
        'With text: e.g. {"dateFormat":"DMY","columns":{"Savings":"account:acc-cash","Total":"skip"}}. Ambiguous dates are an error until dateFormat is given.',
      ),
    skipInvalid: z
      .boolean()
      .default(false)
      .describe("With text: import the clean cells and leave out cells with errors."),
    updateCurrentBalances: z
      .boolean()
      .default(false)
      .describe("Also set current balances from values dated today."),
  };
  const includeAnnualTax = z
    .boolean()
    .default(false)
    .describe("Include annualTaxNominal as [year, nominal tax in household currency] pairs.");
  const annualTax = (result: ProjectionResult) =>
    result.periods.map((p) => [p.year, roundMoney(p.taxes.total)]);
  const taxSeries = (results: { before: ProjectionResult; after: ProjectionResult }) => ({
    before: annualTax(results.before),
    after: annualTax(results.after),
  });
  const compactHistory = (r: BalanceHistoryImportResult) => ({
    applied: r.applied,
    mode: r.mode,
    blocked: r.blocked,
    range: r.range,
    counts: r.counts,
    changes: r.changes.slice(0, 40).map((c) => ({
      date: c.date,
      field: c.label,
      key: c.key,
      kind: c.kind,
      before: c.before === null ? null : roundMoney(c.before),
      after: c.after === null ? null : roundMoney(c.after),
    })),
    changesTruncated: r.changes.length > 40 || r.changesTruncated,
    currentBalances: r.currentBalances,
    issues: r.issues.slice(0, 30),
    ...(r.parse ? { parse: r.parse } : {}),
  });
  const runHistory = (
    args: z.infer<z.ZodObject<typeof historyInput>>,
    dryRun: boolean,
  ): Promise<BalanceHistoryImportResult> =>
    services.imports.importBalanceHistory(
      args.householdId,
      BalanceHistoryImportBody.parse({
        mode: args.mode,
        dryRun,
        updateCurrentBalances: args.updateCurrentBalances,
        skipInvalid: args.skipInvalid,
        ...(args.text !== undefined ? { text: args.text } : {}),
        ...(args.rows !== undefined ? { rows: args.rows } : {}),
        ...(args.options ? { options: args.options } : {}),
      }),
      actor,
    );

  const detail = z
    .enum(["summary", "full"])
    .default("summary")
    .describe("'full' = everything (large); default compact.");
  const waitSeconds = z
    .number()
    .min(0)
    .max(110)
    .default(30)
    .describe(
      "Seconds to wait; a longer run returns a jobId for get_job. Calculations change no plan or household data.",
    );

  /** Wait for a job, forwarding progress to the client when it asked for it. */
  async function awaitJob(job: JobView, wait: number, extra: Extra): Promise<JobView> {
    const token = extra._meta?.progressToken;
    let off = () => {};
    if (token !== undefined)
      off = services.jobs.subscribe(job.id, (v) => {
        void extra
          .sendNotification({
            method: "notifications/progress",
            params: { progressToken: token, progress: Math.round(v.progress * 100), total: 100 },
          } as never)
          .catch(() => {});
      });
    try {
      return await services.jobs.waitFor(job.id, wait * 1000);
    } finally {
      off();
    }
  }

  const jobOut = (job: JobView, detail: Detail = "summary") => {
    if (job.status === "succeeded") {
      const body = summarise(job.kind, services.jobs.result(job.id), detail) as Record<
        string,
        unknown
      >;
      // A solver result has its own `status` (converged / max-evaluations...): keep it, as `solverStatus`.
      const { status: solverStatus, ...rest } = body;
      const current = services.plans.tryGet(job.planId);
      const stale =
        !current ||
        current.version !== job.planVersion ||
        (job.provenance
          ? job.provenance.engineVersion !== ENGINE_VERSION ||
            job.provenance.householdVersion !== services.households.get(current.householdId).version
          : null);
      return {
        ...rest,
        planId: job.planId,
        planVersion: job.planVersion,
        ...job.provenance,
        stale,
        ...(job.kind === "monte-carlo" || job.kind === "historical"
          ? { fundingCheck: FUNDING_CHECK }
          : {}),
        jobId: job.id,
        status: job.status,
        cached: job.cached,
        ...(solverStatus !== undefined ? { solverStatus } : {}),
      };
    }
    if (job.status === "failed" || job.status === "cancelled")
      return { jobId: job.id, status: job.status, error: job.error };
    return {
      jobId: job.id,
      status: job.status,
      progress: Math.round(job.progress * 100) / 100,
      hint: `Not finished yet: call get_job with this jobId${detail === "full" ? ' and detail "full"' : ""} (or cancel_job).`,
    };
  };

  /**
   * A Monte Carlo or solver job's text with its widget: the outcome or answer once finished, pending while it
   * runs only in legacy automatic mode. Other jobs, and failed ones, have none. `text` is jobOut's result for the job.
   */
  const jobWidget = (job: JobView, text: unknown) => {
    const of = widgetOf(job.kind);
    if (!of) return text;
    if (ctx.automaticWidgets && (job.status === "queued" || job.status === "running"))
      return withWidget(text, () => widgetBuilders.pending(widgetEnv, job.planId, job.id, of));
    if (job.status !== "succeeded") return text;
    return withWidget(text, () => {
      if (of === "outcome")
        return widgetBuilders.monteCarloOutcome(
          widgetEnv,
          job.planId,
          text as Record<string, unknown>,
          services.jobs.result(job.id) as MonteCarloResult,
        );
      const target = (job.params as { targetSuccessRate?: unknown } | null)?.targetSuccessRate;
      return widgetBuilders.answer(
        widgetEnv,
        job.planId,
        job.kind,
        text as Record<string, unknown>,
        typeof target === "number" ? target : null,
      );
    });
  };

  // =============================================================================== read tools
  if (canRead) {
    tool(
      "list_households",
      {
        title: "List households",
        description:
          "List households (id, name, people, currency, location). Usually there is exactly one.",
        input: {},
        hint: { readOnly: true },
      },
      () =>
        services.households.list().map((h) => ({
          id: h.id,
          name: h.name,
          mode: h.planningMode,
          people: h.people.map((p) => ({
            id: p.id,
            name: p.name,
            role: p.role,
            born: p.birthMonth,
          })),
          dependents: h.dependents.length,
          currency: h.currency,
          location: h.location,
        })),
    );

    tool(
      "get_household",
      {
        title: "Get household",
        description:
          "Today's finances item by item in one call: accounts (with owner), property (with loans) and debts, foreign rows also converted to the base currency, totals with netWorth and the stored FX rates. includeArchived=true adds archived items (archived: true). Plan and outcome: get_plan_summary. detail='full' = raw documents.",
        input: { householdId, includeArchived: z.boolean().default(false), detail },
        hint: { readOnly: true },
      },
      ({ householdId, includeArchived, detail }) => {
        const rec = services.households.get(householdId);
        if (detail === "full") return rec;
        const f = rec.finances;
        const base = rec.household.currency;
        // A foreign-currency row names its currency and, when a rate exists, adds `<field>InBase` next to each
        // amount (converted as `totals` converts it). Base-currency rows carry neither, to keep the payload small.
        const foreign = (
          c: string | undefined,
          amounts: Record<string, number | undefined>,
        ): Record<string, unknown> => {
          if (!c || c === base) return {};
          const r = fxRateTo(f.fxRates, c, base);
          const out: Record<string, unknown> = { currency: c };
          if (r !== null)
            for (const [k, v] of Object.entries(amounts))
              if (v) out[`${k}InBase`] = roundMoney(v * r);
          return out;
        };
        const totals = financesPosition(f, rec.household);
        const keep = (i: { archived?: boolean }) => includeArchived || !i.archived;
        const archived = (i: { archived?: boolean }) => (i.archived ? { archived: true } : {});
        const accounts = f.accounts.filter(keep);
        const realAssets = f.realAssets.filter(keep);
        const debts = f.debts.filter(keep);
        const fxRates = f.fxRates ?? [];
        const hasForeign = [...accounts, ...realAssets, ...debts].some(
          (i) => i.currency && i.currency !== base,
        );
        return {
          id: rec.household.id,
          name: rec.household.name,
          version: rec.version,
          currency: rec.household.currency,
          asOf: f.asOf,
          people: rec.household.people.map((p) => ({
            id: p.id,
            name: p.name,
            role: p.role,
            born: p.birthMonth,
          })),
          accounts: accounts.map((a) => ({
            id: a.id,
            name: a.name,
            type: a.type,
            owner: a.owner,
            balance: roundMoney(a.balance),
            ...foreign(a.currency, { balance: a.balance }),
            ...archived(a),
          })),
          realAssets: realAssets.map((r) => ({
            id: r.id,
            name: r.name,
            type: r.type,
            value: roundMoney(r.currentValue),
            loan: r.loan ? roundMoney(r.loan.balance) : 0,
            ...foreign(r.currency, { value: r.currentValue, loan: r.loan?.balance }),
            ...archived(r),
          })),
          debts: debts.map((d) => ({
            id: d.id,
            name: d.name,
            type: d.type,
            balance: roundMoney(d.balance),
            ...foreign(d.currency, { balance: d.balance }),
            ...archived(d),
          })),
          // Totals are in the household currency (foreign items converted with the FX rates).
          totals: {
            accounts: roundMoney(totals.accounts),
            realAssets: roundMoney(totals.realAssets),
            liabilities: roundMoney(totals.liabilities),
            netWorth: roundMoney(totals.netWorth),
          },
          // The stored pairs as set_fx_rate writes them (1 `from` = rate `to`), drift only when set.
          ...(hasForeign || fxRates.length
            ? {
                fxRates: fxRates.map(({ from, to, rate, annualDrift }) => ({
                  from,
                  to,
                  rate,
                  ...(annualDrift ? { annualDrift } : {}),
                })),
              }
            : {}),
          ...missingRates(totals),
        };
      },
    );

    tool(
      "list_plans",
      {
        title: "List plans",
        description:
          "List plans (id, name, version, isMain, status, parent if it is a branch). Version is needed for safe edits.",
        input: {
          householdId: z.string().optional(),
          status: z.enum(["active", "archived"]).optional(),
        },
        hint: { readOnly: true },
      },
      ({ householdId, status }) =>
        services.plans.list({ householdId, status }).map((p) => ({
          id: p.id,
          name: p.name,
          householdId: p.householdId,
          version: p.version,
          isMain: p.isMain,
          status: p.status,
          startingConditions: p.startingConditions.kind,
          ...(p.lineage
            ? { branchOf: p.lineage.parentPlanId, parentVersion: p.lineage.parentVersion }
            : {}),
          ...(p.description ? { description: p.description } : {}),
        })),
    );

    tool(
      "get_plan",
      {
        title: "Get plan",
        description:
          "A plan's inputs, no outcome (with outcome: get_plan_summary). 'summary' (default): milestones, income, expenses and flows with ids, amounts (basis/frequency or share), growth, pension uprating and deferral, date ranges (fixed dates resolved, with months when both ends are fixed) and, for flows, priority, target account or debt and whether mandatory. 'full' = the complete JSON (very large).",
        input: { planId, detail },
        hint: { readOnly: true },
      },
      ({ planId, detail }) => {
        const plan = services.plans.get(planId);
        return detail === "full"
          ? plan
          : compactPlan(plan, planViewContext(services.households.get(plan.householdId)));
      },
    );

    tool(
      "list_plan_versions",
      {
        title: "List plan versions",
        description:
          "Edit history of a plan, newest first: version, time, who (actor), message. Use with propose_revert.",
        input: { planId, limit: z.number().int().min(1).max(100).default(20) },
        hint: { readOnly: true },
      },
      ({ planId, limit }) =>
        services.plans
          .listVersions(planId)
          .slice(0, limit)
          .map((v) => ({
            version: v.version,
            at: v.createdAt,
            by: v.actor,
            message: v.message,
            changeSetId: v.changeSetId,
          })),
    );

    tool(
      "list_progress_snapshots",
      {
        title: "List progress snapshots",
        description: "Recorded actuals over time (net worth, assets, liabilities), newest first.",
        input: {
          householdId,
          from: z.string().optional().describe("YYYY-MM-DD"),
          to: z.string().optional().describe("YYYY-MM-DD"),
          limit: z.number().int().min(1).max(200).default(24),
        },
        hint: { readOnly: true },
      },
      ({ householdId, from, to, limit }) =>
        services.households
          .listSnapshots(householdId, { from, to })
          .slice(0, limit)
          .map((s) => ({
            id: s.id,
            date: s.date,
            netWorth: roundMoney(s.netWorth),
            assets: roundMoney(s.assets),
            liabilities: roundMoney(s.liabilities),
            source: s.source,
            ...(s.note ? { note: s.note } : {}),
          })),
    );

    tool(
      "get_change_set",
      {
        title: "Get change set",
        description:
          "With changeSetId: one change set with its ops, readable changes and before/after preview. Without it: the change sets (summary and status only), filtered by planId and status.",
        input: {
          changeSetId: z.string().optional(),
          planId: z.string().optional(),
          status: z.enum(["proposed", "applied", "discarded", "conflict"]).optional(),
        },
        hint: { readOnly: true },
      },
      ({ changeSetId, planId, status }) => {
        if (changeSetId === undefined)
          return services.changeSets.list({ planId, status }).map((c) => ({
            id: c.id,
            planId: c.planId,
            baseVersion: c.baseVersion,
            status: c.status,
            summary: c.summary,
            createdAt: c.createdAt,
          }));
        const c = services.changeSets.get(changeSetId);
        return { ...c, changes: c.changes.map((x) => x.description) };
      },
    );
  }

  // =============================================================================== data tools (read)
  if (canRead) {
    tool(
      "export_table",
      {
        title: "Export a projection table",
        description:
          "A projection table to export (year-by-year, cash-flow, taxes, account-balances) as rows or CSV, in a basis (default real). Chosen series for a reply: simulate_plan.",
        input: {
          planId,
          table: z
            .enum(["year-by-year", "cash-flow", "taxes", "account-balances"])
            .default("year-by-year"),
          basis: z.enum(["real", "nominal"]).default("real"),
          format: z.enum(["rows", "csv"]).default("rows"),
          everyNYears: z
            .number()
            .int()
            .min(1)
            .max(50)
            .default(5)
            .describe("Keep every Nth year (first and last always kept)."),
        },
        hint: { readOnly: true },
      },
      ({ planId, table, basis, format, everyNYears }) => {
        const out = services.exports.projectionTable(planId, table, basis, "json");
        const t = out.table!;
        const rows = t.rows.filter((_, i) => i % everyNYears === 0 || i === t.rows.length - 1);
        if (format === "csv")
          return { csv: services.ctx.imports.tableToCsv({ ...t, rows }), rows: rows.length };
        return {
          id: t.id,
          title: t.title,
          basis: t.basis,
          currency: t.currency,
          columns: t.columns.map((c) => c.label),
          rows,
        };
      },
    );

    tool(
      "export_report",
      {
        title: "Report data",
        description:
          "The printable report for a plan as data: key figures, milestones, assumptions, current finances, caveats and thinned series. (The year table is in export_table.)",
        input: {
          planId,
          basis: z.enum(["real", "nominal"]).default("real"),
          tableEvery: z.number().int().min(1).max(25).default(5),
        },
        hint: { readOnly: true },
      },
      ({ planId, basis, tableEvery }) => {
        const r = services.exports.report(planId, { basis, tableEvery });
        return {
          ...r,
          series: r.series.map((s) => ({
            ...s,
            points: s.points
              .filter((_, i) => i % tableEvery === 0 || i === s.points.length - 1)
              .map((p) => ({
                year: p.year,
                value: roundMoney(p.value),
              })),
          })),
        };
      },
    );

    tool(
      "get_partner_summary",
      {
        title: "Plan summary for a partner",
        description:
          "A one-page plain-words summary for a partner: when you can stop working, spending, confidence, the survivor if either dies, the biggest risks and assumptions. Every number in its sentences is in `figures` with its engine source: quote the sentences, add no numbers of your own. The chance of success appears once a default run_monte_carlo has run for this plan version.",
        input: { planId },
        hint: { readOnly: true },
      },
      ({ planId }) => services.scenarios.partnerSummary(planId),
    );

    tool(
      "preview_csv_import",
      {
        title: "Preview a CSV import (dry run)",
        description:
          "Dry run of a CSV of account balances, net-worth history or transactions: detected columns, issues and a before/after reconciliation; writes nothing. Apply with apply_csv_import. A dates x accounts spreadsheet: preview_balance_history_import.",
        input: {
          householdId,
          kind: z.enum(["account-balances", "progress-snapshots", "transactions"]),
          text: z.string().max(2_000_000).describe("The CSV file contents."),
          options: z
            .record(z.string(), z.unknown())
            .optional()
            .describe(
              'e.g. {"accountMap":{"ISA":"uk-isa"},"createMissing":false,"columns":{"balance":"Closing balance"}}',
            ),
          planId: z
            .string()
            .optional()
            .describe("transactions: the plan that receives the expense events."),
        },
        hint: { readOnly: true },
      },
      ({ householdId, kind, text, options, planId }) =>
        services.imports.importCsv(
          householdId,
          {
            text,
            kind,
            dryRun: true,
            ...(options ? { options: options as never } : {}),
            ...(planId ? { planId } : {}),
          },
          actor,
        ),
    );

    tool(
      "preview_balance_history_import",
      {
        title: "Preview a balance-history import (dry run)",
        description:
          "Enter nominal balances in each account’s own currency, never converted to base. Dry run of past balances per account from a spreadsheet (pasted cells, CSV, TSV) or mapped rows: matches columns to accounts/assets/loans/debts (parse.columns, with confidence), flags problem cells by reference and returns what merge or replace would add, update and remove. Writes nothing. Show the user the changes, then apply_balance_history_import with the same arguments.",
        input: historyInput,
        hint: { readOnly: true },
      },
      async (args) => compactHistory(await runHistory(args, true)),
    );
  }

  // =============================================================================== compute tools
  if (canSim) {
    tool(
      "get_plan_summary",
      {
        title: "Plan summary with outcome",
        description:
          "Best first call: the compact plan (ids, amounts, dates, growth and state pension assumptions), net-worth totals and the deterministic outcome (success, end net worth, first shortfall, financial independence, milestones, warnings, 5-yearly net worth) in today's money. financialIndependence is when work becomes optional: the earlier of the plan's FI milestone (via 'target') and the date earned income stops with no shortfall after it (via 'work-stops'); a funded plan always has one. Item balances and FX: get_household; chance of success: run_monte_carlo.",
        input: { planId, basis: z.enum(["real", "nominal"]).default("real") },
        hint: { readOnly: true },
      },
      ({ planId, basis }) => {
        const plan = services.plans.get(planId);
        const hh = services.households.get(plan.householdId);
        let outcome: unknown;
        try {
          const run = services.sim.projection(planId, { trace: "off" });
          const view = compactProjection(
            run.result,
            {
              basis,
              everyNYears: 5,
              include: ["summary", "milestones", "warnings"],
              series: ["netWorth", "liquidNetWorth", "spending", "taxes", "shortfall"],
            },
            run.cached,
            hh.household.locale,
          );
          const fi = financialIndependence(run.result, {
            milestones: plan.milestones,
            people: hh.household.people,
          });
          outcome = {
            ...outcomeOf(run.result),
            success: run.result.summary.success,
            fundingCheck: FUNDING_CHECK,
            financialIndependence: {
              year: fi.year,
              month: fi.byYear ? null : fi.month,
              via: fi.via,
              ...(fi.notReachedReason ? { notReachedReason: fi.notReachedReason } : {}),
              meaning: fi.explanation,
            },
            currency: hh.household.currency,
            basis,
            milestones: view.milestones,
            warnings: view.warnings?.slice(0, 12),
            ...((view.warnings?.length ?? 0) > 12 ? { warningsTotal: view.warnings?.length } : {}),
            years: view.years,
          };
        } catch (err) {
          outcome = { error: forAssistant(describeError(err)) };
        }
        const f = hh.finances;
        const totals = financesPosition(f, hh.household);
        return {
          plan: compactPlan(plan, planViewContext(hh)),
          finances: {
            householdId: hh.household.id,
            asOf: f.asOf,
            currency: hh.household.currency,
            accounts: roundMoney(totals.accounts),
            realAssets: roundMoney(totals.realAssets),
            liabilities: roundMoney(totals.liabilities),
            netWorth: roundMoney(totals.netWorth),
            ...missingRates(totals),
            note: "Today's money in the household currency (foreign items converted with the FX rates). Account-level detail: get_household.",
          },
          outcome,
        };
      },
    );

    tool(
      "simulate_plan",
      {
        title: "Simulate plan",
        description:
          "Per-year numbers of the deterministic projection: the series and years you choose, in a basis. Why it ends so: explain_projection; one year's flows: explain_year; chance of success: run_monte_carlo.",
        input: {
          planId,
          basis: z.enum(["real", "nominal"]).default("real").describe("'real' = today's money"),
          fromYear: z.number().int().optional(),
          toYear: z.number().int().optional(),
          everyNYears: z.number().int().min(1).max(10).default(1),
          series: z
            .array(
              z.enum([
                "netWorth",
                "liquidNetWorth",
                "assets",
                "liabilities",
                "portfolio",
                "cash",
                "realAssets",
                "income",
                "passiveIncome",
                "expenses",
                "spending",
                "taxes",
                "contributions",
                "withdrawals",
                "savingsRate",
                "withdrawalRate",
                "shortfall",
              ]),
            )
            .optional()
            .describe(
              "spending: living costs paid, loan payments in full, no taxes or purchases (expenses: every outgoing). withdrawalRate: withdrawn from invested (non-cash) savings ÷ their start-of-year balance. savingsRate: saved out of take-home pay ÷ take-home pay, one-off money left out. contributions: everything paid into accounts, sale proceeds included.",
            ),
          accountIds: z
            .array(z.string())
            .optional()
            .describe("Also return these accounts' balances per year."),
        },
        hint: { readOnly: true },
      },
      ({ planId, ...view }) => {
        // services.sim.simulate with a view, keeping the run for the widget.
        const run = services.sim.projection(planId, { trace: "off" });
        const text = compactProjection(
          run.result,
          { ...view, include: ["summary", "milestones", "warnings"] },
          run.cached,
        );
        return withWidget(text, () =>
          widgetBuilders.deterministicOutcome(widgetEnv, planId, run.result),
        );
      },
    );

    tool(
      "run_monte_carlo",
      {
        title: "Run Monte Carlo",
        description:
          "Chance of success: a headline, the success rate, outcome counts, a p10/p50/p90 net-worth fan and, when trials fail, failureAnalysis (timing by success criterion, sequence-of-returns risk, failures before/after retirement. Final balance targets are checked only at plan end). Fixed default seed, so results compare across plans; pass seed to vary. Real market history instead: run_historical_backtest.",
        input: {
          planId,
          trials: z
            .number()
            .int()
            .min(100)
            .max(10_000)
            .optional()
            .describe("Default: the plan's setting (usually 1000)."),
          seed: z.number().int().min(0).optional(),
          method: z
            .enum([
              "normal",
              "historical-random-restart",
              "historical-sequential",
              "block-bootstrap",
            ])
            .optional(),
          detail,
          wait: waitSeconds,
        },
        hint: CALCULATION,
      },
      async ({ planId, trials, seed, method, detail, wait }, extra) => {
        const settings = {
          ...(trials ? { trials } : {}),
          ...(seed !== undefined ? { seed } : {}),
          ...(method ? { method } : {}),
        };
        const job = services.sim.startMonteCarlo(
          planId,
          { settings, keepTrials: false, randomSeed: false },
          actor,
        );
        const done = await awaitJob(job, wait, extra);
        const text = jobOut(done, detail);
        return jobWidget(done, text);
      },
    );

    tool(
      "run_historical_backtest",
      {
        title: "Run historical backtest",
        description:
          "Replay the plan through every historical start year (no randomness). Returns the share of start years that succeeded and the worst cases.",
        input: { planId, detail, wait: waitSeconds },
        hint: CALCULATION,
      },
      async ({ planId, detail, wait }, extra) => {
        const job = services.sim.startHistorical(planId, {}, actor);
        return jobOut(await awaitJob(job, wait, extra), detail);
      },
    );

    tool(
      "compare_plans",
      {
        title: "Compare plans",
        description:
          "2-6 plans against the first (the baseline). Default: outcomes side by side with what differs (explain=true adds why). outcomes=false: the input differences in words only, no simulation (e.g. a branch and its parent). attribute=true, two plans: how much of the outcome gap each edit explains, by metric (successRate runs Monte Carlo as a job).",
        input: {
          planIds: z.array(z.string()).min(2).max(6),
          includeAnnualTax,
          explain: z.boolean().default(false),
          outcomes: z
            .boolean()
            .default(true)
            .describe("false: input differences only, no simulation."),
          attribute: z.boolean().default(false).describe("Two plans: size the gap per edit."),
          metric: z
            .enum(["endNetWorthReal", "lifetimeTaxesReal", "totalShortfallReal", "successRate"])
            .default("endNetWorthReal")
            .describe("attribute: the outcome to split."),
          detail,
          wait: waitSeconds,
        },
        hint: CALCULATION,
      },
      async (
        { planIds, includeAnnualTax, explain, outcomes, attribute, metric, detail, wait },
        extra,
      ) => {
        const [baseId, ...others] = planIds as [string, ...string[]];
        for (const id of others) assertSameHousehold(baseId, id);
        if (attribute) {
          if (others.length !== 1)
            throw new ApiError(400, "VALIDATION", "attribute compares exactly two plans");
          const otherId = others[0]!;
          if (metric === "successRate") {
            const job = services.sim.startAttribution(
              baseId,
              otherId,
              { metric: "successRate" },
              actor,
            );
            return jobOut(await awaitJob(job, wait, extra), detail);
          }
          const out = await services.sim.explainDifference(baseId, otherId, {
            attribute: true,
            metric,
          });
          return {
            ...out,
            changes: out.changes.slice(0, 40),
            ...(out.attribution
              ? { attribution: compactAttribution(out.attribution, detail) }
              : {}),
          };
        }
        if (!outcomes) {
          const base = services.plans.get(baseId);
          const names = services.households.diffNames(base.householdId);
          return {
            baseline: baseId,
            differences: others.map((id) => {
              const diff = services.ctx.deps.diffPlans(base, services.plans.get(id), names);
              return {
                planId: id,
                count: diff.changes.length,
                changes: diff.changes.slice(0, 60).map((c) => c.description),
                truncated: diff.changes.length > 60,
              };
            }),
          };
        }
        const comparison = services.sim.compare(planIds, explain);
        const text = !includeAnnualTax
          ? comparison
          : {
              ...comparison,
              plans: comparison.plans.map((p) => ({
                ...p,
                annualTaxNominal: annualTax(
                  services.sim.projection(p.planId, { trace: explain ? "summary" : "off" }).result,
                ),
              })),
            };
        return withWidget(text, () => {
          // The baseline against the first other plan, from the same (cached) projections.
          const [a, b] = text.plans as [(typeof text.plans)[0], (typeof text.plans)[0]];
          const run = (id: string) =>
            services.sim.projection(id, { trace: explain ? "summary" : "off" }).result;
          return widgetBuilders.compare(widgetEnv, {
            planId: a.planId,
            headlinePrefix: `${b.name} against ${a.name}`,
            beforeLabel: a.name,
            afterLabel: b.name,
            before: { ...numbers(a.outcome), success: a.success },
            after: { ...numbers(b.outcome), success: b.success },
            beforeRun: run(a.planId),
            afterRun: run(b.planId),
            changes: text.differences[0]?.changes ?? [],
            ops: null,
            template: null,
          });
        });
      },
    );

    tool(
      "explain_projection",
      {
        title: "Explain projection",
        description:
          "Why the plan ends where it does, as findings (shortfalls, withdrawal sources, tax drivers); a question focuses it. Per-year numbers: simulate_plan; one year in detail: explain_year.",
        input: { planId, question: z.string().max(500).optional(), detail },
        hint: { readOnly: true },
      },
      ({ planId, question, detail }) => {
        const out = services.sim.explain(planId, question);
        if (detail === "full") return out;
        return { ...out, findings: out.findings.map(({ evidence: _evidence, ...f }) => f) };
      },
    );

    tool(
      "audit_plan",
      {
        title: "Audit assumptions",
        description:
          "Flat mode applies across all taxable income, including investment income and taxable gains, without residence or treaty rules. Checks for modelling mistakes and weak assumptions (double-counted housing, real/nominal mix-ups, implausible returns, missing late-life care, high early withdrawal rate, penalised withdrawals), most severe first. A finding with a `fix` has ready-made ops: preview_changes, then propose_change_set.",
        input: { planId, detail },
        hint: { readOnly: true },
      },
      ({ planId, detail }) => {
        const out = services.sim.audit(planId);
        if (detail === "full") return out;
        // Findings carry a `fix` (description + ops): pass its ops to preview_changes / propose_change_set.
        return { ...out, findings: out.findings.map(({ evidence: _evidence, ...f }) => f) };
      },
    );

    tool(
      "sensitivity",
      {
        title: "Sensitivity analysis",
        description:
          "Tornado: how much returns, inflation, spending, income, retirement date and life expectancy move the outcome. Deterministic metrics are instant; successRate runs Monte Carlo.",
        input: {
          planId,
          metric: z
            .enum(["endNetWorthReal", "lifetimeTaxesReal", "totalShortfallReal", "successRate"])
            .default("endNetWorthReal"),
          wait: waitSeconds,
        },
        hint: CALCULATION,
      },
      async ({ planId, metric, wait }, extra) => {
        if (metric !== "successRate") return services.sim.sensitivity(planId, { metric });
        const job = services.sim.startSensitivity(planId, { metric }, actor);
        return jobOut(await awaitJob(job, wait, extra));
      },
    );

    const targetSuccessRate = z
      .number()
      .min(0.01)
      .max(1)
      .default(0.85)
      .describe("Target chance of success, 0..1 (0.85 = 85%).");
    const solverTrials = z
      .number()
      .int()
      .min(50)
      .max(10_000)
      .optional()
      .describe(
        "Monte Carlo trials per evaluation (default: the plan's setting). Fewer = faster, noisier.",
      );
    const SOLVE_KINDS = [
      "max-spending",
      "earliest-retirement",
      "required-savings",
      "required-portfolio",
      "safe-withdrawal-rate",
      "goal-seek",
    ] as const;
    tool(
      "solve",
      {
        title: "Solve for a target",
        description:
          "Solves against the target success rate (default 0.85; 0.9 = 90%). kind: max-spending (how much can I spend; `answer` per year, `ops` apply it), earliest-retirement (milestoneId), required-savings (flowId of a fixed or percentage contribution), required-portfolio (optional accountIds), safe-withdrawal-rate (optional years, default 30, accountIds), goal-seek (any variable: variable, objective, direction, bounds). A job; changes nothing until you apply its ops.",
        input: {
          planId,
          kind: z.enum(SOLVE_KINDS),
          targetSuccessRate,
          trials: solverTrials,
          maxEvaluations: z
            .number()
            .int()
            .min(1)
            .max(200)
            .optional()
            .describe("Search budget (default ~30)."),
          milestoneId: z
            .string()
            .optional()
            .describe("earliest-retirement: milestone id from get_plan."),
          flowId: z.string().optional().describe("required-savings: flow id from get_plan."),
          accountIds: z.array(z.string()).optional().describe("Only scale these accounts."),
          years: z
            .number()
            .int()
            .min(1)
            .max(80)
            .optional()
            .describe("safe-withdrawal-rate: retirement length."),
          variable: z
            .record(z.string(), z.unknown())
            .optional()
            .describe(
              'goal-seek: {"kind":"spendingScale"} | {"kind":"path","path":"/expenses/[id=rent]/amount/value"}',
            ),
          objective: z
            .record(z.string(), z.unknown())
            .optional()
            .describe('goal-seek: {"kind":"successRate","target":0.85}'),
          direction: z.enum(["maximize", "minimize"]).optional(),
          bounds: z.object({ min: z.number(), max: z.number() }).optional(),
          detail,
          wait: waitSeconds,
        },
        hint: CALCULATION,
      },
      async (args, extra) => {
        const { planId, kind, wait, trials, detail, ...rest } = args;
        const need = (k: keyof typeof rest, why: string) => {
          if (rest[k] === undefined)
            throw new ApiError(400, "VALIDATION", `${String(k)} is required when kind is ${why}`);
        };
        let body: Record<string, unknown>;
        if (kind === "goal-seek") {
          for (const k of ["variable", "objective", "direction", "bounds"] as const)
            need(k, "goal-seek");
          const { variable, objective, direction, bounds, maxEvaluations } = rest;
          body = GoalSeekRequest.parse({ variable, objective, direction, bounds, maxEvaluations });
        } else {
          const { targetSuccessRate, maxEvaluations, milestoneId, flowId, accountIds, years } =
            rest;
          body = { targetSuccessRate, maxEvaluations };
          if (kind === "earliest-retirement") {
            need("milestoneId", kind);
            body.milestoneId = milestoneId;
          }
          if (kind === "required-savings") {
            need("flowId", kind);
            assertScalableFlow(planId, flowId!);
            body.flowId = flowId;
          }
          if ((kind === "required-portfolio" || kind === "safe-withdrawal-rate") && accountIds)
            body.accountIds = accountIds;
          if (kind === "safe-withdrawal-rate" && years !== undefined) body.years = years;
          for (const k of Object.keys(body)) if (body[k] === undefined) delete body[k];
        }
        if (trials) body.monteCarlo = { trials };
        const job = services.sim.startSolver(kind, planId, body as never, actor);
        const done = await awaitJob(job, wait, extra);
        const text = jobOut(done, detail);
        return jobWidget(done, text);
      },
    );

    tool(
      "guardrails",
      {
        title: "Spending guardrails",
        description:
          "This year's spending action (hold / cut / raise) and why. method=risk: chance-of-success guardrails from the plan's riskGuardrails (a Monte Carlo job; trials, wait). method=guyton-klinger: money-terms bands, the spending above which to cut (and portfolio below which) and the mirror raise rule, instant; defaults from the plan, override with portfolio, spending (today's money), initialRate, guardrail (band, default 0.2), adjustment (cut/raise, default 0.1).",
        input: {
          planId,
          method: z.enum(["risk", "guyton-klinger"]),
          trials: z
            .number()
            .int()
            .min(50)
            .max(10_000)
            .optional()
            .describe("risk: Monte Carlo trials per evaluation (fewer = faster)."),
          wait: waitSeconds,
          portfolio: z.number().positive().optional(),
          spending: z.number().positive().optional(),
          initialRate: z.number().positive().optional(),
          guardrail: z.number().positive().max(1).optional(),
          adjustment: z.number().positive().max(1).optional(),
        },
        hint: CALCULATION,
      },
      async ({ planId, method, trials, wait, ...q }, extra) =>
        method === "guyton-klinger"
          ? services.sim.guytonKlinger(planId, q)
          : jobOut(
              await awaitJob(
                services.sim.startGuardrails(
                  planId,
                  trials ? { monteCarlo: { trials } } : {},
                  actor,
                ),
                wait,
                extra,
              ),
            ),
    );

    tool(
      "tax_report",
      {
        title: "Tax report",
        description:
          "view=breakdown: taxes per year by jurisdiction and kind, with effective and marginal rates (detail=lines includes tax lines and UK rental calculations per owner). Cross-border taxableIncome is the residence tax base, which can be zero even when source tax is due. view=by-country: per country and basis, lifetime and per year, for plans with items abroad (residence, source = another country's non-resident tax, citizenship = US citizens abroad, relief = foreign tax credit, negative), with the simplifications; one item: explain_item_taxation. view=by-rate: income in each marginal rate band per year (bracket filling, Roth conversions; optional jurisdictionId).",
        input: {
          planId,
          view: z.enum(["breakdown", "by-country", "by-rate"]).default("breakdown"),
          fromYear: z.number().int().optional(),
          toYear: z.number().int().optional(),
          everyNYears: z
            .number()
            .int()
            .min(1)
            .max(50)
            .optional()
            .describe("Thin the per-year rows (by-country and by-rate; default 5)."),
          basis: z.enum(["real", "nominal"]).default("real"),
          detail: z.enum(["summary", "lines"]).default("summary"),
          jurisdictionId: z.string().optional(),
        },
        hint: { readOnly: true },
      },
      ({ planId, view, fromYear, toYear, everyNYears, basis, detail, jurisdictionId }) => {
        const every = everyNYears ?? 5;
        const thin = <T>(rows: T[]) =>
          rows.filter((_, i) => i % every === 0 || i === rows.length - 1);
        if (view === "by-country") {
          const out = services.crossBorder.taxByCountry(planId, { basis, fromYear, toYear });
          const { bases: _bases, ...rest } = out;
          return { ...rest, years: thin(out.years) };
        }
        if (view === "by-rate") {
          const m = services.sim.incomeByTaxRate(planId, { jurisdictionId, basis });
          const keep = thin(m.years.map((_, i) => i)).filter((i) => {
            const y = m.years[i]!;
            return (
              (fromYear === undefined || y >= fromYear) && (toYear === undefined || y <= toYear)
            );
          });
          return {
            jurisdictionId: m.jurisdictionId,
            basis: m.basis,
            columns: m.columns,
            years: keep.map((i) => ({ year: m.years[i], cells: m.cells[i]!.map(roundMoney) })),
          };
        }
        const q = { fromYear, toYear, basis, detail };
        const text = services.sim.taxBreakdown(planId, q);
        return withWidget(text, () =>
          widgetBuilders.tax(
            widgetEnv,
            planId,
            text,
            detail === "lines"
              ? text
              : services.sim.taxBreakdown(planId, { ...q, detail: "lines" }),
          ),
        );
      },
    );

    tool(
      "explain_item_taxation",
      {
        title: "How is this item taxed, and why",
        description:
          "How one account, real asset, debt or income is taxed across borders: its country and the home country, and per income category whether the source country taxes it (non-resident rule), the treaty article, whether home taxes it and the relief (credit / exemption). Warnings flag unknown treaties and unrecognised foreign wrappers. Ids from get_household / get_plan.",
        input: {
          planId,
          itemId: z.string().describe("Account, real asset, debt or income id."),
          year: z.number().int().optional().describe("Default: the first full projected year."),
        },
        hint: { readOnly: true },
      },
      ({ planId, itemId, year }) => {
        const e = services.crossBorder.explainItem(planId, itemId, year);
        return {
          ...e,
          treatments: e.treatments.map(({ sources: _s, ...t }) => t),
        };
      },
    );

    const previewOps = z
      .array(z.record(z.string(), z.unknown()))
      .min(1)
      .max(50)
      .describe('[{"op":"replace","path":"/expenses/[id=rent]/amount/value","value":2400}]');
    const cashYears = z
      .number()
      .int()
      .min(1)
      .max(100)
      .default(5)
      .describe("Cash window from plan start.");
    tool(
      "preview_scenarios",
      {
        title: "Compare named what-ifs",
        description:
          "Independent patches against one saved household baseline. Annual FI, retirement, real shortfalls, minimum period-end cash, ending cash (all and withdrawable), liquid and total wealth, and real asset ownership with last sale period. Saves nothing.",
        input: {
          planId,
          cashYears,
          scenarios: z
            .array(z.object({ name: z.string().trim().min(1).max(80), ops: previewOps }))
            .min(1)
            .max(10),
        },
        hint: { readOnly: true },
      },
      ({ planId, cashYears, scenarios }) => {
        if (new Set(scenarios.map((s) => s.name)).size !== scenarios.length)
          throw new ApiError(400, "VALIDATION", "Give each scenario a distinct name.");
        return services.sim.previewScenarios(
          planId,
          scenarios.map((s) => ({ ...s, ops: parseOps(s.ops) })),
          cashYears,
        );
      },
    );

    tool(
      "preview_changes",
      {
        title: "Preview changes (what-if)",
        description:
          "What-if, stored nowhere: plan edits you write (RFC 6902 ops) or a ready-made template (templateId and params from list_whatif_templates), applied in memory, with the readable changes (and the template's ops) and before/after household outcomes including ending cash (all and withdrawable), wealth and real asset ownership at annual resolution. Then propose_change_set with the ops, or create_branch with the same templateId. Household items: preview_household_change.",
        input: {
          planId,
          cashYears,
          includeAnnualTax,
          ops: z
            .array(z.record(z.string(), z.unknown()))
            .min(1)
            .max(50)
            .optional()
            .describe(PLAN_OPS_DESCRIPTION),
          templateId: z
            .string()
            .optional()
            .describe("Instead of ops: a template from list_whatif_templates, e.g. market-crash."),
          params: z
            .record(z.string(), z.unknown())
            .optional()
            .describe("The template's parameters."),
        },
        hint: { readOnly: true },
      },
      async ({ planId, ops, templateId, params, cashYears, includeAnnualTax }) => {
        if (!ops === !templateId)
          throw new ApiError(400, "VALIDATION", "Pass either ops or templateId");
        if (templateId) {
          const { out, results } = services.scenarios.previewWithResults(
            planId,
            templateId,
            params ?? {},
            cashYears,
          );
          return withWidget(
            {
              ...out,
              ...(includeAnnualTax && results ? { annualTaxNominal: taxSeries(results) } : {}),
            },
            () => {
              if (!out.before || !out.after || !results) return null;
              const years = results.before.periods.map((p) => p.year);
              return widgetBuilders.compare(widgetEnv, {
                planId,
                headlinePrefix: out.template.title,
                beforeLabel: "Current plan",
                afterLabel: out.template.title,
                before: numbers(out.before),
                after: numbers(out.after),
                beforeRun: results.before,
                afterRun: results.after,
                changes: out.changes,
                ops: out.ops as Record<string, unknown>[],
                template: {
                  id: templateId,
                  label: out.template.title,
                  params: params ?? {},
                  tweakable: tweakableParams(templateId, params ?? {}, {
                    firstYear: years[0] ?? 0,
                    lastYear: years[years.length - 1] ?? 0,
                  }),
                },
              });
            },
          );
        }
        const out = services.sim.preview(planId, parseOps(ops!), true, cashYears);
        const text = {
          planVersion: out.plan.version,
          changes: out.diff.changes.slice(0, 40).map((c) => c.description),
          preview: out.preview,
          ...(includeAnnualTax && out.results ? { annualTaxNominal: taxSeries(out.results) } : {}),
        };
        return withWidget(text, () =>
          out.preview && out.results
            ? widgetBuilders.compare(widgetEnv, {
                planId,
                headlinePrefix: "With these changes",
                beforeLabel: "Current plan",
                afterLabel: "With changes",
                before: numbers(out.preview.before),
                after: numbers(out.preview.after),
                beforeRun: out.results.before,
                afterRun: out.results.after,
                changes: text.changes,
                ops: ops!,
                template: null,
              })
            : null,
        );
      },
    );

    tool(
      "explain_year",
      {
        title: "Explain a year or a range",
        description:
          'Deterministic baseline only. A matching year cannot explain a failed Monte Carlo trial. With year: that year in detail (income, outflows, spending, saving and savings rate, withdrawals by account and withdrawal rate, return and net-worth change) as a narrative plus top items. Without year: short narratives for every Nth year from fromYear to toYear ("walk me through retirement").',
        input: {
          planId,
          year: z.number().int().optional().describe("Calendar year, e.g. 2041."),
          fromYear: z.number().int().optional(),
          toYear: z.number().int().optional(),
          everyNYears: z.number().int().min(1).max(50).default(5),
          basis: z.enum(["real", "nominal"]).default("real"),
          detail,
        },
        hint: { readOnly: true },
      },
      ({ planId, year, fromYear, toYear, everyNYears, basis, detail }) => {
        if (year === undefined) {
          const out = services.sim.explainYears(planId, { fromYear, toYear, everyNYears, basis });
          return {
            planId: out.planId,
            planVersion: out.planVersion,
            years: out.years.map((y) => compactYearNarrative(y, detail)),
          };
        }
        const n = services.sim.explainYear(planId, { year, basis });
        const text = {
          planId: n.planId,
          planVersion: n.planVersion,
          ...compactYearNarrative(n, detail),
        };
        return withWidget(text, () => widgetBuilders.year(widgetEnv, planId, n));
      },
    );

    tool(
      "optimise_tax_strategy",
      {
        title: "Compare tax strategies",
        description:
          "Compare tax strategies on the household's own inputs: drawdown order, UK personal-allowance use / lump-sum timing, US bracket filling. Pass `candidates` (plan patches) to compare your own instead. Returns them ordered by the chosen measure and the highest-scoring one as ops you can preview.",
        input: {
          planId,
          objective: z
            .enum(["endNetWorthReal", "lifetimeTaxesReal", "successRate"])
            .default("endNetWorthReal"),
          candidates: z
            .array(
              z.object({
                id: z.string(),
                label: z.string(),
                description: z.string().default(""),
                patch: z.array(z.record(z.string(), z.unknown())).min(1),
              }),
            )
            .optional()
            .describe("Your own candidates; omit for the built-in set."),
          detail,
          wait: waitSeconds,
        },
        hint: CALCULATION,
      },
      async ({ planId, objective, candidates, detail, wait }, extra) => {
        const job = services.sim.startTaxStrategy(
          planId,
          {
            objective,
            ...(candidates
              ? {
                  candidates: candidates.map((c) => ({
                    ...c,
                    patch: z.array(PatchOp).parse(c.patch),
                  })),
                }
              : {}),
          },
          actor,
        );
        return jobOut(await awaitJob(job, wait, extra), detail);
      },
    );

    tool(
      "plan_roth_conversions",
      {
        title: "Plan Roth conversions",
        description:
          "US plans: a Roth conversion amount per year and person, each filling the room under a ceiling after the year's other income (wages, pensions, taxable Social Security, interest, dividends, gains, RMDs): a federal bracket top, optionally an IRMAA tier (from age 63) and the ACA premium-tax-credit limit in marketplace years. Each year says what bound it, the room left and its tax. Compared with no conversions (and the plan's current ones) on lifetime tax, after-tax end wealth and success; says plainly when none is better. Omit `targets` to let it choose the bracket per block of years. A job; changes nothing: to apply, pass `patch` to propose_change_set and show the user. Estimates, not advice.",
        input: {
          planId,
          targets: z
            .array(
              z.object({
                personId: z.string().optional(),
                fromYear: z.number().int().optional(),
                toYear: z.number().int().optional(),
                bracketRate: z.number().min(0).max(1).nullable(),
              }),
            )
            .max(200)
            .optional()
            .describe(
              "Your ceilings by person and year (later entries win); bracketRate 0.22 = up to the top of the 22% bracket, null = no conversion. Omit to let the planner choose.",
            ),
          irmaaTier: z
            .number()
            .int()
            .min(1)
            .max(5)
            .nullable()
            .default(null)
            .describe("Keep MAGI within this IRMAA tier (1 = no surcharge) when someone is 63+."),
          aca: z
            .boolean()
            .default(true)
            .describe("Stay under the ACA subsidy limit in marketplace years."),
          fromYear: z.number().int().optional(),
          toYear: z.number().int().optional(),
          objective: z.enum(["afterTaxEndWealth", "lifetimeTax"]).default("afterTaxEndWealth"),
          successRate: z
            .boolean()
            .default(false)
            .describe("Also run Monte Carlo per compared plan (slower)."),
          detail,
          wait: waitSeconds,
        },
        hint: CALCULATION,
      },
      async ({ planId, detail, wait, ...request }, extra) => {
        const job = services.sim.startRothConversionPlan(planId, request, actor);
        return jobOut(await awaitJob(job, wait, extra), detail);
      },
    );

    // A fresh object per lever (no registry id): directory checks read a $ref'd parameter as untyped.
    const flowRef = z.string().describe("Flow id from get_plan.");
    tool(
      "optimise_plan",
      {
        title: "Optimise plan levers",
        description:
          "Which settings of the flows you list best meet a goal while the deterministic projection never runs short (one spending or savings figure: solve). It only models what-ifs in the plan's projection: nothing is paid, moved or invested, and no account is touched. Goals: earliest-retirement, earliest-fi (the FI milestone or one you name) or max-end-net-worth (today's money). Levers per flow: toggle (on and off), scale (amount or share times factors between min and max), redirect (a debt paydown modelled as a contribution to accountId, or a contribution as a paydown of targetId: 'overpay the mortgage or invest?'). Small spaces are searched exhaustively, larger ones one lever at a time, up to maxEvaluations runs; deterministic only (no Monte Carlo), not a global optimiser. Returns the best candidate's RFC 6902 ops (for preview_changes or propose_change_set), the baseline, alternatives and, for earliest-retirement, milestoneOps that also move the retirement milestone. A job; changes nothing in the plan. Estimates, not advice.",
        input: {
          planId,
          goal: z.enum(["earliest-retirement", "earliest-fi", "max-end-net-worth"]),
          milestoneId: z
            .string()
            .optional()
            .describe(
              "Milestone id from get_plan (default: the retirement or financial-independence milestone).",
            ),
          levers: z
            .array(
              z.discriminatedUnion("kind", [
                z.object({ kind: z.literal("toggle"), flowId: flowRef }),
                z.object({
                  kind: z.literal("scale"),
                  flowId: flowRef,
                  min: z.number().min(0).max(10).default(0.5),
                  max: z.number().min(0).max(10).default(2),
                  steps: z
                    .number()
                    .int()
                    .min(2)
                    .max(21)
                    .default(5)
                    .describe("Evenly spaced factors from min to max (1 is always tried)."),
                }),
                z.object({
                  kind: z.literal("redirect"),
                  flowId: flowRef,
                  accountId: z
                    .string()
                    .optional()
                    .describe("For a debt paydown: the account to contribute to instead."),
                  targetId: z
                    .string()
                    .optional()
                    .describe(
                      "For a contribution: the debt or real asset (its loan) to pay instead.",
                    ),
                }),
              ]),
            )
            .min(1)
            .max(12)
            .describe(
              'e.g. [{"kind":"redirect","flowId":"fl-overpay","accountId":"acc-isa"},{"kind":"scale","flowId":"fl-pension","min":0.5,"max":1.5,"steps":3}]',
            ),
          maxEvaluations: z
            .number()
            .int()
            .min(1)
            .max(1000)
            .default(200)
            .describe("Engine runs allowed (default 200)."),
          alternatives: z.number().int().min(0).max(10).default(5),
          detail,
          wait: waitSeconds,
        },
        hint: CALCULATION,
      },
      async ({ planId, detail, wait, ...request }, extra) => {
        const job = services.sim.startOptimisePlan(planId, request, actor);
        return jobOut(await awaitJob(job, wait, extra), detail);
      },
    );

    tool(
      "strategy_matrix",
      {
        title: "Strategy matrix",
        description:
          "Strategies x metrics (lifetime tax, net legacy, chance of success, final net worth) for the built-in tax/drawdown strategies, with per-column scores (0 worst .. 1 best) and the best row per column. A job; set successRate=false to skip the slow Monte Carlo column.",
        input: { planId, successRate: z.boolean().default(true), wait: waitSeconds },
        hint: CALCULATION,
      },
      async ({ planId, successRate, wait }, extra) => {
        const job = services.sim.startStrategyMatrix(planId, { successRate }, actor);
        return jobOut(await awaitJob(job, wait, extra));
      },
    );

    tool(
      "list_whatif_templates",
      {
        title: "List what-if templates",
        description:
          "Scenario templates (market crash, job loss, career break, retire earlier, downsize, child, inheritance, long-term care, survivor) and the parameters each takes (JSON Schema).",
        input: {},
        hint: { readOnly: true },
      },
      () => services.scenarios.list(),
    );

    tool(
      "survivor_scenarios",
      {
        title: "Survivor scenarios",
        description:
          "For a couple: what if each partner dies at 70 / 80 / 90 (or your ages)? Returns the scenarios (ops) and, with evaluate=true, before/after outcomes. Survivor benefits are NOT added automatically: see each scenario note.",
        input: {
          planId,
          ages: z.array(z.number().int().min(30).max(120)).max(8).optional(),
          evaluate: z.boolean().default(true),
        },
        hint: { readOnly: true },
      },
      ({ planId, ages, evaluate }) => {
        const out = services.scenarios.survivors(planId, { ages, evaluate });
        const people = services.households.get(services.plans.get(planId).householdId).household
          .people.length;
        return people < 2
          ? {
              ...out,
              note: "Survivor scenarios apply to couples; this household has one person, so there are none.",
            }
          : out;
      },
    );

    tool(
      "get_job",
      {
        title: "Get job",
        description:
          "Status and progress of a calculation started by another tool (Monte Carlo, solver...). Includes the (compact) result once finished. Read-only.",
        input: {
          jobId: z.string(),
          detail,
          wait: z.number().min(0).max(110).default(0).describe("Seconds to wait for completion."),
        },
        hint: { readOnly: true },
      },
      async ({ jobId, detail, wait }, extra) => {
        const job = await awaitJob(services.jobs.get(jobId), wait, extra);
        const text = jobOut(job, detail);
        // No template of its own, but a finished Monte Carlo or solver job completes a pending widget.
        return jobWidget(job, text);
      },
    );
  }

  // =============================================================================== write tools (change sets)
  if (ctx.canWrite) {
    tool(
      "cancel_job",
      {
        title: "Cancel job",
        description: "Cancel a queued or running job.",
        input: { jobId: z.string() },
        hint: { readOnly: false, idempotent: true, destructive: true },
      },
      async ({ jobId }) => {
        const j = await services.jobs.cancelAndWait(jobId);
        return { jobId: j.id, status: j.status };
      },
    );

    const opsShape = z
      .array(z.record(z.string(), z.unknown()))
      .min(1)
      .max(100)
      .describe(PLAN_OPS_DESCRIPTION);
    const readable = (cs: ReturnType<Services["changeSets"]["get"]>) => ({
      id: cs.id,
      planId: cs.planId,
      baseVersion: cs.baseVersion,
      status: cs.status,
      summary: cs.summary,
      changes: cs.changes.slice(0, 60).map((c) => c.description),
      ...(cs.preview ? { before: cs.preview.before, after: cs.preview.after } : {}),
      next:
        cs.status === "proposed"
          ? "Show the changes and before/after in chat. Wait for approval before apply_change_set (or discard_change_set if declined)."
          : undefined,
    });
    /** `readable`, with the review widget built from the same change set. */
    const reviewable = (cs: ReturnType<Services["changeSets"]["get"]>) => {
      const text = readable(cs);
      return withWidget(text, () => widgetBuilders.review(widgetEnv, cs, text.changes));
    };

    /** One multi-plan proposal, compact: changes shared by every plan once, then per plan its outcome. */
    const readableGroup = (g: ReturnType<Services["changeSets"]["proposeMany"]>) => {
      const lists = g.changeSets.map((cs) => cs.changes.slice(0, 60).map((c) => c.description));
      const first = JSON.stringify(lists[0] ?? []);
      const same = lists.every((l) => JSON.stringify(l) === first);
      const name = (id: string) => services.plans.tryGet(id)?.name ?? id;
      return {
        groupId: g.groupId,
        status: "proposed",
        summary: g.changeSets[0]?.summary,
        ...(same ? { changes: lists[0] ?? [] } : {}),
        plans: g.changeSets.map((cs, i) => ({
          changeSetId: cs.id,
          planId: cs.planId,
          planName: name(cs.planId),
          baseVersion: cs.baseVersion,
          ...(same ? {} : { changes: lists[i] }),
          ...(cs.preview ? { before: cs.preview.before, after: cs.preview.after } : {}),
        })),
        ...(g.inherited?.length
          ? {
              inherited: g.inherited.map((x) => ({
                planId: x.planId,
                planName: x.planName,
                via: x.viaPlanId,
              })),
            }
          : {}),
        next: "Show each plan’s changes and before/after together in chat. Wait for approval before apply_change_set with this groupId (or discard_change_set if declined).",
      };
    };
    const optionalId = (d: string) => z.string().optional().describe(d);

    tool(
      "propose_change_set",
      {
        title: "Propose change set",
        description:
          "Propose edits to the plan itself WITHOUT applying them: a readable diff and before/after outcomes; nothing changes until apply_change_set. Ops are against the version you read (stale = conflict). Same edit in several plans: planIds or allPlans (one call, a groupId; all or nothing). A separate scenario instead: create_branch.",
        input: {
          planId: optionalId("Default: the main plan (list_plans)."),
          planIds: z.array(z.string()).min(1).max(50).optional().describe("Several plans at once."),
          allPlans: z.boolean().optional().describe("true: every active plan of the household."),
          householdId: optionalId("With allPlans. Default: the only household."),
          ops: opsShape,
          summary: z.string().min(1).max(500).describe("One line: what this does."),
          rationale: z.string().max(4000).optional(),
          baseVersion: z
            .number()
            .int()
            .optional()
            .describe("Plan version you read (default: current)."),
        },
        hint: { readOnly: false },
      },
      async ({ planId, planIds, allPlans, householdId, ops, summary, rationale, baseVersion }) => {
        const targets = [planId !== undefined, planIds !== undefined, allPlans === true];
        if (targets.filter(Boolean).length > 1)
          throw new ApiError(400, "VALIDATION", "give one of planId, planIds or allPlans");
        if (planIds || allPlans) {
          if (baseVersion !== undefined)
            throw new ApiError(
              400,
              "VALIDATION",
              "baseVersion is for one plan; with planIds or allPlans each plan's current version is used",
            );
          return readableGroup(
            services.changeSets.proposeMany(
              {
                householdId: allPlans ? (householdId ?? defaultHouseholdId()) : householdId,
                planIds,
              },
              {
                ops: parseOps(ops),
                summary,
                ...(rationale ? { rationale } : {}),
                preview: true,
              },
              actor,
            ),
          );
        }
        return reviewable(
          services.changeSets.propose(
            planId ?? defaultPlanId(),
            {
              ops: parseOps(ops),
              summary,
              ...(rationale ? { rationale } : {}),
              ...(baseVersion !== undefined ? { baseVersion } : {}),
              preview: true,
            },
            actor,
          ),
        );
      },
    );

    /** The selection of a multi-plan apply or discard, or the single id. */
    const selection = (a: { changeSetId?: string; changeSetIds?: string[]; groupId?: string }) => {
      const given = [a.changeSetId, a.changeSetIds, a.groupId].filter((x) => x !== undefined);
      if (given.length !== 1)
        throw new ApiError(400, "VALIDATION", "give one of changeSetId, changeSetIds or groupId");
      return a.changeSetId !== undefined
        ? { one: a.changeSetId }
        : a.groupId !== undefined
          ? { many: { groupId: a.groupId } }
          : { many: { changeSetIds: a.changeSetIds! } };
    };
    const selectionInput = {
      changeSetId: optionalId("One change set."),
      changeSetIds: z.array(z.string()).min(1).max(50).optional().describe("Several, as one."),
      groupId: optionalId("Every change set of a multi-plan proposal."),
    };

    tool(
      "apply_change_set",
      {
        title: "Apply change set",
        description:
          "Apply a PROPOSED change set to its plan (atomic, recorded in the plan history with your identity), or a group: all or none. Fails with CHANGESET_CONFLICT if a plan changed since the proposal: propose again.",
        input: selectionInput,
        hint: { readOnly: false, destructive: true },
      },
      (args) => {
        const sel = selection(args);
        if (sel.one !== undefined) {
          const out = services.changeSets.apply(sel.one, actor);
          return {
            changeSetId: sel.one,
            status: out.changeSet.status,
            planId: out.plan.id,
            newVersion: out.plan.version,
          };
        }
        const out = services.changeSets.applyMany(sel.many!, actor);
        return {
          ...(out.groupId ? { groupId: out.groupId } : {}),
          status: "applied",
          plans: out.applied.map((a) => ({
            changeSetId: a.changeSet.id,
            planId: a.plan.id,
            planName: a.plan.name,
            newVersion: a.plan.version,
          })),
        };
      },
    );

    tool(
      "discard_change_set",
      {
        title: "Discard change set",
        description: "Discard a proposed change set (or a group's) without applying it.",
        input: selectionInput,
        hint: { readOnly: false, idempotent: true, destructive: true },
      },
      (args) => {
        const sel = selection(args);
        if (sel.one !== undefined) {
          const c = services.changeSets.discard(sel.one);
          return { changeSetId: c.id, status: c.status };
        }
        const out = services.changeSets.discardMany(sel.many!);
        return {
          ...(out.groupId ? { groupId: out.groupId } : {}),
          changeSets: out.changeSets.map((c) => ({
            changeSetId: c.id,
            planId: c.planId,
            status: c.status,
          })),
        };
      },
    );

    tool(
      "propose_revert",
      {
        title: "Propose revert to an earlier version",
        description:
          "Undo, safely: proposes a change set that turns the current plan back into an earlier version (see list_plan_versions). Apply it with apply_change_set.",
        input: { planId, version: z.number().int().min(1) },
        hint: { readOnly: false },
      },
      ({ planId, version }) => {
        const current = services.plans.get(planId);
        const old = services.plans.versionBody(planId, version);
        const diff = services.ctx.deps.diffPlans(current, {
          ...old,
          id: current.id,
          householdId: current.householdId,
          version: current.version,
          createdAt: current.createdAt,
          updatedAt: current.updatedAt,
          ...(current.lineage ? { lineage: current.lineage } : {}),
        });
        if (!diff.patch.length)
          return { message: `plan already equals version ${version}; nothing to revert` };
        return reviewable(
          services.changeSets.propose(
            planId,
            { ops: diff.patch, summary: `Revert to version ${version}`, preview: true },
            actor,
          ),
        );
      },
    );

    tool(
      "record_progress_snapshot",
      {
        title: "Record progress snapshot",
        description:
          "Record today's actual net worth (computed from the household's current balances) as a progress snapshot.",
        input: {
          householdId,
          date: z
            .string()
            .regex(/^\d{4}-\d{2}-\d{2}$/)
            .optional()
            .describe("YYYY-MM-DD (default: today)"),
          note: z.string().max(500).optional(),
        },
        hint: { readOnly: false },
      },
      ({ householdId, date, note }) => {
        const s = services.households.recordCurrent(householdId, {
          source: "api",
          ...(date ? { date } : {}),
          ...(note ? { note } : {}),
        });
        return {
          id: s.id,
          date: s.date,
          netWorth: roundMoney(s.netWorth),
          assets: roundMoney(s.assets),
          liabilities: roundMoney(s.liabilities),
        };
      },
    );

    tool(
      "update_account_balances",
      {
        title: "Update account balances",
        description:
          "Today's balances for many items in one call, each in its own currency: accounts, real-asset values, mortgage/loan balances and debts (all or nothing: an unknown id changes nothing). A mortgage is its real asset's loan: realAssets[].loanBalance, or the asset id in debts. An automatic snapshot preserves any explicit record for today. Set recordSnapshot=false to skip it. Touches no plan. Past balances: preview_balance_history_import.",
        input: {
          householdId,
          accounts: z
            .array(
              z.object({
                accountId: z.string(),
                currency: z
                  .string()
                  .regex(/^[A-Z]{3}$/)
                  .optional()
                  .describe("Account currency, checked against the account."),
                balance: z.number(),
                costBasis: z.number().min(0).optional(),
              }),
            )
            .default([]),
          realAssets: z
            .array(
              z.object({
                assetId: z.string(),
                currentValue: z.number().min(0).optional(),
                loanBalance: z
                  .number()
                  .min(0)
                  .optional()
                  .describe("Outstanding balance of the asset's mortgage/loan."),
              }),
            )
            .default([]),
          debts: z
            .array(
              z.object({
                debtId: z
                  .string()
                  .describe("A debt id, or a real asset id to set its loan balance."),
                balance: z.number().min(0),
              }),
            )
            .default([]),
          asOf: z
            .string()
            .regex(/^\d{4}-\d{2}$/)
            .optional()
            .describe("YYYY-MM the balances are valid for."),
          recordSnapshot: z.boolean().optional(),
        },
        hint: { readOnly: false, idempotent: true, destructive: true },
      },
      ({ householdId, ...u }) => {
        const out = services.households.updateBalances(
          householdId,
          {
            accounts: u.accounts,
            realAssets: u.realAssets,
            debts: u.debts,
            ...(u.asOf ? { asOf: u.asOf } : {}),
            ...(u.recordSnapshot !== undefined ? { recordSnapshot: u.recordSnapshot } : {}),
          },
          undefined,
          actor,
        );
        return {
          updated: out.updated,
          householdVersion: out.version,
          snapshotId: out.snapshot?.id ?? null,
        };
      },
    );

    tool(
      "create_branch",
      {
        title: "Create plan branch",
        description:
          "Store a what-if as a branch: a new plan that follows its parent (untouched), with optional initial ops or a what-if template (templateId and params, as previewed with preview_changes); then simulate or compare it. To change the plan itself: propose_change_set.",
        input: {
          planId,
          name: z.string().min(1).max(120).optional().describe("Required without templateId."),
          description: z.string().max(2000).optional(),
          ops: opsShape.optional(),
          templateId: z.string().optional().describe("A template from list_whatif_templates."),
          params: z
            .record(z.string(), z.unknown())
            .optional()
            .describe("The template's parameters."),
          pinParentVersion: z.boolean().default(false),
        },
        hint: { readOnly: false },
      },
      async ({ planId, name, description, ops, templateId, params, pinParentVersion }) => {
        if (templateId) {
          if (ops) throw new ApiError(400, "VALIDATION", "Pass ops or templateId, not both");
          const out = services.scenarios.createBranch(
            planId,
            templateId,
            params ?? {},
            { name },
            actor,
          );
          return {
            id: out.branch.id,
            name: out.branch.name,
            branchOf: planId,
            version: out.branch.version,
            ops: out.branch.lineage?.patch.length ?? 0,
            notes: out.template.notes,
          };
        }
        if (!name) throw new ApiError(400, "VALIDATION", "name is required without templateId");
        const b = services.plans.createBranch(
          planId,
          {
            name,
            ...(description ? { description } : {}),
            ...(ops ? { patch: parseOps(ops) } : {}),
            pinParentVersion,
          },
          actor,
        );
        return {
          id: b.id,
          name: b.name,
          branchOf: planId,
          version: b.version,
          ops: b.lineage?.patch.length ?? 0,
        };
      },
    );

    tool(
      "apply_csv_import",
      {
        title: "Apply a CSV import",
        description:
          "Apply a CSV import atomically (balances, progress history or transaction-derived expenses). Run preview_csv_import first and show the user the reconciliation. Blocking errors change nothing.",
        input: {
          householdId,
          kind: z.enum(["account-balances", "progress-snapshots", "transactions"]),
          text: z.string().max(2_000_000),
          options: z.record(z.string(), z.unknown()).optional(),
          planId: z.string().optional(),
        },
        hint: { readOnly: false, destructive: true },
      },
      async ({ householdId, kind, text, options, planId }) => {
        const out = (await services.imports.importCsv(
          householdId,
          {
            text,
            kind,
            dryRun: false,
            ...(options ? { options: options as never } : {}),
            ...(planId ? { planId } : {}),
          },
          actor,
        )) as { issueCount: number; changes: unknown; kind: string };
        return { kind: out.kind, applied: true, issueCount: out.issueCount, changes: out.changes };
      },
    );

    tool(
      "apply_balance_history_import",
      {
        title: "Apply a balance-history import",
        description:
          "Use each account’s own currency for balances and household currency for totals. Write a balance-history import atomically (same arguments as preview_balance_history_import, which you must run first and show the user). Repeating it changes nothing. Errors change nothing and list dates, keys and cell references.",
        input: historyInput,
        hint: { readOnly: false, idempotent: true, destructive: true },
      },
      async (args) => compactHistory(await runHistory(args, false)),
    );

    // ----------------------------------------------------------------------------- plan lifecycle
    const expectedVersion = z
      .number()
      .int()
      .optional()
      .describe("Plan version you read (list_plans); if the plan has moved on, nothing changes.");
    const planRow = (p: ReturnType<Services["plans"]["get"]>) => ({
      id: p.id,
      name: p.name,
      version: p.version,
      isMain: p.isMain,
      status: p.status,
    });

    tool(
      "duplicate_plan",
      {
        title: "Duplicate plan",
        description:
          "Copy a plan into a new, independent plan (not a branch: later edits to either plan do not reach the other). The copy is active and not the main plan; the original is untouched.",
        input: {
          planId,
          name: z
            .string()
            .min(1)
            .max(120)
            .optional()
            .describe('Name of the copy (default: "<name> (copy)").'),
        },
        hint: { readOnly: false },
      },
      ({ planId, name }) => ({
        ...planRow(services.plans.duplicate(planId, { name }, actor)),
        copiedFrom: planId,
      }),
    );

    tool(
      "rename_plan",
      {
        title: "Rename plan",
        description:
          "Change a plan's name (and optionally its description). Recorded in the plan history.",
        input: {
          planId,
          name: z.string().min(1).max(120),
          description: z.string().max(2000).optional(),
          expectedVersion,
        },
        hint: { readOnly: false, idempotent: true, destructive: true },
      },
      ({ planId, name, description, expectedVersion }) => {
        const before = services.plans.get(planId);
        const ops: PatchOp[] = [{ op: "replace", path: "/name", value: name }];
        if (description !== undefined)
          ops.push({
            op: before.description === undefined ? "add" : "replace",
            path: "/description",
            value: description,
          });
        const p = services.plans.patch(
          planId,
          ops,
          expectedVersion,
          actor,
          `renamed from '${before.name}' to '${name}'`,
        );
        return { ...planRow(p), previousName: before.name };
      },
    );

    tool(
      "set_main_plan",
      {
        title: "Set main plan",
        description:
          "Make a plan the household's main plan (the default for every tool). The previous main plan stays, as an ordinary plan; an archived plan is made active again.",
        input: { planId, expectedVersion },
        hint: { readOnly: false, idempotent: true, destructive: true },
      },
      ({ planId, expectedVersion }) => {
        const householdId = services.plans.get(planId).householdId;
        const previous = services.plans
          .list({ householdId })
          .find((p) => p.isMain && p.id !== planId);
        const p = services.plans.setMain(planId, expectedVersion, actor);
        return { ...planRow(p), previousMain: previous?.id ?? null };
      },
    );

    tool(
      "set_plan_archived",
      {
        title: "Archive or unarchive plan",
        description:
          "Archive a plan (kept with its history, hidden from active lists) or, with archived=false, make it active again. Nothing is deleted. The main plan cannot be archived: set_main_plan on another plan first.",
        input: { planId, archived: z.boolean(), expectedVersion },
        hint: { readOnly: false, idempotent: true, destructive: true },
      },
      ({ planId, archived, expectedVersion }) =>
        planRow(services.plans.setArchived(planId, archived, expectedVersion, actor)),
    );

    // ----------------------------------------------------------------------------- household edits
    const itemKind = z.enum(["account", "realAsset", "debt", "person", "dependent"]);
    const householdOps = z
      .array(
        z.discriminatedUnion(
          "action",
          [
            z.object({
              action: z.literal("add"),
              kind: itemKind,
              item: z
                .record(z.string(), z.unknown())
                .describe(
                  'The new item as in get_household detail="full"; id optional, owner a person id or "joint", balance a plain number in major units. Account with fixed growth: {"name":"Easy-access savings","type":"savings","owner":"joint","balance":20000,"behaviour":{"growth":{"kind":"fixed","rate":0.045}}}.',
                ),
            }),
            z.object({
              action: z.literal("update"),
              kind: itemKind,
              id: z.string(),
              changes: z
                .record(z.string(), z.unknown())
                .describe(
                  'JSON merge patch: only the fields to change; null removes an optional field; unknown fields are ignored. Rates are fractions (0.045 = 4.5%), months "YYYY-MM". Fixed annual growth on any account, cash and savings included: {"behaviour":{"growth":{"kind":"fixed","rate":0.045}}} ({"kind":"inherit"} returns to the plan\'s rates). Debt rate: {"interest":{"apr":0.049}}. Archive: {"archived":true}.',
                ),
            }),
            z.object({ action: z.literal("remove"), kind: itemKind, id: z.string() }),
            z
              .object({
                action: z.literal("convertCurrency"),
                kind: z.enum(["account", "realAsset", "debt"]),
                id: z.string(),
                to: z.string().describe("ISO 4217 code, e.g. AED."),
                rate: z
                  .number()
                  .positive()
                  .optional()
                  .describe(
                    "Units of `to` per 1 unit of the item's current currency. Default: the household's FX rates (set_fx_rate).",
                  ),
              })
              .describe(
                'Hold an item in another currency: sets its currency and converts every amount in it (balance, cost basis, value, purchase price, loan, payments, costs, rent) at the FX rate, to 2 decimals. Use this, not an update of "currency", when the amounts were in the old currency: {"action":"convertCurrency","kind":"account","id":"acc-cash","to":"EUR"}.',
              ),
            z.object({
              action: z.literal("updateHousehold"),
              changes: z
                .object({
                  name: z.string().min(1).max(120).optional(),
                  location: z
                    .object({
                      country: z.string(),
                      region: z.string().optional(),
                      locality: z.string().optional(),
                    })
                    .optional(),
                  locale: z.string().optional(),
                })
                .strict()
                .describe(
                  "Household name, location (tax residence) or locale. The household currency cannot be changed here.",
                ),
            }),
          ],
          { error: householdActionError },
        ),
      )
      .min(1)
      .max(50)
      .describe(
        'Applied in order, all or nothing. kind realAsset holds a property and its mortgage (loan). Not RFC 6902: e.g. [{"action":"update","kind":"account","id":"acc-cash","changes":{"balance":30000}}].',
      );
    const parseHouseholdOps = (ops: unknown) => z.array(HouseholdChangeOp).parse(ops);

    tool(
      "preview_household_change",
      {
        title: "Preview household change",
        description:
          "Dry run of household edits (plan edits: preview_changes): add, update or remove accounts, real assets (a property with its mortgage), debts, people and dependents; convertCurrency moves an account, asset or debt into another currency; or change the name, location or locale. Returns each change in words, warnings (e.g. a currency relabel that leaves amounts unconverted), the householdVersion for apply_household_change and the main plan's outcome before and after. Removing something a plan uses is refused, naming the users. The household currency cannot change here. Many balances: update_account_balances.",
        input: { householdId, operations: householdOps },
        hint: { readOnly: true },
      },
      ({ householdId, operations }) => {
        const out = services.households.applyChanges(
          householdId,
          parseHouseholdOps(operations),
          { dryRun: true },
          actor,
        );
        const main = services.plans.list({ householdId, status: "active" }).find((p) => p.isMain);
        let mainPlan: Record<string, unknown> | null = null;
        if (main)
          try {
            const before = services.sim.projection(main.id, { trace: "off" }).result;
            const { input } = services.sim.inputFor(main.id, { trace: "off" });
            const after = services.ctx.deps.simulate({
              ...input,
              household: out.household,
              finances: out.finances,
            });
            mainPlan = {
              planId: main.id,
              name: main.name,
              before: outcomeOf(before),
              after: outcomeOf(after),
            };
          } catch (err) {
            mainPlan = { planId: main.id, name: main.name, error: describeError(err).message };
          }
        return {
          householdId,
          householdVersion: out.version,
          changes: out.changes,
          ...(out.warnings.length ? { warnings: out.warnings } : {}),
          ...(mainPlan ? { mainPlan } : {}),
          next: "Show the user the changes, then call apply_household_change with the same operations and this householdVersion.",
        };
      },
    );

    tool(
      "apply_household_change",
      {
        title: "Apply household change",
        description:
          "Store the household edits you previewed with preview_household_change (same operations). All or nothing; VERSION_CONFLICT if the household changed since householdVersion. Items plans use cannot be removed (archive them). Balance changes also update today's automatic progress snapshot when those are on.",
        input: {
          householdId,
          operations: householdOps,
          householdVersion: z
            .number()
            .int()
            .describe("householdVersion from preview_household_change (or get_household)."),
        },
        hint: { readOnly: false, destructive: true },
      },
      ({ householdId, operations, householdVersion }) => {
        const out = services.households.applyChanges(
          householdId,
          parseHouseholdOps(operations),
          { expected: householdVersion, dryRun: false },
          actor,
        );
        return {
          applied: true,
          householdId,
          householdVersion: out.version,
          changes: out.changes,
          ...(out.warnings.length ? { warnings: out.warnings } : {}),
          snapshotId: out.snapshot?.id ?? null,
        };
      },
    );
  }

  // =============================================================================== multi-currency
  if (canRead) {
    tool(
      "cross_border_rules",
      {
        title: "Cross-border rule tables",
        description:
          "The tables the engine uses. kind='countries' (which countries have rules, tax currency, treaties, pegs); 'non-resident' (how `country` taxes non-residents per income category and its wrappers); 'treaty' (the `country`-`otherCountry` treaty with each category's allocation both ways, or the fallback); 'wrappers' (how `country` as residence treats accounts of `otherCountry`); 'simplifications' (known limitations for the countries given).",
        input: {
          kind: z.enum(["countries", "non-resident", "treaty", "wrappers", "simplifications"]),
          country: z.string().length(2).optional(),
          otherCountry: z.string().length(2).optional(),
        },
        hint: { readOnly: true },
      },
      ({ kind, country, otherCountry }) => {
        const need = (v: string | undefined, name: string) => {
          if (!v)
            throw new ApiError(
              400,
              "VALIDATION",
              `kind='${kind}' needs ${name} (ISO alpha-2, e.g. GB).`,
            );
          return v;
        };
        switch (kind) {
          case "countries":
            return services.crossBorder.countries();
          case "non-resident": {
            const { sources: _s, ...rules } = services.crossBorder.nonResidentRules(
              need(country, "country"),
            );
            return rules;
          }
          case "treaty":
            return services.crossBorder.treaty(
              need(country, "country"),
              need(otherCountry, "otherCountry"),
            );
          case "wrappers":
            return services.crossBorder.wrappers({
              residence: country,
              accountCountry: otherCountry,
            });
          case "simplifications":
            return services.crossBorder.simplifications(
              [country, otherCountry].filter(Boolean) as string[],
            );
        }
      },
    );
  }
  if (ctx.canWrite) {
    tool(
      "set_fx_rate",
      {
        title: "Set an FX rate",
        description:
          "Add, update or remove one FX pair (base units per 1 unit of `from` when `to` is the base currency). rate=null removes the pair: plans still holding that currency fail to project until one exists again. annualDrift moves the rate over the plan (e.g. -0.02 = the foreign currency falls 2% a year).",
        input: {
          householdId,
          from: z.string().length(3),
          to: z.string().length(3),
          rate: z.number().positive().nullable(),
          annualDrift: z.number().min(-0.5).max(0.5).default(0),
        },
        hint: { readOnly: false, idempotent: true, destructive: true },
      },
      ({ householdId, from, to, rate, annualDrift }) =>
        rate === null
          ? {
              version: services.households.deleteFx(
                householdId,
                from.toUpperCase(),
                to.toUpperCase(),
                undefined,
                actor,
              ),
            }
          : services.households.upsertFx(
              householdId,
              { from: from.toUpperCase(), to: to.toUpperCase(), rate, annualDrift },
              undefined,
              actor,
            ),
    );
  }

  // =============================================================================== check-ins, notifications, sharing
  if (canRead) {
    tool(
      "get_plan_health_history",
      {
        title: "Plan health history",
        description:
          "A plan's check-in history, newest first: chance of success, FI year, net worth versus plan, milestones and findings. Check-ins run on a schedule (get_checkin_schedule) or via run_checkin.",
        input: { planId, limit: z.number().int().min(1).max(200).default(20) },
        hint: { readOnly: true },
      },
      ({ planId, limit }) => ({
        planId,
        items: services.checkins.history(planId, { limit }).map((h) => ({
          id: h.id,
          takenAt: h.takenAt,
          trigger: h.trigger,
          planVersion: h.planVersion,
          successRate: h.successRate,
          fiYear: h.fiYear,
          actualNetWorth: h.actualNetWorth,
          plannedNetWorth: h.plannedNetWorth,
          netWorthVsPlan: h.netWorthVsPlan,
          depletionYear: h.depletionYear,
          findings: h.findings.filter((f) => f.severity !== "info").length,
        })),
      }),
    );

    tool(
      "list_notifications",
      {
        title: "List notifications",
        description:
          "Notifications raised by check-ins: chance of success moved, a milestone slipped, a new assumption finding, net worth behind plan. Newest first.",
        input: {
          unreadOnly: z.boolean().default(true),
          planId: z.string().optional(),
          limit: z.number().int().min(1).max(100).default(20),
        },
        hint: { readOnly: true },
      },
      ({ unreadOnly, planId, limit }) => ({
        unread: services.checkins.unreadCount(),
        items: services.checkins.notifications({ unread: unreadOnly, planId, limit }),
      }),
    );

    tool(
      "get_checkin_schedule",
      {
        title: "Check-in schedule",
        description:
          "How often plans are re-run automatically, the change thresholds, and the last and next run.",
        input: {},
        hint: { readOnly: true },
      },
      () => services.checkins.getConfig(),
    );

    tool(
      "what_changed_since_checkin",
      {
        title: "What changed since my last check-in",
        description:
          "What changed since the last check-in: material changes (success rate, milestones, findings, net worth versus plan), the edits since and by whom, and notifications; the stored chance of success, nothing saved (run_checkin takes a new one). " +
          "byCause=true: why the headline results (chance of success, FI year, end net worth in today's money) moved between two check-ins, split by cause: Glideworth's side (engine, tax tables, market history), time passing, balances versus what the plan expected, household details and plan edits (each named and sized); causes apply one at a time in `order`, the parts add up to the total, any remainder `unexplained`; older check-ins give the total only (available=false). Recomputes in memory (Monte Carlo, seconds). Estimates, not advice.",
        input: {
          planId,
          since: z
            .string()
            .optional()
            .describe("ISO time to compare from (default: the last check-in)."),
          byCause: z.boolean().default(false),
          from: z
            .string()
            .optional()
            .describe("byCause: check-in id to compare from (default: the latest)."),
          to: z.string().optional().describe("byCause: check-in id to compare to (default: now)."),
        },
        hint: { readOnly: true },
      },
      // No refresh option: taking a check-in stores it, so a read-only tool must not (run_checkin does).
      async ({ planId, since, byCause, from, to }) =>
        byCause
          ? services.checkins.resultChange(planId, { from, to })
          : services.checkins.sinceLastCheckin(planId, { since }, actor),
    );
  }

  if (canSim) {
  }

  if (ctx.canWrite) {
    tool(
      "run_checkin",
      {
        title: "Run a check-in now",
        description:
          "Re-run the plan (projection, Monte Carlo chance of success, assumption audit) and store the result in the plan health history. Returns the material changes against the previous check-in; they are also stored as notifications and sent as webhooks.",
        input: { planId },
        // Webhooks go to the workspace's own URLs outside Glideworth, so the effect reaches the open world.
        hint: { readOnly: false, openWorld: true },
      },
      async ({ planId }) => {
        const r = await services.checkins.runPlan(planId, "api", actor);
        return {
          health: { ...r.health, milestones: undefined, findings: r.health.findings.length },
          changes: r.changes,
        };
      },
    );

    tool(
      "mark_notifications_read",
      {
        title: "Mark notifications read",
        description: "Mark notifications as read: give ids, or all=true.",
        input: { ids: z.array(z.string()).max(200).optional(), all: z.boolean().default(false) },
        hint: { readOnly: false, idempotent: true, destructive: true },
      },
      ({ ids, all }) => ({ marked: services.checkins.markRead(all ? "all" : (ids ?? [])) }),
    );

    tool(
      "set_checkin_schedule",
      {
        title: "Set check-in schedule",
        description:
          "Change the schedule: enabled, cadence (daily/weekly/monthly/quarterly), thresholds, Monte Carlo trials.",
        input: {
          enabled: z.boolean().optional(),
          cadence: z.enum(["daily", "weekly", "monthly", "quarterly"]).optional(),
          successRateDelta: z.number().min(0.001).max(1).optional(),
          milestoneSlipMonths: z.number().int().min(1).max(600).optional(),
          netWorthBehindPlan: z.number().min(0.01).max(1).optional(),
        },
        hint: { readOnly: false, idempotent: true, destructive: true },
      },
      ({ enabled, cadence, successRateDelta, milestoneSlipMonths, netWorthBehindPlan }) =>
        services.checkins.setConfig({
          ...(enabled !== undefined ? { enabled } : {}),
          ...(cadence ? { cadence } : {}),
          thresholds: {
            ...(successRateDelta !== undefined ? { successRateDelta } : {}),
            ...(milestoneSlipMonths !== undefined ? { milestoneSlipMonths } : {}),
            ...(netWorthBehindPlan !== undefined ? { netWorthBehindPlan } : {}),
          },
        }),
    );

    tool(
      "create_share_link",
      {
        title: "Create a share link",
        description:
          "Create an expiring, revocable read-only link to a plan’s results. privacy: full (amounts), percent (percentages of the starting net worth) or hidden (no amounts). The token is returned once: give the user the path (open it on this Glideworth instance).",
        input: {
          planId,
          label: z.string().max(120).optional(),
          privacy: z.enum(["full", "percent", "hidden"]).default("percent"),
          expiresInDays: z.number().int().min(1).max(365).default(14),
        },
        hint: { readOnly: false, openWorld: true },
      },
      async ({ planId, label, privacy, expiresInDays }) => {
        const out = await services.shares.create(
          planId,
          { label, privacy, basis: "real", expiresInDays, includeSuccessRate: true },
          actor,
        );
        return {
          link: out.link,
          token: out.token,
          path: `/share/${out.token}`,
          apiPath: `/api/v1/shared/${out.token}`,
        };
      },
    );

    tool(
      "list_share_links",
      {
        title: "List share links",
        description: "Share links (status, expiry, views); tokens are never shown again.",
        input: { planId: z.string().optional() },
        hint: { readOnly: true },
      },
      ({ planId }) => ({ items: services.shares.list(planId) }),
    );

    tool(
      "revoke_share_link",
      {
        title: "Revoke a share link",
        description: "Stop a share link working immediately.",
        input: { linkId: z.string() },
        hint: { readOnly: false, idempotent: true, destructive: true },
      },
      ({ linkId }) => services.shares.revoke(linkId),
    );
  }

  if (views.size)
    tool(
      "display_result",
      {
        title: "Display a final result",
        description:
          "Optional final chart or comparison. Skip for simple answers, progress and approvals. Use get_job with {jobId} after success or original arguments to recalculate.",
        input: { source: z.enum(DISPLAY_SOURCES), arguments: z.record(z.string(), z.unknown()) },
        hint: { readOnly: true },
      },
      async ({ source, arguments: input }, extra) => {
        const render = views.get(source);
        if (!render) throw new ApiError(403, "FORBIDDEN", "Source unavailable with these scopes.");
        const result = await render(input, extra);
        if (!(result instanceof WithWidget))
          throw new ApiError(
            400,
            "VALIDATION",
            "No interactive view. For running jobs, wait for get_job to succeed. Only Monte Carlo and supported solver jobs have views.",
          );
        return result;
      },
    );

  registerResources(server, ctx);
  registerWidgetResource(server, widgetEnv.webUrl);
  registerPrompts(server, ctx);
  return server;
}
