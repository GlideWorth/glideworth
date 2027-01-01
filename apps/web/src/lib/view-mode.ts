/**
 * Simple folds secondary details. Both views have the same pages and editor sections.
 *
 * Stored with the person's own preferences (`viewMode`, per account on hosted, per instance user on
 * self-hosted; see preferences.ts). Not chosen yet = Detailed, so people who used Glideworth before the
 * choice existed see no change. New people choose on the welcome screen, where Simple is preselected.
 */
import { usePreferences, useUpdatePreferences } from "./preferences";

export type ViewMode = "simple" | "detailed";

export const VIEW_MODES: { value: ViewMode; label: string; hint: string }[] = [
  { value: "simple", label: "Simple", hint: "Show essentials first. Expand details as needed." },
  { value: "detailed", label: "Detailed", hint: "Show more charts, tables and controls up front." },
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
