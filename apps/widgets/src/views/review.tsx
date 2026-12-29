import { useCallback, useEffect, useRef, useState } from "react";
import {
  Actions,
  Button,
  ChangeList,
  Chip,
  Chips,
  Collapsible,
  Notice,
  Shell,
} from "../components/ui";
import { useFormatter, useWidget } from "../context";
import { bodyOf, ToolError } from "../routing";
import type { ReviewView as ReviewViewData } from "../types";
import { outcomeDeltas, useAction, worseWarning } from "./shared";

type Status = ReviewViewData["status"] | "checking" | "unknown" | "settled";
const titles: Record<Status, string> = {
  checking: "Checking change status…",
  unknown: "Change status unavailable",
  proposed: "Review this change",
  applied: "Change applied",
  discarded: "Change discarded",
  conflict: "Change conflict",
  settled: "Change already resolved",
};

export function ReviewView({ data }: { data: ReviewViewData }) {
  const { call, host, hostState } = useWidget();
  const fmt = useFormatter(data.plan);
  const {
    changeSetId,
    plan: { planId },
  } = data;
  const [status, setStatus] = useState<Status>(
    data.status === "proposed" ? "checking" : data.status,
  );
  const [version, setVersion] = useState(data.appliedVersion);
  const [retry, setRetry] = useState(0);
  const action = useAction();
  const retireLabel = data.plan.retirementLabel ?? "Retirement";
  const warning =
    data.before && data.after ? worseWarning(data.before, data.after, fmt, retireLabel) : null;
  const deltas =
    data.before && data.after
      ? outcomeDeltas(data.before, data.after, fmt, retireLabel).slice(0, 3)
      : [];

  // Hosts can replay the original proposal long after a separate tool call resolved it.
  const read = useCallback(async (): Promise<Status> => {
    let timer: number | undefined;
    try {
      const result = await Promise.race([
        call("get_change_set", { changeSetId }),
        new Promise<null>((resolve) => {
          timer = window.setTimeout(() => resolve(null), 10_000);
        }),
      ]);
      if (!result) return "unknown";
      const body = bodyOf(result);
      if (body.id !== changeSetId || body.planId !== planId) return "unknown";
      switch (body.status) {
        case "proposed":
        case "applied":
        case "discarded":
        case "conflict":
          return body.status;
        default:
          return "unknown";
      }
    } catch {
      return "unknown";
    } finally {
      window.clearTimeout(timer);
    }
  }, [call, changeSetId, planId]);

  const pending = status === "checking" || status === "proposed" || status === "unknown";
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  useEffect(() => {
    if (!pending || action.busy || !hostState.ready) return;
    let timer: number | undefined;
    let reading = false;
    let stopped = false;
    let delay = 5_000;
    const refresh = async () => {
      if (document.hidden || reading) return;
      window.clearTimeout(timer);
      reading = true;
      const request = ++generation.current;
      const next = await read();
      reading = false;
      if (stopped || request !== generation.current) return;
      setStatus(next);
      if (next === "proposed") {
        timer = window.setTimeout(refresh, delay);
        delay = Math.min(delay * 2, 60_000);
      }
    };
    void refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener("pageshow", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pageshow", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [pending, action.busy, read, retry, hostState.ready, hostState.mode]);

  const decide = (choice: "apply" | "discard") =>
    action.run(choice, async () => {
      // Invalidate a background read. A replaced card must never finish a preflight with a write.
      const request = ++generation.current;
      const current = await read();
      if (request !== generation.current) return;
      if (current !== "proposed") {
        setStatus(current);
        return;
      }
      try {
        const body = bodyOf(
          await call(choice === "apply" ? "apply_change_set" : "discard_change_set", {
            changeSetId,
          }),
        );
        const expected = choice === "apply" ? "applied" : "discarded";
        if (
          body.status !== expected ||
          body.changeSetId !== changeSetId ||
          (body.planId !== undefined && body.planId !== planId)
        ) {
          setStatus(await read());
          return;
        }
        const next = typeof body.newVersion === "number" ? body.newVersion : null;
        setVersion(next);
        setStatus(expected);
        await host.updateModelContext(
          choice === "apply"
            ? `The user applied change set ${changeSetId} in the Glideworth view; the plan is now version ${next ?? "updated"}.`
            : `The user discarded change set ${changeSetId} in the Glideworth view; the plan is unchanged.`,
        );
      } catch (err) {
        if (err instanceof ToolError && err.code === "CHANGESET_CONFLICT") {
          setStatus("conflict");
          return;
        }
        if (err instanceof ToolError && err.code === "CHANGESET_NOT_PROPOSED") {
          const actual = await read();
          setStatus(actual === "proposed" || actual === "unknown" ? "settled" : actual);
          return;
        }
        throw err;
      }
    });

  return (
    <Shell plan={data.plan} title={titles[status]}>
      <p className="headline lead">{data.summary}</p>
      {data.rationale ? (
        <Collapsible title="Why">
          <p className="prose">{data.rationale}</p>
        </Collapsible>
      ) : null}

      {data.changes.length ? <ChangeList changes={data.changes} /> : null}

      {deltas.length ? (
        <Chips>
          {deltas.map((d) => (
            <Chip
              key={d.key}
              label={d.label}
              value={d.after}
              detail={`was ${d.before}`}
              tone={d.tone}
            />
          ))}
        </Chips>
      ) : null}

      {status === "applied" ? (
        <Notice tone="good">
          {version === null ? "Applied." : `Applied — plan is now version ${version}.`}
        </Notice>
      ) : null}
      {status === "discarded" ? <Notice>Discarded. Your plan is unchanged.</Notice> : null}
      {status === "conflict" ? (
        <Notice tone="bad">
          Your plan changed since this was proposed. Ask to propose it again.
        </Notice>
      ) : null}

      {warning && status === "proposed" ? <p className="warning">{warning}</p> : null}
      {status === "unknown" ? (
        <>
          <Notice>Couldn’t verify this change. Check again or ask in the chat.</Notice>
          <Button onClick={() => setRetry((n) => n + 1)}>Check again</Button>
        </>
      ) : null}
      {status === "settled" ? <Notice>This change was already applied or discarded.</Notice> : null}
      {status === "proposed" && data.plan.canWrite ? (
        <Actions>
          <Button
            variant={warning ? "secondary" : "primary"}
            busy={action.busy === "apply"}
            disabled={action.busy !== null}
            onClick={() => void decide("apply")}
          >
            Apply
          </Button>
          <Button
            variant="quiet"
            busy={action.busy === "discard"}
            disabled={action.busy !== null}
            onClick={() => void decide("discard")}
          >
            Discard
          </Button>
        </Actions>
      ) : null}
      {status === "proposed" && !data.plan.canWrite ? (
        <p className="muted small">
          Nothing has changed yet. Applying changes needs write access, which the workspace owner
          can turn on in Glideworth.
        </p>
      ) : null}
      {status === "proposed" && action.error ? <Notice tone="bad">{action.error}</Notice> : null}
    </Shell>
  );
}
