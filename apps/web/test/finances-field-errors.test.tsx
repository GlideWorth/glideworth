/**
 * Bug hunt finding 4: typing a percentage into a share field (3000 for a bond share) reached the
 * document as 30, a raw ZodError ("too_big, maximum 1", path bondAllocation.share) reached the
 * screen, and while one field was invalid nothing else in the household was saved.
 */
import { CurrentFinances, Household, type Plan } from "@glideworth/core";
import { createSampleDocument } from "@glideworth/core/samples";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { NumberInput, PercentInput } from "../src/components/ui/number-input";
import { AccountBehaviourEditor } from "../src/features/finances/account-behaviour";
import {
  editHousehold,
  editPlan,
  getEntity,
  type HouseholdEntity,
  loadDocument,
  planKey,
  resetEditorStore,
  useEditorStore,
} from "../src/features/plan-editor/state/doc-store";
import { onlyItemIssues, savablePart } from "../src/features/plan-editor/state/partial-save";
import { flushSaves, restoreDrafts } from "../src/features/plan-editor/state/sync";
import { heldFieldErrors } from "../src/lib/field-errors";

const Bundle = z.object({ household: Household, finances: CurrentFinances });

afterEach(() => {
  cleanup();
  localStorage.clear();
});

function withWorkspace(children: React.ReactNode) {
  const qc = new QueryClient();
  qc.setQueryData(["workspace"], {
    doc: { household: { locale: "en-US", currency: "USD" }, settings: {} },
    source: "sample",
  });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

function Share({ seen }: { seen: (number | null)[] }) {
  const [value, setValue] = useState<number | null>(0.4);
  return (
    <PercentInput
      share
      aria-label="Bond share"
      value={value}
      onValueChange={(v) => {
        setValue(v);
        seen.push(v);
      }}
    />
  );
}

describe("percentage fields", () => {
  it("keeps 3000% out of a share field, says why at the field, and accepts 30%", () => {
    const seen: (number | null)[] = [];
    render(withWorkspace(<Share seen={seen} />));
    const input = screen.getByLabelText("Bond share");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "3000" } });
    expect(seen).toEqual([]);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("alert").textContent).toContain("Must be at most 100%");
    expect(heldFieldErrors()).toBe(1);
    // Leaving the field keeps what was typed so the user can see and fix it.
    fireEvent.blur(input);
    expect((input as HTMLInputElement).value).toBe("3000");
    expect(seen).toEqual([]);

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "30" } });
    expect(seen).toEqual([0.3]);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(heldFieldErrors()).toBe(0);
  });

  it("rejects a negative share and lets a rate go negative", () => {
    const seen: (number | null)[] = [];
    function Rate() {
      const [v, setV] = useState<number | null>(0.05);
      return (
        <PercentInput
          aria-label="Growth"
          value={v}
          onValueChange={(n) => {
            setV(n);
            seen.push(n);
          }}
        />
      );
    }
    render(withWorkspace(<Rate />));
    const input = screen.getByLabelText("Growth");
    fireEvent.change(input, { target: { value: "-2" } });
    expect(seen).toEqual([-0.02]);
    fireEvent.change(input, { target: { value: "2000" } });
    expect(screen.getByRole("alert").textContent).toContain("Must be at most 1,000%");
    expect(seen).toEqual([-0.02]);
  });

  it("never hands the account sheet a bond share above 100%", () => {
    const changes: unknown[] = [];
    render(
      withWorkspace(
        <AccountBehaviourEditor
          type="taxable"
          value={
            {
              ...createSampleDocument().finances.accounts[0]!.behaviour,
              bondAllocation: { kind: "fixed", share: 0.4 },
            } as never
          }
          onChange={(next) => changes.push(next)}
          inheritGrowth="Plan default"
          inheritDividend="Plan default"
        />,
      ),
    );
    const input = screen.getByLabelText("Bond share");
    fireEvent.change(input, { target: { value: "3000" } });
    expect(changes).toEqual([]);
    expect(screen.getByRole("alert").textContent).toContain("Must be at most 100%");
  });
});

