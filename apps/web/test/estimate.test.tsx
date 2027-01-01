import { buildSimulationInput, simulate } from "@glideworth/core";
import { createSampleDocument } from "@glideworth/core/samples";
import { QueryClient } from "@tanstack/react-query";
import { persistWorkspace } from "../src/features/import/persist";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readHandoff, stashHandoff } from "../src/features/cloud/handoff";
import { buildSetupDocument, defaultAnswers } from "../src/features/onboarding/build-document";
import {
  Estimate,
  estimateAnswers,
  estimateCountry,
  keepEstimate,
  readEstimate,
} from "../src/features/onboarding/estimate";
import { COUNTRY_LIST, regionRequired } from "../src/lib/countries";
import { createAppRouter } from "../src/router";
import { mockFetch, renderWithClient, signedOut } from "./cloud-helpers";

const now = new Date("2026-11-15T12:00:00Z");
const example: Estimate = {
  country: "GB",
  region: "ENG",
  age: 44,
  retire: 60,
  until: 92,
  invested: 234567,
  salary: 68000,
  monthly: 2400,
};

beforeEach(() => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  window.matchMedia ??= ((media: string) => ({
    matches: false,
    media,
    addEventListener() {},
    removeEventListener() {},
  })) as never;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
  Element.prototype.scrollTo ??= () => undefined;
  Element.prototype.scrollIntoView ??= () => undefined;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("personal projection", () => {
  it.each(COUNTRY_LIST.filter((c) => estimateCountry(c.code)))(
    "projects $code with local taxes and only the entered income",
    ({ code, regions }) => {
      const region = regionRequired(code) ? regions![0]!.value : defaultAnswers(code).region;
      const e = Estimate.parse({ ...example, country: code, region });
      const doc = buildSetupDocument(estimateAnswers(e, now), { now });
      const plan = doc.plans[0]!;
      expect(doc.household.people[0]?.birthMonth).toBe("1982-11");
      expect(doc.finances.accounts).toHaveLength(1);
      expect(doc.finances.accounts[0]).toMatchObject({
        balance: example.invested,
        costBasis: example.invested,
      });
      expect(plan.income.map((i) => i.type)).toEqual(["salary"]);
      expect(plan.tax.mode).toBe("estimate");
      expect(plan.flows).toHaveLength(1);
      expect(plan.flows[0]).toMatchObject({ method: { kind: "percentOfRemaining", share: 1 } });
      const result = simulate(buildSimulationInput(doc, plan.id));
      expect(result.summary.retirementMonth).toBe("2042-11");
      expect(result.meta.endMonth.slice(0, 4)).toBe("2074");
      expect(Number.isFinite(result.summary.endNetWorthReal)).toBe(true);
    },
  );
  it("reports an immediate shortfall when retired with nothing to draw", () => {
    const doc = buildSetupDocument(
      estimateAnswers({ ...example, age: 60, invested: 0, salary: 0 }, now),
      { now },
    );
    const result = simulate(buildSimulationInput(doc, doc.plans[0]!.id));
    expect(result.summary.firstShortfallYear).toBe(2026);
  });
  it("rejects incompatible locations, malformed inputs and expired drafts", () => {
    for (const bad of [
      { country: "US", region: undefined },
      { country: "US" },
      { region: "XX" },
      { country: "XX" },
      { age: 45.5 },
      { retire: 40 },
      { monthly: 0 },
      { until: 60 },
      { salary: -1 },
      { invested: Infinity },
      { name: "Extra text" },
    ]) {
      expect(Estimate.safeParse({ ...example, ...bad }).success).toBe(false);
    }
    expect(keepEstimate(example)).toBe(true);
    expect(readEstimate()).toEqual(example);
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 24 * 60 * 60 * 1000);
    expect(readEstimate()).toBeNull();
    expect(localStorage.getItem("glideworth.estimate.v1")).toBeNull();
    localStorage.setItem("glideworth.estimate.v1", "{malformed");
    expect(readEstimate()).toBeNull();
    expect(localStorage.getItem("glideworth.estimate.v1")).toBeNull();
  });
  it("handles storage denial and gives a newer calculator link precedence", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
      throw new Error("blocked");
    });
    expect(keepEstimate(example)).toBe(false);
    keepEstimate(example);
    stashHandoff({ tool: "fire", values: { age: "47" } });
    expect(readEstimate()).toBeNull();
  });
});

async function open(path: string, cloud = false) {
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  await router.load();
  renderWithClient(<RouterProvider router={router} />, cloud ? signedOut() : { kind: "disabled" });
  return router;
}

