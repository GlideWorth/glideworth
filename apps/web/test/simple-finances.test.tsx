import { newRealAsset, newAccount, newDebt } from "../src/features/plan-editor/state/defaults";
/**
 * Current finances in Simple view: the account, property and debt forms show what every item needs
 * up front and fold the rest into "More options", as the plan editor's forms do. Detailed shows
 * every field as before. Folding only hides fields; nothing is changed.
 */
import { createSampleDocument } from "@glideworth/core/samples";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountSheet } from "../src/features/finances/account-sheet";
import { AssetSheet } from "../src/features/finances/asset-sheet";
import { DebtSheet } from "../src/features/finances/debt-sheet";
import {
  loadDocument,
  resetEditorStore,
  useEditorStore,
} from "../src/features/plan-editor/state/doc-store";
import { JARGON } from "./jargon";

vi.mock("@tanstack/react-router", async (importOriginal) =>
  (await import("./cloud-helpers")).routerMock(importOriginal as never),
);

let view: "simple" | "detailed" = "simple";
vi.mock("../src/lib/view-mode", () => ({
  useViewMode: () => ({ mode: view, chosen: true, setMode: () => {} }),
}));

afterEach(() => cleanup());
beforeEach(() => {
  resetEditorStore();
  loadDocument(createSampleDocument(), "sample");
});

function show(v: "simple" | "detailed", node: ReactNode) {
  view = v;
  return render(<QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>);
}

const sheet = () => screen.getByRole("dialog");
const field = (name: string) => screen.queryByLabelText(name, { exact: true });

describe("account form", () => {
  it("Simple: name, type, owner, currency and balance up front; the rest under More options", () => {
    show("simple", <AccountSheet id="acc-brokerage" onClose={() => {}} />);
    for (const name of ["Name", "Type", "Owner", "Currency", "Balance"])
      expect(field(name), name).not.toBeNull();
    expect(field("Provider")).toBeNull();
    expect(field("Cost basis")).toBeNull();
    expect(field("Notes")).toBeNull();
    // Contributions stay in view: they are how the account grows.
    expect(screen.getByRole("button", { name: /Add a contribution/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Open Savings and transfers/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /More options/ }));
    expect(field("Provider")).not.toBeNull();
    expect(field("Cost basis")).not.toBeNull();
    expect(field("Notes")).not.toBeNull();
  });

  it("Simple: More options says how many hidden settings differ from a new account", () => {
    useEditorStore.setState((s) => ({
      draft: s.draft && {
        ...s.draft,
        finances: {
          ...s.draft.finances,
          accounts: s.draft.finances.accounts.map((a) =>
            a.id === "acc-brokerage"
              ? { ...a, institution: "Example Bank", notes: "Index fund" }
              : a,
          ),
        },
      },
    }));
    show("simple", <AccountSheet id="acc-brokerage" onClose={() => {}} />);
    expect(screen.getByRole("button", { name: /More options/ }).textContent).toMatch(
      /settings? changed/,
    );
  });

  it("Detailed: every field shows, with no More options", () => {
    show("detailed", <AccountSheet id="acc-brokerage" onClose={() => {}} />);
    for (const name of ["Name", "Type", "Owner", "Currency", "Balance", "Provider", "Cost basis"])
      expect(field(name), name).not.toBeNull();
    expect(screen.queryByRole("button", { name: /More options/ })).toBeNull();
    expect(screen.getByRole("link", { name: /Open Savings and transfers/ })).toBeTruthy();
  });
});

describe("debt form", () => {
  it("Simple: the balance and repayments up front; payments, write-off and notes folded", () => {
    show("simple", <DebtSheet id="debt-car" onClose={() => {}} />);
    for (const name of ["Name", "Currency"]) expect(field(name), name).not.toBeNull();
    expect(screen.queryByText("Forgiveness")).toBeNull();
    expect(screen.queryByText("Payments start")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /More options/ }));
    expect(screen.getByText("Forgiveness")).toBeTruthy();
    expect(screen.getByText("Payments start")).toBeTruthy();
  });

  it("Detailed: everything shows", () => {
    show("detailed", <DebtSheet id="debt-car" onClose={() => {}} />);
    expect(screen.getByText("Forgiveness")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /More options/ })).toBeNull();
  });
});

