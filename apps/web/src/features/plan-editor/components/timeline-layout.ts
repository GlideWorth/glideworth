/**
 * Layout rules for the plan timeline, kept pure so they can be tested: one colour per row, bar
 * thickness from the yearly amount, one-offs as labelled dots, labels that never overlap, and
 * identical back-to-back items drawn as one bar.
 */

export type RowKind = "income" | "expense" | "flow";

/** One colour per row type, from the chart tokens; an item's identity comes from its label. */
export const ROW_COLOR: Record<RowKind | "milestone", string> = {
  income: "var(--chart-2)",
  expense: "var(--chart-4)",
  flow: "var(--chart-3)",
  milestone: "var(--ochre)",
};

/** Thinnest bar: still fits an 11px label and is an easy target. */
export const MIN_BAR = 16;
/** Thickest bar: the largest yearly amount in its row. */
export const MAX_BAR = 28;
/** Bars whose yearly amount is unknown (a share of income, "as much as allowed"). */
export const UNKNOWN_BAR = 20;

/**
 * Bar thickness in px: linear in the yearly amount, relative to the largest in the row, never thinner
 * than MIN_BAR. Unknown or non-positive amounts get UNKNOWN_BAR.
 */
export function barThickness(yearly: number | null, rowMax: number): number {
  if (yearly === null || !Number.isFinite(yearly) || yearly <= 0 || rowMax <= 0) return UNKNOWN_BAR;
  const share = Math.min(1, Math.abs(yearly) / rowMax);
  return Math.round(MIN_BAR + (MAX_BAR - MIN_BAR) * share);
}

/** A year or less (or a single payment): drawn as a labelled dot in the One-offs row. */
export function isOneOff(start: number, end: number, once: boolean): boolean {
  return once || end - start <= 12;
}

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

/** Which side of a bar its label fits on (right first), or null when neither has room. */
export function besideSide(
  x0: number,
  w: number,
  labelW: number,
  plotWidth: number,
  pad = 6,
): "right" | "left" | null {
  if (x0 + w + pad + labelW <= plotWidth) return "right";
  if (x0 - pad - labelW >= 0) return "left";
  return null;
}

export interface Segment {
  id: string;
  start: number;
  end: number;
}

export interface Mergeable extends Segment {
  /** Items are merged only when this key matches: kind, name, amount and on/off. */
  key: string;
  once: boolean;
  open: boolean;
}

/**
 * Join items with the same key that follow each other (the next starts within a month of the
 * previous end) into one drawn bar. The plan is not changed; each bar keeps its parts, so a click
 * opens the part under the pointer.
 */
export function mergeAdjacent<T extends Mergeable>(items: T[]): (T & { parts: Segment[] })[] {
  const out: (T & { parts: Segment[] })[] = [];
  const sorted = [...items].sort((a, b) => a.start - b.start);
  for (const it of sorted) {
    const prev = [...out].reverse().find((o) => o.key === it.key && !o.once && !it.once && !o.open);
    if (prev && it.start >= prev.end && it.start - prev.end <= 1) {
      prev.end = it.end;
      prev.open = it.open;
      prev.parts.push({ id: it.id, start: it.start, end: it.end });
      continue;
    }
    out.push({ ...it, parts: [{ id: it.id, start: it.start, end: it.end }] });
  }
  return out;
}

/** The part of a merged bar at a month (the first part when the month is outside all of them). */
export function partAt(parts: Segment[], month: number): Segment {
  return parts.find((p) => month >= p.start && month < p.end) ?? parts[0]!;
}

/** Pack bars into lanes, left to right, so their visual extents (bar plus outside label) do not overlap. */
export function packLanes<T extends Extent>(bars: T[], gap = 4): T[][] {
  const lanes: T[][] = [];
  for (const b of [...bars].sort((a, c) => a.left - c.left || c.right - a.right)) {
    const lane = lanes.find((l) => l[l.length - 1]!.right + gap <= b.left);
    if (lane) lane.push(b);
    else lanes.push([b]);
  }
  return lanes;
}
