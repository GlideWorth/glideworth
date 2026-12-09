/** docs/launch/qa-planner.md, "Other small notes": rate differences in points, CSV notes in screen words. */
import { parseAccountBalances, reconcileBalances } from "@glideworth/importers";
import { createSampleDocument } from "@glideworth/core/samples";
import { describe, expect, it } from "vitest";
import { csvIssueText } from "../src/features/import/csv-file";
import { formatPoints } from "../src/lib/format";

describe("rate differences are percentage points", () => {
  it("writes 0.019 as 1.9 points, not 1.9%", () => {
    expect(formatPoints(0.019, "en-GB")).toBe("1.9 points");
    expect(formatPoints(0.01, "en-GB")).toBe("1.0 point");
    expect(formatPoints(0.2, "en-GB")).toBe("20.0 points");
  });
});

describe("CSV tab notes", () => {
  it("an unmatched account row is described in the tab's words, not API option names", () => {
    const doc = createSampleDocument();
    const p = parseAccountBalances("Name,Balance,Date\nNobody,1,15/11/2026\n", { locale: "en-GB" });
    const out = reconcileBalances(doc, p.rows);
    const unmatched = out.issues.find((i) => i.code === "csv.unmatched");
    expect(unmatched?.message).toMatch(/accountMap/);
    const text = csvIssueText(unmatched!);
    expect(text).not.toMatch(/accountMap|createMissing|`/);
    expect(text).toMatch(/Add accounts that do not exist yet/);
  });
});
