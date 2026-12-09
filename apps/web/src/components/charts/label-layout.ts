/**
 * Label layout for charts, kept pure so it can be tested: estimate a label's width, put it beside its
 * marker on the side with room, stack labels that would touch onto extra lines, and shorten a label
 * that fits on neither side. Used by the plan timeline and the Results chart's milestone row.
 */

/** Rough width of an 11px label, for collision checks (no DOM measuring). */
export function labelWidth(text: string, px = 11): number {
  return Math.ceil(text.length * px * 0.56) + 8;
}

export interface Extent {
  left: number;
  right: number;
}

/**
 * Put each label on the first line where it does not touch an earlier one (labels sorted by left
 * edge). Returns the line of each label, in input order, and the number of lines used.
 */
export function stackLabels(items: Extent[], gap = 6): { line: number[]; lines: number } {
  const order = items.map((e, i) => ({ e, i })).sort((a, b) => a.e.left - b.e.left);
  const ends: number[] = [];
  const line = new Array<number>(items.length).fill(0);
  for (const { e, i } of order) {
    let l = ends.findIndex((end) => e.left >= end + gap);
    if (l < 0) {
      l = ends.length;
      ends.push(e.right);
    } else ends[l] = e.right;
    line[i] = l;
  }
  return { line, lines: Math.max(1, ends.length) };
}

/**
 * Where a marker's label goes: to the right of the marker, or to its left when it would run past the
 * plot's right edge. Never left of 0, so it cannot cover the row label in the gutter.
 */
export function labelExtent(
  x: number,
  w: number,
  plotWidth: number,
  pad = 8,
): Extent & { flip: boolean } {
  if (x + pad + w > plotWidth && x - pad - w >= 0)
    return { left: x - pad - w, right: x, flip: true };
  return { left: x, right: x + pad + w, flip: false };
}

/**
 * A marker's label that never runs past either edge of a plot `plotWidth` wide: beside the marker on
 * the side with room (labelExtent), or, when neither side has room for the whole text, shortened with
 * an ellipsis to fit the wider side.
 */
export function fitLabel(
  text: string,
  x: number,
  plotWidth: number,
  { px = 11, pad = 8 }: { px?: number; pad?: number } = {},
): Extent & { flip: boolean; text: string } {
  const full = labelWidth(text, px);
  const ext = labelExtent(x, full, plotWidth, pad);
  if (ext.left >= 0 && ext.right <= plotWidth) return { ...ext, text };
  const flip = x > plotWidth - x;
  const room = Math.max(0, (flip ? x : plotWidth - x) - pad);
  let short = text;
  while (short.length > 1 && labelWidth(`${short}…`, px) > room) short = short.slice(0, -1);
  const shown = short.length < text.length ? `${short.trimEnd()}…` : short;
  const w = Math.min(room, labelWidth(shown, px));
  return flip
    ? { left: x - pad - w, right: x, flip: true, text: shown }
    : { left: x, right: x + pad + w, flip: false, text: shown };
}
