/**
 * Bug hunt finding 1: a monthly payment lower than the loan's interest never pays the loan off, and
 * the form said so only in small print under "Years to pay off". The payment field now says it in
 * plain words, as a warning the person can save past (interest-only loans are real). Synthetic
 * round numbers.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { InterestPaymentFields } from "../src/features/finances/asset-sheet";
import { loanPaymentWarning } from "../src/features/plan-editor/state/finance-math";
import { NO_ISSUES } from "../src/features/plan-editor/state/validation";
import { makeFormatter } from "../src/lib/workspace";

const f = makeFormatter({ locale: "en-US", currency: "USD" }, false);
const money = (v: number) => f.money(v);

// 24% a year on $10,000, charged monthly: $200 a month of interest.
const base = { balance: 10_000, apr: 0.24, compounding: "monthly" as const, money };

afterEach(cleanup);

describe("loanPaymentWarning", () => {
  it("warns when the payment is below the interest: never paid off and growing", () => {
    expect(loanPaymentWarning({ ...base, payment: 100 })).toBe(
      "At this rate the interest is about $200 a month. A payment of $100 doesn’t cover it, so the loan is never paid off and the amount owed keeps growing.",
    );
  });

  it("warns when the payment only covers the interest", () => {
    expect(loanPaymentWarning({ ...base, payment: 200 })).toBe(
      "At this rate the interest is about $200 a month. This payment only covers the interest, so the amount owed never goes down and the loan is never paid off.",
    );
  });

  it("says nothing when the payment pays the loan off", () => {
    expect(loanPaymentWarning({ ...base, payment: 201 })).toBeNull();
    expect(loanPaymentWarning({ ...base, apr: 0, payment: 100 })).toBeNull();
    expect(loanPaymentWarning({ ...base, balance: 0, payment: 0 })).toBeNull();
  });

  it("says nothing when the loan ends another way (a fixed term, or forgiveness)", () => {
    expect(loanPaymentWarning({ ...base, payment: 100, endsAnotherWay: true })).toBeNull();
  });

  it("an interest-free loan with no payment is never paid off either", () => {
    expect(loanPaymentWarning({ ...base, apr: 0, payment: 0 })).toBe(
      "With no monthly payment, this loan is never paid off.",
    );
  });

  it("uses the same monthly rate as the payoff estimate for daily compounding", () => {
    // (1 + 0.24/365)^(365/12) - 1 ≈ 2.0199% a month: about $202.
    expect(loanPaymentWarning({ ...base, compounding: "daily", payment: 201 })).toContain(
      "about $202 a month",
    );
  });
});

function renderFields(over: Partial<Parameters<typeof InterestPaymentFields>[0]> = {}) {
  const qc = new QueryClient();
  qc.setQueryData(["workspace"], {
    doc: { household: { locale: "en-US", currency: "USD" }, settings: {} },
    source: "sample",
  });
  return render(
    <QueryClientProvider client={qc}>
      <InterestPaymentFields
        balance={10_000}
        interest={{ apr: 0.24, method: "compound", compounding: "monthly" }}
        payment={{ value: 100, basis: "nominal" }}
        issues={NO_ISSUES}
        asOf="2027-01"
        onChange={() => {}}
        {...over}
      />
    </QueryClientProvider>,
  );
}

describe("the loan form", () => {
  it("shows the warning under the monthly payment, as a status, not an error", () => {
    renderFields();
    const warning = screen.getByRole("status");
    expect(warning.textContent).toContain("the loan is never paid off");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows it in the loan's own currency", () => {
    renderFields({ currency: "EUR" });
    expect(screen.getByRole("status").textContent).toContain("€200");
  });

  it("shows no warning for a loan with a fixed term end (the rest is paid then)", () => {
    renderFields({
      termEnd: { kind: "date", date: "2040-01", offsetMonths: 0 },
      onTermEnd: () => {},
    });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows no warning when the payment pays the loan off", () => {
    renderFields({ payment: { value: 500, basis: "nominal" } });
    expect(screen.queryByRole("status")).toBeNull();
  });
});
