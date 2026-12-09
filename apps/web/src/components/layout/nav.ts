import {
  ArrowDownUp,
  ArrowLeftRight,
  BadgePercent,
  ChartArea,
  ChartSpline,
  Dices,
  FileText,
  GitCompareArrows,
  HeartHandshake,
  Landmark,
  LayoutDashboard,
  Lightbulb,
  ListTree,
  type LucideIcon,
  Settings,
  SlidersHorizontal,
  TrendingUp,
  Wallet,
} from "lucide-react";

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Workstream that owns the page (docs/WORKPLAN.md). */
  owner: string;
  /** Listed in Simple view (see view-mode.ts). Pages without it are Detailed-only. */
  simple?: true;
  /** A plainer label used in Simple view. */
  simpleLabel?: string;
}

export const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: "Overview",
    items: [
      { to: "/", label: "Dashboard", icon: LayoutDashboard, owner: "h", simple: true },
      { to: "/summary", label: "Plan in brief", icon: HeartHandshake, owner: "h", simple: true },
      {
        to: "/finances",
        label: "Current finances",
        icon: Wallet,
        owner: "g",
        simple: true,
        simpleLabel: "What you have now",
      },
      { to: "/progress", label: "Progress", icon: TrendingUp, owner: "h" },
    ],
  },
  {
    group: "Planning",
    items: [
      { to: "/plans", label: "Plans", icon: ListTree, owner: "g", simple: true },
      {
        to: "/plans/active",
        label: "Plan editor",
        icon: SlidersHorizontal,
        owner: "g",
        simple: true,
        simpleLabel: "Your plan",
      },
    ],
  },
  {
    group: "Analysis",
    items: [
      { to: "/results", label: "Results", icon: ChartArea, owner: "h", simple: true },
      { to: "/chance", label: "Chance of success", icon: Dices, owner: "h", simple: true },
      { to: "/cashflow", label: "Cash flow", icon: ArrowLeftRight, owner: "h" },
      { to: "/taxes", label: "Taxes", icon: BadgePercent, owner: "h" },
      { to: "/compare", label: "Compare", icon: GitCompareArrows, owner: "h" },
      {
        to: "/insights",
        label: "Insights",
        icon: Lightbulb,
        owner: "h",
        simple: true,
        simpleLabel: "Ideas and checks",
      },
      { to: "/reports", label: "Report", icon: FileText, owner: "h" },
      { to: "/estate", label: "Estate and legacy", icon: Landmark, owner: "h" },
      { to: "/builder", label: "Custom charts", icon: ChartSpline, owner: "h" },
    ],
  },
];

export const SETTINGS_NAV: NavItem = {
  to: "/settings",
  label: "Settings",
  icon: Settings,
  owner: "i",
  simple: true,
};

/** (i) Import & export centre, listed next to Settings in the sidebar footer and mobile drawer. */
export const DATA_NAV: NavItem = {
  to: "/import",
  label: "Import & export",
  icon: ArrowDownUp,
  owner: "i",
};

export type ViewMode = "simple" | "detailed";

/** The sidebar groups a view shows. Detailed is every page, exactly as before. */
export function navFor(mode: ViewMode): { group: string; items: NavItem[] }[] {
  if (mode === "detailed") return NAV;
  return NAV.map((g) => ({
    group: g.group,
    items: g.items
      .filter((i) => i.simple)
      .map((i) => (i.simpleLabel ? { ...i, label: i.simpleLabel } : i)),
  })).filter((g) => g.items.length > 0);
}

/** A footer link (Import & export, Settings) in a view, or null when the view hides it. */
export function footerItemFor(item: NavItem, mode: ViewMode): NavItem | null {
  return mode === "detailed" || item.simple ? item : null;
}

/** Paths only Detailed view lists: a direct link still opens them, with an offer to switch. */
const DETAILED_ONLY = [...NAV.flatMap((g) => g.items), DATA_NAV]
  .filter((i) => !i.simple)
  .map((i) => i.to);

/** Whether `path` (without the /demo base) is a page Simple view does not list. */
export function hiddenInSimple(path: string): boolean {
  return DETAILED_ONLY.some((to) => path === to || path.startsWith(`${to}/`));
}
