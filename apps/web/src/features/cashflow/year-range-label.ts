/**
 * Cash-flow year-range heading. A range whose handles sit on the same year is that year alone,
 * not "2080–2080 (1 years combined)".
 */
export function yearRangeLabel(
  fromYear: number,
  toYear: number,
  yearCount: number,
  partialMonths: boolean,
): string {
  if (fromYear === toYear || yearCount <= 1) return String(fromYear);
  const years = `${yearCount} ${yearCount === 1 ? "year" : "years"} combined`;
  return `${fromYear}–${toYear} (${years}${partialMonths ? ", actual months" : ""})`;
}