describe("property form", () => {
  it("Simple: details and the mortgage up front; value over time, costs, rent and sale folded", () => {
    show("simple", <AssetSheet id="ra-home" onClose={() => {}} />);
    expect(screen.getByText("Mortgage or loan")).toBeTruthy();
    expect(screen.queryByText("Running costs")).toBeNull();
    expect(screen.queryByText("Value over time")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /More options/ }));
    expect(screen.getByText("Running costs")).toBeTruthy();
    expect(screen.getByText("Value over time")).toBeTruthy();
  });

  it("Detailed: everything shows", () => {
    show("detailed", <AssetSheet id="ra-home" onClose={() => {}} />);
    expect(screen.getByText("Running costs")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /More options/ })).toBeNull();
  });
});

describe("plain words in the Simple forms", () => {
  for (const [name, node] of [
    ["account", <AccountSheet key="a" id="acc-brokerage" onClose={() => {}} />],
    ["debt", <DebtSheet key="d" id="debt-car" onClose={() => {}} />],
    ["property", <AssetSheet key="p" id="ra-home" onClose={() => {}} />],
  ] as const) {
    it(`the ${name} form shows no unexplained jargon`, () => {
      show("simple", node);
      const text = sheet().textContent ?? "";
      for (const term of JARGON) expect(text, String(term)).not.toMatch(term);
    });
  }
});

describe("new household entries", () => {
  it("starts without a purchase, mortgage, rent or household bills until supplied", () => {
    const doc = createSampleDocument();
    const home = newRealAsset("house", doc, true);
    expect(home.currentValue).toBe(0);
    expect(home.purchasePrice).toBeUndefined();
    expect(home.loan?.balance).toBe(0);
    expect(home.loan?.monthlyPayment.value).toBe(0);
    expect(home.behaviour.insurance.kind).toBe("none");
    expect(home.behaviour.maintenance.kind).toBe("none");
    expect(home.behaviour.propertyTax).toBeUndefined();
    expect(newRealAsset("rental-property", doc).behaviour.rental?.enabled).not.toBe(true);
    expect(newAccount("taxable", doc).costBasis).toBeUndefined();
    expect(newDebt("credit-card", doc)).toMatchObject({
      balance: 0,
      interest: { apr: 0 },
      monthlyPayment: { value: 0 },
    });
  });
  it("shows the cash cost of optional property estimates before applying them", () => {
    const doc = createSampleDocument();
    const home = { ...newRealAsset("house", doc), currentValue: 500000 };
    doc.finances.realAssets = [home];
    loadDocument(doc, "sample");
    show("simple", <AssetSheet id={home.id} onClose={() => {}} />);
    const add = screen.getByRole("button", { name: /Add maintenance estimate/ });
    expect(add.textContent).toContain("5,000");
    fireEvent.click(add);
    const saved = useEditorStore.getState().draft!.finances.realAssets[0]!;
    expect(saved.behaviour.maintenance).toEqual({ kind: "percentOfValue", rate: 0.01 });
    expect(saved.behaviour.propertyTax).toBeUndefined();
    expect(saved.behaviour.insurance.kind).toBe("none");
  });
  it("shows what an unknown cost means before expanding advanced fields", () => {
    const doc = createSampleDocument();
    const account = { ...newAccount("taxable", doc), balance: 50000, costBasis: undefined };
    doc.finances.accounts = [account];
    loadDocument(doc, "sample");
    show("simple", <AccountSheet id={account.id} onClose={() => {}} />);
    expect(screen.getByText(/Purchase cost unknown/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Enter purchase cost" }));
    expect(screen.getByLabelText("Cost basis")).toBeTruthy();
  });
});

it("does not add tax, rent or borrowing when opening manual entry fields", () => {
  const doc = createSampleDocument();
  const home = { ...newRealAsset("house", doc), currentValue: 500_000 };
  doc.finances.realAssets = [home];
  loadDocument(doc, "sample");
  show("detailed", <AssetSheet id={home.id} onClose={() => {}} />);
  for (const name of ["Property tax", "Let this out", "Financed"])
    fireEvent.click(screen.getByRole("switch", { name }));
  const saved = useEditorStore.getState().draft!.finances.realAssets[0]!;
  expect(saved.behaviour.propertyTax?.cost).toEqual({ kind: "percentOfValue", rate: 0 });
  expect(saved.behaviour.rental?.income).toMatchObject({
    kind: "amountPerMonth",
    amount: { value: 0 },
  });
  expect(saved.loan).toMatchObject({
    balance: 0,
    interest: { apr: 0 },
    monthlyPayment: { value: 0 },
  });
});