describe("the public estimate and review", () => {
  it("updates locally without reading a workspace, then continues through a clean sign-up URL", async () => {
    const server = mockFetch({});
    stashHandoff({ tool: "fire", values: { age: "47" } });
    const router = await open("/try?country=gb", true);
    expect(((await screen.findByLabelText("Country")) as HTMLSelectElement).value).toBe("GB");
    const change = (name: string, value: string) =>
      fireEvent.change(screen.getByLabelText(name), { target: { value } });
    change("Your age", "44");
    change("Retire at", "60");
    change("Savings and investments today", "234,567");
    change("Annual salary before tax", "68,000");
    change("Monthly spending", "0");
    expect(screen.getByText("Enter a positive amount.")).toBeTruthy();
    change("Monthly spending", "65000");
    expect(await screen.findByText(/First shortfall in/)).toBeTruthy();
    change("Monthly spending", "800");
    expect(screen.queryByText(/First shortfall in/)).toBeNull();
    expect(await screen.findByText(/Spending covered to age/)).toBeTruthy();
    change("Retire at 60", "61");
    const save = await screen.findByRole("button", { name: "Sign up to save my estimate" });
    expect(readEstimate()).toBeNull();
    expect(JSON.stringify(localStorage)).not.toContain("234567");
    expect(server.calls).toEqual([]);
    fireEvent.click(save);
    expect(
      await screen.findByText(
        /Confirm your email in this browser to review your retirement estimate/,
      ),
    ).toBeTruthy();
    expect(router.state.location.href).toBe("/signup");
    expect(readHandoff()).toBeNull();
    expect(readEstimate()).toEqual({ ...example, monthly: 800, retire: 61 });
    expect(server.calls).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Forget estimate" }));
    expect(readEstimate()).toBeNull();
  });

  it("makes the estimate available on self-host before authentication and requires a US state", async () => {
    const server = mockFetch({
      "GET /api/v1/auth/status": { authenticated: false, setupRequired: false },
    });
    const router = createAppRouter(createMemoryHistory({ initialEntries: ["/try?country=US"] }));
    await router.load();
    renderWithClient(<RouterProvider router={router} />);
    expect(await screen.findByText(/Choose your state for a local tax estimate/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Use example numbers" }));
    expect(await screen.findByRole("button", { name: "Review in guided setup" })).toBeTruthy();
    expect(server.calls.map((c) => c.path)).toEqual(["/api/v1/auth/status"]);
    expect(readEstimate()).toBeNull();
  });

  it("opens an editable review after verification and does not submit the estimate in advance", async () => {
    const server = mockFetch({
      "GET /api/v1/households": { items: [] },
      "GET /api/v1/settings": {},
      "PATCH /api/v1/settings": {},
    });
    keepEstimate(example);
    await open("/welcome");
    expect(screen.queryByText(/234,567/)).toBeNull();
    fireEvent.click(await screen.findByRole("link", { name: "Review my estimate" }));
    expect(await screen.findByText("Review your estimate")).toBeTruthy();
    expect(screen.getAllByText(/234,567/).length).toBeGreaterThan(0);
    expect(server.last("POST /api/v1/import")).toBeUndefined();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByRole("heading", { name: "What you spend" })).toBeTruthy();
    expect(readEstimate()).toEqual(example);
  });

  it("creates exactly the reviewed plan and drops the browser draft only after a successful import", async () => {
    const server = mockFetch({
      "GET /api/v1/households": { items: [] },
      "GET /api/v1/settings": {},
      "PATCH /api/v1/settings": {},
      "POST /api/v1/import": {
        format: "glideworth",
        dryRun: false,
        imported: true,
        householdId: "hh-main",
        issues: [],
        stats: {},
      },
    });
    keepEstimate(example);
    await open("/welcome/setup?from=estimate");
    const create = await screen.findByRole("button", { name: "Create my plan" });
    await waitFor(() => expect(create.hasAttribute("disabled")).toBe(false));
    expect(readEstimate()).toEqual(example);
    expect(server.last("POST /api/v1/import")).toBeUndefined();
    fireEvent.click(create);
    await waitFor(() => expect(readEstimate()).toBeNull());
    const now = new Date();
    const preview = buildSetupDocument(estimateAnswers(example, now), { now });
    const posted = server.last("POST /api/v1/import")!.body as {
      mode: string;
      data: typeof preview;
    };
    expect(posted.mode).toBe("create");
    expect(posted.data.household).toEqual(preview.household);
    expect(posted.data.finances).toEqual(preview.finances);
    const project = (doc: typeof preview) =>
      simulate(buildSimulationInput(doc, doc.plans[0]!.id)).summary;
    expect(project(posted.data)).toEqual(project(preview));
  });

  it("offers setup from a seeded workspace without replacing anything on entry", async () => {
    const doc = createSampleDocument();
    const server = mockFetch({
      "GET /api/v1/households": { items: [doc.household] },
      "GET /api/v1/settings": {},
      "GET /api/v1/households/hh-sample/document": doc,
    });
    const router = await open("/settings");
    const link = await screen.findByRole("link", { name: "Start my own" });
    expect(screen.getByText("Sample household")).toBeTruthy();
    fireEvent.click(link);
    await waitFor(() => expect(router.state.location.pathname).toBe("/welcome/setup"));
    expect(server.last("POST /api/v1/import")).toBeUndefined();
  });

  it("retires cached sample data as soon as the server accepts setup", async () => {
    const qc = new QueryClient();
    qc.setQueryData(["workspace"], { source: "api", doc: createSampleDocument() });
    const keys = [
      ["health", "plan-main"],
      ["notifications"],
      ["plan-versions", "plan-main", 1],
      ["snapshots", "hh-sample"],
      ["share-links", "all"],
    ];
    for (const key of keys) qc.setQueryData(key, ["sample"]);
    const server = mockFetch({
      "POST /api/v1/import": {
        format: "glideworth",
        dryRun: false,
        imported: true,
        householdId: "hh-sample",
        issues: [],
        stats: {},
      },
    });
    const doc = buildSetupDocument(estimateAnswers(example, now), { now });
    await persistWorkspace(qc, doc);
    expect(server.last("POST /api/v1/import")?.body).toMatchObject({
      mode: "replace",
      data: {
        household: { id: "hh-sample" },
        plans: [{ id: doc.plans[0]!.id, householdId: "hh-sample" }],
      },
    });
    expect(qc.getQueryData(["workspace"])).toMatchObject({
      doc: { plans: doc.plans.map((p) => ({ id: p.id })), progress: [] },
    });
    for (const key of keys) expect(qc.getQueryData(key)).toBeUndefined();
    qc.clear();
  });

  it("requires replacement confirmation when a household already exists", async () => {
    const doc = createSampleDocument();
    const server = mockFetch({
      "GET /api/v1/households": { items: [doc.household] },
      "GET /api/v1/settings": {},
      [`GET /api/v1/households/${doc.household.id}/document`]: doc,
    });
    keepEstimate(example);
    await open("/welcome/setup?from=estimate");
    await screen.findByText(/Creating this plan would replace/);
    fireEvent.click(screen.getByRole("button", { name: "Create my plan" }));
    const dialog = await screen.findByText("Replace your current data?");
    expect(server.last("POST /api/v1/import")).toBeUndefined();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(dialog.isConnected).toBe(false));
    expect(server.last("POST /api/v1/import")).toBeUndefined();
    expect(readEstimate()).toEqual(example);
  });
});

