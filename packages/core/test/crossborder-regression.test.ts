/**
 * Regression guard for the cross-border model: single-country households produce
 * projections byte-identical to the engine before it existed (engine 0.3.0, commit 513d348). The
 * hashes below were computed from that engine's output (full trace, `meta.engineVersion` removed)
 * for the corpus in fixtures/single-country-corpus.ts.
 *
 * Re-baselined 2026-11-16 (engine 0.5.0) for the cash-flow timing fix (engine/accounts.ts
 * `withdrawable`): 25 of the 31 hashes changed. Each changed household had at least one year in which
 * the old engine emptied an account and clamped the timing charge at zero, and its projection first
 * differs in exactly that year; the 6 households with no such year are unchanged. The single-country
 * code paths are otherwise as before, so the guard keeps its meaning for the cross-border model.
 *
 * Re-baselined 2026-11-16 for the tax-table re-sourcing (official sources, tax/data): 14 hashes
 * changed. US-CA (California 2026 brackets, deduction and credits) and IE (CGT 31% from 7 October
 * 2026) change numbers; US-TX, CA-ON, AU, IL and NZ change only in the cited sources carried in
 * `meta.taxSources` (checked by diffing the full output with those fields removed: identical).
 *
 * 2026-11-19 (engine 0.6.0, schema 2: moving country removed): all 31 hashes unchanged once
 * `meta.schemaVersion` is set back to 1, so the removal did not change any single-country result.
 *
 * Re-baselined 2026-11-19 for the UK and Ireland tax check: the UK sample, GB-ENG, GB-SCT and IE
 * hashes changed. UK: 2027/28 savings and property rates 24/44/49 (Budget 2026), 2027/28 Child
 * Benefit and State Pension rates, the Pension Tax Allowance and the cited sources. IE: the Budget
 * 2027 table for 2027 on (bands, credits, USC; PRSI 4.3875% in 2027 and 4.5% after) with
 * thresholds nominal through 2027, and USC on retirement lump sums above €500,000.
 *
 * Re-baselined 2026-11-19 for the US tax check: the US-CA and US-TX hashes changed (the samples use
 * the flat plug-in and are unchanged). Every 2026 tax line is unchanged; from 2027 the federal lines
 * follow the published 2027 tables (Rev. Proc. 2026-35, SSA 2027 wage base, CMS 2027 IRMAA, Notice
 * 2026-66 limits) instead of 2026 indexed; US-CA adds California SDI at 1.4% from 2027 and the
 * senior exemption credit from 65. All four also carry the new `us.federalIncomeTax` fact and the
 * added cited sources; US-CA also carries the new state facts.
 *
 * Re-baselined 2026-11-22 for the HSA employer-contribution change (GlideWorth/glideworth#8): the four
 * US hashes changed only in the cited sources carried in `meta.taxSources` (HSA source notes now give
 * the Rev. Proc. sections and Publication 969). With the old source notes restored, all 31 hashes
 * match the previous baseline, so no number changed.
 *
 * Re-baselined 2026-11-23 for the traditional IRA deduction phase-out (IRC 219(g),
 * GlideWorth/glideworth#10): the four US hashes changed only in `meta.taxSources` (the IR-2025-111
 * and IR-2026-136 notes now name the phase-out ranges, and Publication 590-A is cited). With those
 * three source entries restored to the previous text, all 31 hashes match the previous baseline,
 * so no number changed.
 *
 * Re-baselined 2026-12-08 for Irish PRSI after 2027 (Social Welfare (Miscellaneous Provisions) Act
 * 2024, s. 3: 4.7% from 1 October 2028): the IE-single and IE-couple hashes changed. Diffing the
 * tax lines of both runs, nothing changed before 2028; 2028 changed only in PRSI (4.5% to 4.55% of
 * the same wages), 2029 on PRSI is 4.7%, and DIRT, CGT, income tax and USC move slightly after that
 * because the household saves a little less. The cited sources also gained the Act.
 *
 * Re-baselined 2026-12-08 for the Spanish regional scales check: the ES-MD-single and ES-MD-couple
 * hashes changed only in \`meta.taxSources\` (the regional source notes now cite the BOE consolidated
 * laws and Valencia's Ley 5/2026). With \`meta.taxSources\` removed, both results are identical to the
 * previous engine's, so no number changed (the corpus has no Valencia household).
 *
 * Re-baselined 2026-12-08 for the Canada recheck (Quebec rates, Manitoba Act, NL s. 9(6)): the CA-ON-single
 * and CA-ON-couple hashes changed only in `meta.taxSources` (new and reworded source notes). With
 * `meta.taxSources` removed, both results are identical to the previous engine's, so no number changed.
 *
 * Re-baselined 2026-12-08 for the Israel recheck (25% capital rates from Book of Laws 2324): the IL-single
 * and IL-couple hashes changed only in `meta.taxSources` (a new source and a shorter booklet note).
 * With `meta.taxSources` removed, both results are identical to the previous engine's.
 *
 * Re-baselined 2026-12-08 for the Germany recheck (BGBl citations for the Altersvorsorgereformgesetz and
 * Aktivrente, 2027 health rates): sample-de, DE-single and DE-couple changed only in `meta.taxSources`.
 * With `meta.taxSources` removed, all three results are identical to the previous engine's.
 *
 * Re-baselined 2026-12-08 for the Netherlands Box 3 recheck: sample-nl, NL-single and NL-couple changed
 * only in `meta.taxSources` (two new sources). With `meta.taxSources` removed, all three results are
 * identical to the previous engine's.
 */
import { describe, expect, it } from "vitest";
import { simulate } from "../src/engine/simulate.js";
import { singleCountryCorpus } from "./fixtures/single-country-corpus.js";

