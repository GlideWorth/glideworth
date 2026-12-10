/**
 * Inputs currently holding text that was not accepted (out of range), so it never reached the
 * plan. The save label counts them and leaving the page warns while any remain: the typed text is
 * on screen but not saved.
 */
import { useSyncExternalStore } from "react";

const held = new Set<string>();
const listeners = new Set<() => void>();
let snapshot = 0;

function emit() {
  snapshot = held.size;
  for (const l of listeners) l();
}

export function holdFieldError(id: string) {
  if (held.has(id)) return;
  held.add(id);
  emit();
}

export function releaseFieldError(id: string) {
  if (!held.delete(id)) return;
  emit();
}

/** How many inputs hold text that was not accepted. */
export function heldFieldErrors(): number {
  return held.size;
}

export function useHeldFieldErrors(): number {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => snapshot,
    () => 0,
  );
}
