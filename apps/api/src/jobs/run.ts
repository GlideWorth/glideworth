/**
 * Runs a background job, independent of where it runs (worker thread in production, inline in tests).
 * Everything here is pure compute over a SimulationInput; what each kind does is in `kinds.ts`.
 */
import type { SimulationInput } from "@glideworth/core";
import type { CoreDeps } from "../deps.js";
import { CALCULATIONS, type JobHooks, type JobKind } from "./kinds.js";

export type { JobHooks, JobKind } from "./kinds.js";

export interface JobSpec {
  kind: JobKind;
  input: SimulationInput;
  // oxlint-disable-next-line typescript/no-explicit-any -- params are validated by the route/service schema per kind
  params: any;
}

export async function runJob(spec: JobSpec, hooks: JobHooks, deps: CoreDeps): Promise<unknown> {
  const { input, params } = spec;
  const { signal } = hooks;
  return CALCULATIONS[spec.kind].run(input, params, {
    deps,
    trials: { signal, onProgress: (done, total) => hooks.onProgress(total ? done / total : 0) },
    solver: {
      signal,
      onProgress: (n) => hooks.onProgress(Math.min(0.99, n / (params?.maxEvaluations ?? 30))),
    },
  });
}

/** Errors cross the thread boundary as plain data and are rebuilt on the other side. */
export interface SerializedError {
  name: string;
  message: string;
  code?: string;
  details?: unknown;
}

export function serializeError(err: unknown): SerializedError {
  if (err instanceof Error) {
    const e = err as Error & { code?: string; details?: unknown };
    return {
      name: e.name,
      message: e.message,
      ...(typeof e.code === "string" ? { code: e.code } : {}),
      ...(e.details !== undefined ? { details: e.details } : {}),
    };
  }
  return { name: "Error", message: "unknown error" };
}
