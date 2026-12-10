/** One word for a chance-of-success rate, as the Chance of success page and the dashboard say it. */
export function chanceWord(rate: number): string {
  return rate >= 0.9
    ? "Strong"
    : rate >= 0.8
      ? "Good"
      : rate >= 0.7
        ? "Fair"
        : rate >= 0.5
          ? "At risk"
          : "Unlikely";
}
