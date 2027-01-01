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
  /** Second key in a "G then …" shortcut. */
  shortcut?: string;
  /** Older names still work in search. */
  keywords?: string;
}

/** Both views share this order, including in the drawer, search and shortcut help. */
export const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: "Overview",
    items: [
      {
        to: "/",
        label: "Dashboard",
        icon: LayoutDashboard,
        owner: "h",
        shortcut: "d",
        keywords: "home",
      },
      {
        to: "/progress",
        label: "Progress",
        icon: TrendingUp,
        owner: "h",
        shortcut: "h",
        keywords: "history",
      },
    ],
  },
  {
    group: "Planning",
    items: [
      { to: "/finances", label: "Current finances", icon: Wallet, owner: "g", shortcut: "f" },
      {
        to: "/plans",
        label: "My plans",
        icon: ListTree,
        owner: "g",
        shortcut: "p",
        keywords: "all plans manage plans",
      },
      {
        to: "/plans/active",
        label: "Edit plan",
        icon: SlidersHorizontal,
        owner: "g",
        shortcut: "e",
        keywords: "plan editor your plan",
      },
    ],
  },
  {
    group: "Projections",
    items: [
      { to: "/results", label: "Results", icon: ChartArea, owner: "h", shortcut: "r" },
      { to: "/cashflow", label: "Cash flow", icon: ArrowLeftRight, owner: "h", shortcut: "o" },
      { to: "/taxes", label: "Taxes", icon: BadgePercent, owner: "h", shortcut: "t" },
      { to: "/estate", label: "Estate", icon: Landmark, owner: "h", keywords: "estate and legacy" },
    ],
  },
  {
    group: "Analysis",
    items: [
      { to: "/chance", label: "Chance of success", icon: Dices, owner: "h", shortcut: "c" },
      { to: "/compare", label: "Compare plans", icon: GitCompareArrows, owner: "h", shortcut: "m" },
      {
        to: "/insights",
        label: "Insights",
        icon: Lightbulb,
        owner: "h",
        shortcut: "i",
        keywords: "ideas and checks",
      },
      { to: "/builder", label: "Custom charts", icon: ChartSpline, owner: "h" },
    ],
  },
  {
    group: "Reports",
    items: [
      {
        to: "/summary",
        label: "Plan in brief",
        icon: HeartHandshake,
        owner: "h",
        keywords: "summary",
      },
      { to: "/reports", label: "Full report", icon: FileText, owner: "h" },
    ],
  },
];

export const FOOTER_NAV: NavItem[] = [
  {
    to: "/import",
    label: "Import & export",
    icon: ArrowDownUp,
    owner: "i",
    shortcut: "x",
    keywords: "data backup",
  },
  { to: "/settings", label: "Settings", icon: Settings, owner: "i", shortcut: "s" },
];

export const NAV_PAGES: (NavItem & { group?: string })[] = [
  ...NAV.flatMap(({ group, items }) => items.map((item) => ({ ...item, group }))),
  ...FOOTER_NAV,
];
