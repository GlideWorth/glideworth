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