describe("one invalid field does not hold back the rest", () => {
  beforeEach(() => {
    resetEditorStore();
    loadDocument(createSampleDocument(), "sample");
  });

  it("saves a valid household edit next to an invalid one and keeps the invalid one on screen", async () => {
    const [first, second] = useEditorStore.getState().draft!.finances.accounts;
    editHousehold(
      (h) => ({
        ...h,
        finances: {
          ...h.finances,
          accounts: h.finances.accounts.map((a) =>
            a.id === first!.id
              ? { ...a, balance: 123_456 }
              : a.id === second!.id
                ? { ...a, name: "" }
                : a,
          ),
        },
      }),
      "two edits",
    );
    await flushSaves(new QueryClient());
    const s = useEditorStore.getState();
    const base = getEntity(s.base!, "household") as HouseholdEntity;
    const draft = getEntity(s.draft!, "household") as HouseholdEntity;
    expect(base.finances.accounts.find((a) => a.id === first!.id)!.balance).toBe(123_456);
    expect(base.finances.accounts.find((a) => a.id === second!.id)!.name).toBe(second!.name);
    expect(draft.finances.accounts.find((a) => a.id === second!.id)!.name).toBe("");
    expect(s.save.household).toMatchObject({
      status: "invalid",
      message: "Not saved: 1 field needs fixing",
    });
    // What was saved reaches this browser's copy, so a reload keeps it.
    const stored = JSON.parse(localStorage.getItem("glideworth:sample-doc:v1")!);
    expect(stored.finances.accounts.find((a: { id: string }) => a.id === first!.id).balance).toBe(
      123_456,
    );
  });

  it("saves the valid part of a plan edit", async () => {
    const plan = useEditorStore.getState().draft!.plans[0]!;
    const key = planKey(plan.id);
    editPlan(
      plan.id,
      (p) => ({
        ...p,
        name: "Renamed plan",
        income: p.income.map((e, i) => (i === 0 ? { ...e, name: "" } : e)),
      }),
      "two edits",
    );
    await flushSaves(new QueryClient());
    const s = useEditorStore.getState();
    const saved = getEntity(s.base!, key) as Plan;
    expect(saved.name).toBe("Renamed plan");
    expect(saved.income[0]!.name).toBe(plan.income[0]!.name);
    expect((getEntity(s.draft!, key) as Plan).income[0]!.name).toBe("");
    expect(s.save[key]?.status).toBe("invalid");
  });
});

describe("savablePart and restoring drafts", () => {
  it("leaves out a new item that is invalid and keeps the rest", () => {
    const doc = createSampleDocument();
    const base: HouseholdEntity = { household: doc.household, finances: doc.finances };
    const bad = { ...doc.finances.accounts[0]!, id: "acct-new", name: "" };
    const draft: HouseholdEntity = {
      ...base,
      finances: { ...base.finances, asOf: "2031-01", accounts: [...base.finances.accounts, bad] },
    };
    const out = savablePart(Bundle, draft, base)!;
    expect(out.finances.asOf).toBe("2031-01");
    expect(out.finances.accounts.map((a) => a.id)).not.toContain("acct-new");
    expect(onlyItemIssues(Bundle, draft)).toBe(true);
    expect(onlyItemIssues(Bundle, { household: {}, finances: draft.finances })).toBe(false);
  });

  it("a reload brings back an unsaved draft whose only problem is a field being fixed", () => {
    const doc = createSampleDocument();
    const finances = {
      ...doc.finances,
      accounts: doc.finances.accounts.map((a, i) => (i === 0 ? { ...a, name: "" } : a)),
    };
    localStorage.setItem(
      `glideworth:drafts:v1:${doc.household.id}`,
      JSON.stringify({
        savedAt: "2026-01-01T00:00:00Z",
        household: {
          value: { household: doc.household, finances },
          baseUpdatedAt: doc.household.updatedAt ?? doc.finances.updatedAt ?? null,
        },
        plans: {},
      }),
    );
    const restored = restoreDrafts(doc);
    expect(restored?.keys).toEqual(["household"]);
    expect(restored!.draft.finances.accounts[0]!.name).toBe("");
  });
});

describe("amounts copied across locales", () => {
  it.each([
    ["de-DE", "$19,000.00", "19.000,00", 19000],
    ["en-US", "19.000,00", "19,000.00", 19000],
    ["de-DE", "16,000", "16,00", 16],
    ["en-US", "16.000", "16000", 16000],
  ] as const)("holds %s input %s for correction", (locale, invalid, corrected, amount) => {
    const seen: (number | null)[] = [];
    render(
      withWorkspace(
        <NumberInput
          sensitive
          aria-label="Balance"
          value={50}
          onValueChange={(v) => seen.push(v)}
          locale={locale}
        />,
      ),
    );
    const input = screen.getByLabelText("Balance") as HTMLInputElement;
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: invalid } });
    fireEvent.blur(input);
    expect(input.value).toBe(invalid);
    expect(seen).toEqual([]);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("alert").textContent).toContain("Not saved");
    expect(heldFieldErrors()).toBe(1);
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: corrected } });
    fireEvent.blur(input);
    expect(seen.at(-1)).toBe(amount);
    expect(heldFieldErrors()).toBe(0);
  });
  it("does not round a saved amount just because a whole-unit field was focused", () => {
    const seen: (number | null)[] = [];
    render(
      withWorkspace(
        <NumberInput
          sensitive
          aria-label="Balance"
          decimals={0}
          value={16000.5}
          onValueChange={(v) => seen.push(v)}
          locale="de-DE"
        />,
      ),
    );
    const input = screen.getByLabelText("Balance");
    fireEvent.focus(input);
    fireEvent.blur(input);
    expect(seen).not.toContain(16001);
  });
});
