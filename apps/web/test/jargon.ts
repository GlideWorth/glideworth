/**
 * Finance terms Simple view should not show unexplained. Detailed keeps them. (Withdrawal rate and
 * savings rate are metric names kept as they are, so they are not listed.)
 */
export const JARGON = [
  /monte carlo/i,
  /percentile/i,
  /\bP(10|50|90)\b/,
  /drawdown/i,
  /\bnominal\b/i,
  /\bbasis\b/i,
  /glide path/i,
  /sequence risk|sequence of returns/i,
  /decumulation/i,
  /tax wrapper/i,
  /cost basis/i,
  /\bRMDs?\b/,
  /stochastic/i,
  /\bCAGR\b/,
  /volatility/i,
  /deterministic/i,
  /\bmarginal\b/i,
  /\beffective rate\b/i,
  /\bequity\b/i,
  /\btrials?\b/i,
  /\bAPR\b/,
  /\bjurisdiction\b/i,
];

/**
 * A render's text for the jargon check. Audit findings are written by the engine and shared with
 * the API and MCP tools, so their wording is not Simple view's to change: that one phrase is left
 * out (a follow-up).
 */
export function plainText(el: HTMLElement): string {
  return (el.textContent ?? "").replace(/are vulnerable to a bad sequence of returns/g, "");
}
