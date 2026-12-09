/**
 * The signed-in person's own preferences (core's UserPreferences): what the app shows them, never plan
 * data. Saved through the API (`/api/v1/me/preferences`), one set per person: per account on hosted,
 * per instance user on self-hosted. A copy is kept in this browser so the app has an answer before the
 * server replies, while it is offline, and in the demo (which never talks to the server).
 */
import type { UserPreferences } from "@glideworth/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { loadApi } from "./api-lazy";
import { demoAwareStorage, isDemo } from "./demo";
import { useWorkspace } from "./workspace";

const LOCAL_KEY = "glideworth:preferences:v1";
const KEY = ["my-preferences"] as const;

export function readLocalPreferences(): UserPreferences {
  try {
    const raw = demoAwareStorage.getItem(LOCAL_KEY);
    const v = raw ? (JSON.parse(raw) as unknown) : null;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as UserPreferences) : {};
  } catch {
    return {};
  }
}

function writeLocal(p: UserPreferences) {
  demoAwareStorage.setItem(LOCAL_KEY, JSON.stringify(p));
}

/** JSON Merge Patch for a flat object: null removes a key. */
export function mergePreferences(
  base: UserPreferences,
  patch: Partial<Record<keyof UserPreferences, unknown>>,
): UserPreferences {
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (v === null || v === undefined) delete out[k];
    else out[k] = v;
  }
  return out as UserPreferences;
}

/** Whether preferences can be saved to the server from this page. */
function serverBacked(source: string | undefined): boolean {
  return !isDemo() && source === "api";
}

export function usePreferences(): { prefs: UserPreferences; isLoading: boolean } {
  const ws = useWorkspace();
  const online = serverBacked(ws.data?.source);
  const q = useQuery({
    queryKey: [...KEY, online],
    enabled: !!ws.data,
    queryFn: async (): Promise<UserPreferences> => {
      if (online) {
        try {
          const p = await (await loadApi()).getMyPreferences();
          writeLocal(p);
          return p;
        } catch {
          /* offline or refused: fall back to this browser's copy */
        }
      }
      return readLocalPreferences();
    },
    staleTime: 60_000,
  });
  return { prefs: q.data ?? readLocalPreferences(), isLoading: q.isLoading || ws.isLoading };
}

/**
 * Save a preference change (merge patch; null removes). Optimistic. Tries the server whenever this page
 * may reach it (so it also works straight after guided setup created the workspace) and keeps this
 * browser's copy in step; when the server cannot be reached the change stays in this browser.
 */
export function useUpdatePreferences() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (
      patch: Partial<Record<keyof UserPreferences, unknown>>,
    ): Promise<UserPreferences> => {
      const local = mergePreferences(readLocalPreferences(), patch);
      writeLocal(local);
      if (isDemo()) return local;
      try {
        const saved = await (await loadApi()).patchMyPreferences(patch);
        writeLocal(saved);
        return saved;
      } catch {
        return local;
      }
    },
    onMutate: (patch) => {
      for (const [key, value] of qc.getQueriesData<UserPreferences>({ queryKey: KEY }))
        qc.setQueryData(key, mergePreferences(value ?? readLocalPreferences(), patch));
    },
    onSuccess: (saved) => {
      for (const [key] of qc.getQueriesData<UserPreferences>({ queryKey: KEY }))
        qc.setQueryData(key, saved);
    },
  });
}
