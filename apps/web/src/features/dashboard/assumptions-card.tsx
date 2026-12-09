/**
 * Dashboard card "Assumptions we made for you", shown after guided setup: the choices the app made
 * without asking, read from the plan, each with one click to change it. Dismissal is saved with the
 * person's own preferences (the server, not only this browser); it can be reopened from Settings →
 * Planning defaults or from the plan's Assumptions section.
 */
import type { GlideworthDocument, Plan } from "@glideworth/core";
import { useNavigate } from "@tanstack/react-router";
import { ArrowRight, ClipboardCheck, X } from "lucide-react";
import { useMemo } from "react";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { usePreferences, useUpdatePreferences } from "../../lib/preferences";
import { useFormat } from "../../lib/workspace";
import { setIntent } from "../plan-editor/state/intent";
import { assumptionsMadeForYou } from "./assumptions-made";

export function AssumptionsCard({ doc, plan }: { doc: GlideworthDocument; plan: Plan }) {
  const { prefs } = usePreferences();
  const update = useUpdatePreferences();
  const navigate = useNavigate();
  const f = useFormat();
  const items = useMemo(
    () =>
      assumptionsMadeForYou(doc, plan, {
        money: (v) => f.money(v),
        percent: (v, d) => f.percent(v, d),
      }),
    [doc, plan, f],
  );
  if (prefs.assumptionsCard !== "show") return null;
  return (
    <Card aria-labelledby="assumptions-card-title" className="border-accent/40">
      <header className="flex items-start gap-3 border-b border-border px-4 py-3">
        <ClipboardCheck className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 id="assumptions-card-title" className="text-[14px] font-semibold text-ink">
            Assumptions we made for you
          </h2>
          <p className="text-[12.5px] text-ink-2">
            To keep setup short, we filled these in without asking. Check each one; change any that
            do not fit you.
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Dismiss: I have checked these"
          onClick={() => update.mutate({ assumptionsCard: "dismissed" })}
        >
          <X />
        </Button>
      </header>
      <ul className="divide-y divide-border">
        {items.map((it) => (
          <li
            key={`${it.id}:${it.title}`}
            className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center"
          >
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-ink">{it.title}</div>
              <p className="text-[12.5px] text-ink-2">{it.text}</p>
              {it.note ? <p className="mt-0.5 text-[12px] text-ink-3">{it.note}</p> : null}
            </div>
            <Button
              variant="secondary"
              size="sm"
              className="shrink-0 self-start sm:self-center"
              onClick={() => {
                setIntent(it.action.intent);
                void navigate({ to: "/plans/$planId", params: { planId: plan.id } });
              }}
            >
              {it.action.label} <ArrowRight />
            </Button>
          </li>
        ))}
      </ul>
      <footer className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-[12px] text-ink-3">
        <span>You can bring this back from Settings → Planning defaults.</span>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => update.mutate({ assumptionsCard: "dismissed" })}
        >
          Done, hide this
        </Button>
      </footer>
    </Card>
  );
}

/** "Show the assumptions we made for you" (Settings and the plan's Assumptions section). */
export function ReopenAssumptionsCard({ className }: { className?: string }) {
  const update = useUpdatePreferences();
  const navigate = useNavigate();
  return (
    <Button
      variant="secondary"
      size="sm"
      className={className}
      onClick={() => {
        update.mutate({ assumptionsCard: "show" });
        void navigate({ to: "/" });
      }}
    >
      Show the assumptions we made for you
    </Button>
  );
}
