/// <reference lib="webworker" />
import type { SimulationInput } from "@glideworth/core";
import { type Comparison, compareRetirement, DecisionUnavailable, type Spending } from "./compare";

declare const self: DedicatedWorkerGlobalScope;

export type DecisionMessage =
  | { kind: "progress"; phase: "markets" | "spending"; fraction: number }
  | { kind: "options"; comparison: Comparison }
  | { kind: "done"; spending: Spending }
  | { kind: "error"; message: string };

self.onmessage = (event: MessageEvent<SimulationInput>) => {
  const post = (message: DecisionMessage) => self.postMessage(message);
  let last = 0;
  void compareRetirement(
    event.data,
    (phase, fraction) => {
      const now = performance.now();
      if (now - last > 100 || fraction === 1) {
        last = now;
        post({ kind: "progress", phase, fraction });
      }
    },
    (comparison) => post({ kind: "options", comparison }),
  ).then(
    (spending) => post({ kind: "done", spending }),
    (error) =>
      post({
        kind: "error",
        message:
          error instanceof DecisionUnavailable
            ? error.message
            : "Couldn’t finish this comparison. Check the plan’s dates, market history and assumptions before trying again.",
      }),
  );
};
