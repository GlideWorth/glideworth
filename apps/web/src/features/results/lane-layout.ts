/**
 * The Results chart's timeline row: where each marker's label goes so that no two labels (or a label
 * and another marker) overlap, and no label runs off either edge of the chart. Pure, so it can be
 * tested; the measuring and stacking rules are shared with the plan timeline
 * (components/charts/label-layout.ts).
 */
import { type Extent, fitLabel, stackLabels } from "../../components/charts/label-layout";

export interface LaneEvent {
  periodIndex: number;
  label: string;
  /** Milestones and shortfalls carry a text label; other markers are a symbol only. */
  labelled: boolean;
}

export interface LanePlacement extends Extent {
  /** Outside the zoomed range: not drawn, and takes no room. */
  visible: boolean;
  /** Line within the row, 0 nearest the plot. */
  line: number;
  side: "left" | "right";
  /** The label as drawn (shortened with an ellipsis when it fits on neither side). */
  text: string;
}

/** Label font size in px. */
export const LANE_FONT = 10.5;
/** Room between a marker's position and its label: the flag's width plus ECharts' label distance. */
export const LANE_PAD = 13;
/** Half a symbol's width: markers without a label still take this much room either side. */
const SYMBOL_HALF = 6;

/**
 * Lay out the timeline row for the visible period range `view` (inclusive indexes) drawn across a
 * plot `width` px wide, with one category per period.
 */
export function laneLayout(
  events: LaneEvent[],
  view: { start: number; end: number },
  width: number,
): { placements: LanePlacement[]; lines: number } {
  const n = Math.max(1, view.end - view.start + 1);
  const x = (i: number) => ((i - view.start + 0.5) * width) / n;
  const extents: (Extent & { k: number })[] = [];
  const placements = events.map((e, k): LanePlacement => {
    const visible = e.periodIndex >= view.start && e.periodIndex <= view.end;
    if (!visible) return { visible, line: 0, side: "right", text: e.label, left: 0, right: 0 };
    const px = x(e.periodIndex);
    if (!e.labelled) {
      const ext = { left: Math.max(0, px - SYMBOL_HALF), right: Math.min(width, px + SYMBOL_HALF) };
      extents.push({ ...ext, k });
      return { visible, line: 0, side: "right", text: e.label, ...ext };
    }
    const fit = fitLabel(e.label, px, width, { px: LANE_FONT, pad: LANE_PAD });
    extents.push({ left: fit.left, right: fit.right, k });
    const side = fit.flip ? "left" : "right";
    return { visible, line: 0, side, text: fit.text, left: fit.left, right: fit.right };
  });
  const { line, lines } = stackLabels(extents);
  extents.forEach((ext, j) => {
    placements[ext.k]!.line = line[j]!;
  });
  return { placements, lines };
}
