/**
 * Ages in sentences. Ages the engine works out (from a birth month and a date) are fractional, and
 * people count whole years: someone 90 years and 2 months old is "90", not "90.1666…". Ages a person
 * typed into a plan or a rule (retire at 55½, penalty-free from 59½) keep their months, in words.
 */

/** Whole years, rounded down: 90.1666 is "90", 57.99 is "57". */
export function ageInYears(age: number): string {
  return String(Math.floor(age + 1e-9));
}

/**
 * An age as set in a plan or a rule: "55", or "55 and 6 months" when it is not a whole number of
 * years (to the nearest month).
 */
export function ageAsSet(age: number): string {
  let years = Math.floor(age + 1e-9);
  let months = Math.round((age - years) * 12);
  if (months === 12) {
    years += 1;
    months = 0;
  }
  if (months === 0) return String(years);
  return `${years} and ${months} month${months === 1 ? "" : "s"}`;
}
