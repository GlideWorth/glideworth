import type { SimulationInput } from "@glideworth/core";
import { usePostHog } from "@posthog/react";
import { useEffect, useRef, useState } from "react";
import type { Comparison, Spending } from "./compare";
import type { DecisionMessage } from "./decision.worker";

interface Run {
  progress?: Extract<DecisionMessage, { kind: "progress" }>;
  comparison?: Comparison;
  spending?: Spending;
  error?: string;
}

/** A single, disposable worker per click. Termination interrupts even a synchronous engine
 * call. Check identity too, since the old worker may already have messages queued. */
export function useComparison(input: SimulationInput) {
  const posthog = usePostHog();
  const worker = useRef<Worker | null>(null);
  const [run, setRun] = useState<Run>({});
  function stop() {
    worker.current?.terminate();
    worker.current = null;
  }
  useEffect(() => stop, []);

  function start() {
    stop();
    posthog?.capture("retirement_comparison_started");
    setRun({ progress: { kind: "progress", phase: "markets", fraction: 0 } });
    const fail = () => {
      stop();
      posthog?.capture("retirement_comparison_failed");
      setRun((s) => ({
        ...s,
        progress: undefined,
        error:
          "This browser couldn’t run the comparison. Try again or check that background workers are enabled.",
      }));
    };
    try {
      const next = new Worker(new URL("./decision.worker.ts", import.meta.url), { type: "module" });
      worker.current = next;
      next.onerror = next.onmessageerror = () => {
        if (worker.current === next) fail();
      };
      next.onmessage = ({ data }: MessageEvent<DecisionMessage>) => {
        if (worker.current !== next) return;
        switch (data.kind) {
          case "progress":
            setRun((s) => ({ ...s, progress: data }));
            break;
          case "options":
            setRun((s) => ({ ...s, comparison: data.comparison }));
            break;
          case "done":
            stop();
            posthog?.capture("retirement_comparison_completed");
            setRun((s) => ({ ...s, progress: undefined, spending: data.spending }));
            break;
          case "error":
            stop();
            posthog?.capture("retirement_comparison_failed");
            setRun((s) => ({ ...s, progress: undefined, error: data.message }));
            break;
        }
      };
      next.postMessage(input);
    } catch {
      fail();
    }
  }

  return {
    ...run,
    start,
    cancel: () => {
      if (worker.current) posthog?.capture("retirement_comparison_canceled");
      stop();
      setRun({});
    },
  };
}
