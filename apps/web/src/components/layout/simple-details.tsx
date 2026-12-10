/**
 * Simple view shows every page. Pages that could overwhelm lead with a plain answer and fold the rest
 * (extra charts, controls and big tables) behind one "Show details" button. Detailed shows everything
 * as before. Folding only changes what is on screen: nothing is removed, and everything is one click
 * away in Simple view.
 *
 * Open or closed is remembered per page in this browser (best effort: storage may be unavailable).
 */
import { ChevronDown, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { create } from "zustand";
import { cn } from "../../lib/cn";
import { useViewMode } from "../../lib/view-mode";

const KEY = "glideworth.simple-details";

function load(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(KEY);
    const v: unknown = raw ? JSON.parse(raw) : {};
    return v && typeof v === "object" ? (v as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

const useOpen = create<{ open: Record<string, boolean>; set: (page: string, v: boolean) => void }>(
  (set) => ({
    open: load(),
    set: (page, v) =>
      set((s) => {
        const open = { ...s.open, [page]: v };
        try {
          localStorage.setItem(KEY, JSON.stringify(open));
        } catch {
          // Not remembered; the page still works.
        }
        return { open };
      }),
  }),
);

/** For tests: forget every page's choice. */
export function resetSimpleDetails(): void {
  useOpen.setState({ open: {} });
}

export interface PageDetails {
  /** Simple view is on. */
  simple: boolean;
  /** Show the folded parts: always in Detailed, in Simple once opened. */
  show: boolean;
  toggle: () => void;
}

/** Whether a page's details are on screen. Every caller with the same `page` shares one state. */
export function usePageDetails(page: string): PageDetails {
  const simple = useViewMode().mode === "simple";
  const open = useOpen((s) => s.open[page] ?? false);
  const set = useOpen((s) => s.set);
  return { simple, show: !simple || open, toggle: () => set(page, !open) };
}

/** The "Show details" button. Renders nothing in Detailed view. */
export function DetailsToggle({
  details,
  what,
  className,
}: {
  details: PageDetails;
  /** What opening it shows, in a few words ("charts, controls and the full table"). */
  what?: string;
  className?: string;
}) {
  if (!details.simple) return null;
  const open = details.show;
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={details.toggle}
      className={cn(
        "flex w-full items-center gap-1.5 rounded-[var(--radius-card)] border border-dashed border-border px-4 py-2.5 text-left text-[13px] font-medium text-accent outline-none hover:bg-surface-2/60 focus-visible:ring-2 focus-visible:ring-focus pointer-coarse:min-h-11",
        className,
      )}
    >
      {open ? (
        <ChevronDown aria-hidden className="size-4 shrink-0" />
      ) : (
        <ChevronRight aria-hidden className="size-4 shrink-0" />
      )}
      <span>{open ? "Hide details" : "Show details"}</span>
      {what ? <span className="min-w-0 truncate font-normal text-ink-3">{what}</span> : null}
    </button>
  );
}

/** A button and the parts it folds. Detailed shows the parts with no button. */
export function SimpleDetails({
  page,
  what,
  children,
}: {
  page: string;
  what?: string;
  children: ReactNode;
}) {
  const details = usePageDetails(page);
  return (
    <>
      <DetailsToggle details={details} what={what} />
      {details.show ? children : null}
    </>
  );
}

/** The plain answer a page leads with in Simple view (nothing in Detailed). */
export function SimpleLead({ headline, detail }: { headline: ReactNode; detail?: ReactNode }) {
  const simple = useViewMode().mode === "simple";
  if (!simple) return null;
  return (
    <section
      aria-label="In short"
      className="rounded-[var(--radius-card)] border border-border bg-surface px-5 py-4 shadow-card"
    >
      <p className="display text-[19px] leading-snug font-semibold text-balance sm:text-[21px]">
        {headline}
      </p>
      {detail ? <p className="mt-1 text-ink-2 text-pretty">{detail}</p> : null}
    </section>
  );
}
