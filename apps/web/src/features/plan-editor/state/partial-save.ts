/**
 * Saving around a broken field. When a draft fails validation, everything except the broken items
 * can still be saved: each item (a list entry with an `id`, or a top-level field) that holds an
 * issue is put back to its last saved value, or left out if it is new. The draft on screen keeps
 * the user's broken value so they can fix it; only what gets stored skips it.
 */
import type { z } from "zod";

type Path = PropertyKey[];

function isObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object";
}

/** The path of the outermost list item with an id along `path`, or the first two segments. */
function itemPath(value: unknown, path: Path): Path {
  let cur: unknown = value;
  for (let i = 0; i < path.length; i++) {
    const seg = path[i]!;
    if (Array.isArray(cur)) {
      const el = cur[Number(seg)];
      if (isObject(el) && typeof el.id === "string") return path.slice(0, i + 1);
    }
    cur = isObject(cur) ? (cur as Record<PropertyKey, unknown>)[seg as string] : undefined;
  }
  return path.slice(0, Math.min(path.length, 2));
}

/** Copy `value` with the item at `path` replaced by its saved counterpart (or removed). */
function revertAt(value: unknown, base: unknown, path: Path): unknown {
  if (!path.length) return base;
  const [seg, ...rest] = path;
  if (Array.isArray(value)) {
    const idx = Number(seg);
    const el = value[idx];
    if (!rest.length && isObject(el) && typeof el.id === "string") {
      const saved = Array.isArray(base)
        ? base.find((b) => isObject(b) && b.id === el.id)
        : undefined;
      return saved === undefined
        ? value.filter((_, i) => i !== idx)
        : value.map((v, i) => (i === idx ? saved : v));
    }
    const baseEl =
      isObject(el) && typeof el.id === "string" && Array.isArray(base)
        ? base.find((b) => isObject(b) && b.id === el.id)
        : Array.isArray(base)
          ? base[idx]
          : undefined;
    return value.map((v, i) => (i === idx ? revertAt(v, baseEl, rest) : v));
  }
  if (!isObject(value)) return base;
  const key = seg as string;
  const baseChild = isObject(base) ? base[key] : undefined;
  const next = { ...value };
  if (!rest.length) {
    if (baseChild === undefined) delete next[key];
    else next[key] = baseChild;
  } else next[key] = revertAt(value[key], baseChild, rest);
  return next;
}

/**
 * The part of `draft` that can be saved: `draft` with every invalid item put back to `base`.
 * Returns null when there is no saved value to fall back on or the draft cannot be repaired.
 */
export function savablePart<T>(schema: z.ZodType<T>, draft: T, base: T | undefined): T | null {
  if (base === undefined) return null;
  let value: unknown = draft;
  // One item per round: removing a new item shifts the indexes in the remaining issue paths.
  for (let round = 0; round < 50; round++) {
    const r = schema.safeParse(value);
    if (r.success) return value as T;
    const next = revertAt(value, base, itemPath(value, r.error.issues[0]!.path));
    if (next === value) break;
    value = next;
  }
  return null;
}

/**
 * Whether every problem in `value` sits inside a list item with an id (an account, an income, an
 * event), so the document around them is sound and can be shown while the user fixes them.
 */
export function onlyItemIssues<T>(schema: z.ZodType<T>, value: unknown): boolean {
  const r = schema.safeParse(value);
  if (r.success) return true;
  return r.error.issues.every((issue) => {
    const p = itemPath(value, issue.path);
    let cur: unknown = value;
    for (const seg of p)
      cur = isObject(cur) ? (cur as Record<string, unknown>)[seg as string] : undefined;
    return p.length < issue.path.length && isObject(cur) && typeof cur.id === "string";
  });
}
