/**
 * Simple / Detailed view. Simple shows the essentials with plainer labels; Detailed is every page and
 * setting. The choice only changes what is shown: plan data is never changed or hidden by it, and every
 * page still opens from a direct link.
 *
 * Stored with the person's own preferences (`viewMode`, per account on hosted, per instance user on
 * self-hosted; see preferences.ts). Not chosen yet = Detailed, so people who used Glideworth before the
 * choice existed see no change. New people choose on the welcome screen, where Simple is preselected.
 */
import type { ViewMode } from "../components/layout/nav";
import { usePreferences, useUpdatePreferences } from "./preferences";

export type { ViewMode };

export const VIEW_MODES: { value: ViewMode; label: string; hint: string }[] = [
  { value: "simple", label: "Simple", hint: "Simple: the essentials." },
  { value: "detailed", label: "Detailed", hint: "Detailed: every page and setting." },
];

/** The view in effect for a stored preference (absent = Detailed). */
export function effectiveViewMode(stored: ViewMode | undefined): ViewMode {
  return stored ?? "detailed";
}

export function useViewMode(): {
  mode: ViewMode;
  /** Whether the person has chosen (false = the Detailed fallback). */
  chosen: boolean;
  setMode: (mode: ViewMode) => void;
} {
  const { prefs } = usePreferences();
  const update = useUpdatePreferences();
  return {
    mode: effectiveViewMode(prefs.viewMode),
    chosen: prefs.viewMode !== undefined,
    setMode: (mode) => update.mutate({ viewMode: mode }),
  };
}
