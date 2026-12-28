/**
 * UAE gratuity calculator: a fractional year such as 4.96 must use that same service length for the
 * label, the gratuity and the savings-scheme comparison, and the displayed day count is rounded.
 */
import { AE_SAVINGS_SCHEME } from "@glideworth/core";
import { describe, expect, it } from "vitest";
import { defaults } from "./state";
import { SPECS } from "./specs";
import { runTool } from "./engine";
import { gratuityBreakdown, runUaeGratuity, schemeValue, serviceText } from "./engine/uae-gratuity";

describe("UAE gratuity service length", () => {
  it("does not round 4.96 or 4.99 years up to 5 years", () => {
    expect(serviceText(4.96)).toBe("4 years 11 months");
    expect(serviceText(4.99)).toBe("4 years 11 months");
    expect(serviceText(5)).toBe("5 years");
    expect(serviceText(7.5)).toBe("7 years 6 months");
    expect(serviceText(1)).toBe("1 year");
  });

  it("uses 4.96 years for the gratuity and the savings scheme, and rounds the day count", async () => {
    const wage = 15_000;
    const years = 4.96;
    const b = gratuityBreakdown(years, wage);
    expect(b.firstDays).toBeCloseTo(104.16, 6);
    expect(b.gratuity).toBe(52_080);

    const scheme = schemeValue(years, wage, 0, "mid");
    const expected = 12 * wage * AE_SAVINGS_SCHEME.employerRateUnder5Years * years;
    expect(scheme.contributions).toBeCloseTo(expected, 6);
    expect(scheme.value).toBeCloseTo(expected, 2);
    expect(scheme.value).toBeLessThan(schemeValue(5, wage, 0, "mid").value);

    const vm = await runUaeGratuity({
      ...defaults(SPECS["uae-gratuity"]),
      years,
      wage,
    });
    expect(vm.headline).toContain("After 4 years 11 months");
    expect(vm.headline).toContain("AED");
    expect(vm.headline).not.toMatch(/After 5 years/);
    expect(vm.figures[0]?.detail).toBe("104 days of basic wage");
    expect(vm.table?.rows.some((row) => row[1] === "104 days")).toBe(true);
    expect(vm.table?.caption).toContain("4 years 11 months");
  });

  it("still matches the contribution formula on whole and half years", () => {
    const wage = 10_000;
    for (const years of [0.5, 3, 5, 7.5, 12]) {
      const expected =
        12 * wage * AE_SAVINGS_SCHEME.employerRateUnder5Years * Math.min(years, 5) +
        12 * wage * AE_SAVINGS_SCHEME.employerRateFrom5Years * Math.max(0, years - 5);
      const s = schemeValue(years, wage, 0, "mid");
      expect(s.contributions).toBeCloseTo(expected, 6);
      expect(s.value).toBeCloseTo(expected, 4);
    }
  });

  it("renders a fractional-year run without mixing 5-year savings into a 4.96-year gratuity", async () => {
    const vm = await runTool("uae-gratuity", {
      ...defaults(SPECS["uae-gratuity"]),
      years: 4.96,
      wage: 15_000,
    });
    expect(vm.headline).toMatch(/4 years 11 months/);
    expect(vm.figures.find((f) => f.label.startsWith("Savings"))?.value).not.toBe("AED 52,470");
  });
});
