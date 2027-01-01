/**
 * Simple view's item forms show the fields every item needs (name, amount, how often, currency,
 * when it starts and ends) and fold the rest into "More options" in the same form. Folding only
 * hides fields: every value is kept and saved as it is.
 *
 * The fold says how many of its settings differ from a new item's defaults, so nobody is surprised
 * by a setting they cannot see, and it opens itself while a field inside it has an error.
 */
import { ChevronDown, ChevronRight } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { cn } from "../../../lib/cn";
import type { Issues } from "../state/validation";

/** Equal as stored values: key order is ignored and an absent key equals `undefined`. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const bb = b as unknown[];
    return a.length === bb.length && a.every((x, i) => sameValue(x, bb[i]));
  }
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(ao), ...Object.keys(bo)]);
  for (const k of keys) if (!sameValue(ao[k], bo[k])) return false;
  return true;
}

/** Whether a dotted path is one of the shown paths, or inside one. */
function isShown(path: string, shown: readonly string[]): boolean {
  return shown.some((s) => path === s || path.startsWith(`${s}.`));
}

/**
 * Paths of the hidden settings whose value differs from `defaults` (a new item of the same type).
 * `shown` lists the paths the form shows outside the fold; anything not shown counts, down to one
 * level inside an object that is only partly shown (as `range` with `range.start` shown).
 */
export function changedHidden(
  item: Record<string, unknown>,
  defaults: Record<string, unknown>,
  shown: readonly string[],
): string[] {
  const out: string[] = [];
  const keys = new Set([...Object.keys(item), ...Object.keys(defaults)]);
  for (const k of keys) {
    if (k === "id" || isShown(k, shown)) continue;
    const partly = shown.filter((s) => s.startsWith(`${k}.`));
    const a = item[k];
    const b = defaults[k];
    if (partly.length && a && b && typeof a === "object" && typeof b === "object") {
      const ao = a as Record<string, unknown>;
      const bo = b as Record<string, unknown>;
      for (const sub of new Set([...Object.keys(ao), ...Object.keys(bo)])) {
        const path = `${k}.${sub}`;
        if (!isShown(path, shown) && !sameValue(ao[sub], bo[sub])) out.push(path);
      }
    } else if (!sameValue(a, b)) out.push(k);
  }
  return out;
}

/** Whether any error is on a field the fold hides. */
export function hiddenHasError(issues: Issues, shown: readonly string[]): boolean {
  return issues.all.some((i) => i.path !== "" && !isShown(i.path, shown));
}

export function MoreOptions({
  changed,
  forceOpen = false,
  renderShortcut,
  children,
}: {
  /** How many settings inside differ from a new item's defaults. */
  changed: number;
  /** Open while a field inside has an error. */
  forceOpen?: boolean;
  renderShortcut?: (expand: () => void) => ReactNode;
  children: ReactNode;
}) {
  const [chosen, setChosen] = useState(false);
  const open = chosen || forceOpen;
  const id = useId();
  const what = changed === 1 ? "1 setting changed" : `${changed} settings changed`;
  return (
    <section className="border-b border-border py-3 last:border-b-0">
      {!open && renderShortcut?.(() => setChosen(true))}
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setChosen(!open)}
        className="flex w-full items-center gap-1.5 rounded-md text-left text-[13px] font-medium text-accent outline-none focus-visible:ring-2 focus-visible:ring-focus pointer-coarse:min-h-11"
      >
        {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
        <span className="hover:underline">More options</span>
        {changed > 0 ? (
          <span className="ml-1 inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-2 py-0.5 text-[11.5px] font-medium text-ink-2">
            <span aria-hidden className="size-1.5 rounded-full bg-accent" />
            {what}
          </span>
        ) : null}
      </button>
      {forceOpen ? (
        <p className="mt-1 text-[11.5px] text-negative">Open because a field below needs fixing.</p>
      ) : null}
      <div id={id} hidden={!open} className={cn(open && "mt-3")}>
        {open ? children : null}
      </div>
    </section>
  );
}
