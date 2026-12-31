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
import { reviewItems, sourceLabel, updateReviews, type Review } from "./assumption-review";

export function AssumptionsCard({ doc, plan }: { doc: GlideworthDocument; plan: Plan }) {
  const { prefs, isLoading } = usePreferences();
  const update = useUpdatePreferences();
  const navigate = useNavigate();
  const f = useFormat();
  const items = useMemo(
    () =>
      isLoading || prefs.assumptionsCard !== "show"
        ? []
        : reviewItems(
            doc,
            plan,
            {
              money: f.money,
              hidden: f.hidden,
              percent: f.percent,
              moneyIn: (v, c) => f.moneyIn(v, c, false, true),
            },
            prefs.assumptionReviews,
          ),
    [doc, plan, f, prefs.assumptionReviews, isLoading, prefs.assumptionsCard],
  );
  if (isLoading || prefs.assumptionsCard !== "show") return null;
  const pending = items.filter((i) => !i.receipt.reviewed);
  const kept = items.filter((i) => i.receipt.reviewed);
  const itemRow = ({ title, text, note, action, receipt }: Review) => {
    const label = receipt.reviewed ? "Review again" : "Keep";
    return (
      <li key={receipt.key} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-ink">
            {title}
            <span className="rounded bg-surface-2 px-1.5 py-0.5 text-[11px] text-ink-2">
              {sourceLabel[receipt.source]}
            </span>
          </div>
          <p className="text-[12.5px] text-ink-2">{text}</p>
          {note ? <p className="mt-0.5 text-[12px] text-ink-3">{note}</p> : null}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            disabled={update.isPending}
            aria-label={label + " " + title}
            onClick={() =>
              update.mutate({
                assumptionReviews: updateReviews(prefs.assumptionReviews, {
                  ...receipt,
                  reviewed: !receipt.reviewed,
                }),
              })
            }
          >
            {label}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setIntent(action.intent);
              if (action.intent.kind === "open-finance-item") void navigate({ to: "/finances" });
              else void navigate({ to: "/plans/$planId", params: { planId: plan.id } });
            }}
          >
            {action.label}
            <ArrowRight />
          </Button>
        </div>
      </li>
    );
  };
  return (
    <Card aria-labelledby="assumptions-card-title" className="border-accent/40">
      <header className="flex items-start gap-3 border-b border-border px-4 py-3">
        <ClipboardCheck className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 id="assumptions-card-title" className="text-[14px] font-semibold text-ink">
            Assumptions we made for you
          </h2>
          <p className="text-[12.5px] text-ink-2">
            Check the inputs behind this projection. Keep marks an item as reviewed for you without
            changing the plan. A changed value needs another look.
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Hide assumptions without reviewing more items"
          onClick={() => update.mutate({ assumptionsCard: "dismissed" })}
        >
          <X />
        </Button>
      </header>
      <div className="px-4">
        <p role="status" className="pt-2 text-[12px] text-ink-2">
          {pending.length ? `${pending.length} to review` : "All current items reviewed"}
        </p>
        <ul className="divide-y divide-border">{pending.slice(0, 3).map(itemRow)}</ul>
        {pending.length > 3 && (
          <details className="py-2">
            <summary className="cursor-pointer text-[13px] font-medium">
              More to review ({pending.length - 3})
            </summary>
            <ul className="divide-y divide-border">{pending.slice(3).map(itemRow)}</ul>
          </details>
        )}
        {kept.length > 0 && (
          <details className="py-2">
            <summary className="cursor-pointer text-[13px] font-medium">
              Reviewed ({kept.length})
            </summary>
            <ul className="divide-y divide-border">{kept.map(itemRow)}</ul>
          </details>
        )}
      </div>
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