it("saves only the selected pension, mix and savings choices from all six guided steps", async () => {
  vi.spyOn(navigator, "language", "get").mockReturnValue("en-GB");
  const server = mockFetch({
    "GET /api/v1/households": { items: [] },
    "GET /api/v1/settings": {},
    "PATCH /api/v1/settings": {},
    "GET /api/v1/me/preferences": {},
    "PATCH /api/v1/me/preferences": ({ body }) => body as object,
    "POST /api/v1/import": {
      format: "glideworth",
      dryRun: false,
      imported: true,
      householdId: "hh-main",
      issues: [],
      stats: {},
    },
  });
  await open("/welcome/setup");
  const next = () => fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  const set = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  await screen.findByRole("heading", { name: "Where you live" });
  next();
  set("First name", "Alex");
  next();
  set("Workplace pension balance", "50000");
  next();
  const include = screen.getByRole("switch", { name: "Include the full State Pension estimate" });
  expect(include.getAttribute("aria-checked")).toBe("false");
  fireEvent.click(include);
  next();
  set("Everyday essentials", "1200");
  next();
  expect(screen.getByText(/We include the full/)).toBeTruthy();
  expect(
    screen
      .getByRole("switch", { name: "Use suggested savings rules" })
      .getAttribute("aria-checked"),
  ).toBe("false");
  set("Bonds in your investment mix", "35");
  expect(server.last("POST /api/v1/import")).toBeUndefined();
  fireEvent.click(screen.getByRole("button", { name: "Create my plan" }));
  await waitFor(() => expect(server.last("PATCH /api/v1/me/preferences")).toBeTruthy());
  const body = server.last("POST /api/v1/import")!.body as {
    data: ReturnType<typeof buildSetupDocument>;
  };
  const plan = body.data.plans[0]!;
  expect(plan.income.filter((i) => i.type === "state-pension")).toHaveLength(1);
  expect(plan.assumptions.bondAllocation).toMatchObject({ kind: "fixed", share: 0.35 });
  expect(plan.flows).toEqual([]);
  expect(server.last("PATCH /api/v1/me/preferences")!.body).toMatchObject({
    assumptionReviews: expect.arrayContaining([
      expect.objectContaining({ source: "entered", reviewed: false }),
      expect.objectContaining({ source: "estimate", reviewed: false }),
    ]),
  });
});
