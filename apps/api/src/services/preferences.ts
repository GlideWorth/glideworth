import { SCHEMA_VERSION, UserPreferences } from "@glideworth/core";
import { eq } from "drizzle-orm";
import { userSettings } from "../db/schema.js";
import { mergePatch, nowIso } from "../util.js";
import type { ServiceCtx } from "./context.js";

/**
 * One person's own preferences (UserPreferences), kept in `user_settings` under `user:<userId>`, next
 * to the household's shared settings row ('default'). Never part of the household document or exports.
 */
export class PreferencesService {
  constructor(private readonly ctx: ServiceCtx) {}

  private static key(userId: string): string {
    return `user:${userId}`;
  }

  get(userId: string): UserPreferences {
    const row = this.ctx.db
      .select()
      .from(userSettings)
      .where(eq(userSettings.id, PreferencesService.key(userId)))
      .get();
    const parsed = UserPreferences.safeParse(row?.body ?? {});
    return parsed.success ? parsed.data : {};
  }

  patch(userId: string, patch: unknown): UserPreferences {
    const body = UserPreferences.parse(mergePatch(this.get(userId), patch));
    this.ctx.db
      .insert(userSettings)
      .values({ id: PreferencesService.key(userId), schemaVersion: SCHEMA_VERSION, body })
      .onConflictDoUpdate({ target: userSettings.id, set: { body, updatedAt: nowIso() } })
      .run();
    return body;
  }
}