/** 64-bit FNV-1a of a string, as 16 hex digits. */
function fnv(s: string): string {
  let h = 0xcbf29ce484222325n;
  for (let i = 0; i < s.length; i++) {
    h ^= BigInt(s.charCodeAt(i));
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return h.toString(16).padStart(16, "0");
}

const BEFORE: Record<string, string> = {
  "sample-us:plan-main": "8a0c18739edb7045",
  // Re-recorded 2026-12-10: only the early-withdrawal warning's wording changed ("at age 54", not
  // "at age 54.3"); with the old sentence the old hash still matches.
  "sample-us:plan-early": "7fd61960439e39f5",
  // Re-recorded when the sample's State Pension moved from 67 to 68 (Sam is born 1978; Pensions Act 2007).
  "sample-uk:uk-plan-main": "eb8417e6a89076dc",
  "sample-de:de-plan-main": "d8febc38d5a4d1f9",
  "sample-nl:nl-plan-main": "b37eb8185fa76208",
  "GB-ENG-single": "ec9fe9b09b880e4c",
  // Re-recorded 2026-12-08: Class 1 NI stops in the month of State Pension age (SSCBA 1992 s.6(3)).
  // Partner b reaches 67 in September 2037; the first difference is b's 2037 Class 1 line (8 months
  // instead of 12), and everything that differs later follows from that year's cash.
  "GB-ENG-couple": "e22e731bbbfdeb6a",
  "GB-SCT-single": "46070e0e27a76ea1",
  "GB-SCT-couple": "0be24b4772908fa6",
  "US-CA-single": "6bd35686edac7b46",
  "US-CA-couple": "d14fa959fd265c30",
  "US-TX-single": "ea9899fb1065835c",
  "US-TX-couple": "f6349a850c3f985e",
  // Re-recorded 2026-11-19 (CA/AU/NZ official-source check): Ontario surtax before the dividend
  // tax credit, base CPP 4.75% from 2027, no CPP from 70, age amount on net income after the OAS
  // repayment, and the cited sources.
  "CA-ON-single": "7f3ccc50751b9469",
  "CA-ON-couple": "382a0a020a9a88fa",
  // Re-recorded 2026-11-19: Medicare levy thresholds of Act No. 58 of 2026, legislated amounts kept
  // nominal through 2027-28, and the cited sources.
  // Re-recorded 2026-11-23 after merging the super caps' cited sources (ATO, ITAA 1997) with the
  // foreign-resident rates' (GlideWorth/glideworth#3): only `meta.taxSources` changes; the output with
  // that field removed is identical.
  "AU-single": "91460b4e6171ab07",
  "AU-couple": "52e77432bb6f48ad",
  // Re-recorded 2026-11-19 (DE/NL/FR official-source check): Aktivrente, care surcharge for parents
  // and pre-1940 births, NL pre-1946 first bracket and Zvw on pensions, FR CSG by income, retirement
  // age table and single-parent cap, and the cited sources.
  "DE-single": "1820896a0a5f6cd9",
  "DE-couple": "5a721b508785218e",
  "NL-single": "804d9d14b8e29f1f",
  "NL-couple": "cd613466a50fb0eb",
  "FR-single": "08863fa29cecad70",
  "FR-couple": "8103ae0c4b8ddc27",
  // Spain re-recorded 2026-11-19: the art. 20 work-income reduction is measured before the 2,000
  // other expenses, and the 65+ minimum applies from 65 (LIRPF; AEAT manual). Re-recorded 2026-11-22:
  // only the cited sources changed (Galicia's AEAT and BOE sources added); with those two entries
  // left out, the old hashes still match.
  "ES-MD-single": "0cb249874dae42d6",
  "ES-MD-couple": "a6ae427520c1d35e",
  // Israel re-recorded 2026-11-19: the pension credit is capped at 658 a month, the extra 2% surtax
  // applies only to capital income above the threshold, and tax amounts are frozen through 2027.
  "IL-single": "a7cf2a3ce081c526",
  "IL-couple": "36ae726324aec353",
  "IE-single": "ccdf9d6c34123c30",
  "IE-couple": "389d58d6f8cc5827",
  // Re-recorded 2026-11-19: ACC levy 1.83% to 160,244 for 2027-28, amounts kept nominal through
  // 2027-28, and the cited sources.
  "NZ-single": "a3aced29874e08c4",
  "NZ-couple": "89558b057a50e9a1",
};

describe("single-country households are unchanged by the cross-border model", () => {
  for (const { name, input } of singleCountryCorpus())
    it(name, () => {
      const r = simulate(structuredClone(input));
      expect(r.periods.every((p) => p.taxes.byCountry === undefined)).toBe(true);
      expect(r.periods.some((p) => p.taxes.lines.some((l) => l.basis !== undefined))).toBe(false);
      delete (r.meta as { engineVersion?: string }).engineVersion;
      // Results carry the document schema version (2 since moving country was removed); the
      // baseline was recorded at version 1, so hash the result as that engine wrote it.
      (r.meta as { schemaVersion?: number }).schemaVersion = 1;
      // 2026-11-25: a warning that quotes money formats it in the household currency and keeps a
      // `{token}` template with the nominal amounts, so a screen can format it. Rebuild the message
      // the way the engine used to (`toFixed(2)`) and drop the new fields before hashing, so this
      // guard still checks the numbers and the sentence.
      for (const w of r.warnings) {
        if (!w.template || !w.amounts) continue;
        let message = w.template;
        for (const a of w.amounts)
          message = message.replaceAll(`{${a.token}}`, a.nominal.toFixed(2));
        w.message = message;
        delete w.template;
        delete w.amounts;
      }
      expect(fnv(JSON.stringify(r))).toBe(BEFORE[name]);
    });
});
