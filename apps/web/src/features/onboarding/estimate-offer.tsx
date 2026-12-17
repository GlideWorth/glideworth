import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { Button } from "../../components/ui/button";
import { isDemo } from "../../lib/demo";
import { useUi } from "../../stores/ui";
import { forgetEstimate, readEstimate } from "./estimate";

/** A draft belongs to the browser, so never display its figures before an explicit review. */
export function EstimateOffer({
  existing,
  onReview,
}: {
  existing: boolean;
  onReview?: () => void;
}) {
  const [pending, setPending] = useState(() => !isDemo() && !!readEstimate());
  const readOnly = useUi((s) => s.readOnly);
  if (!pending || readOnly) return null;
  return (
    <section
      aria-label="Your retirement estimate"
      className="no-print mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-accent/40 bg-accent-soft/50 p-4 text-[13px]"
    >
      <div className="min-w-48 flex-1">
        <h2 className="font-semibold">This browser has a retirement estimate.</h2>
        <p className="mt-1 text-ink-2">
          {existing
            ? "Creating a plan from it replaces your household only after you confirm."
            : "Check and edit your numbers before creating a plan."}
        </p>
      </div>
      <Button variant="primary" asChild>
        <Link to="/welcome/setup" search={{ from: "estimate" }} onClick={onReview}>
          Review my estimate <ArrowRight />
        </Link>
      </Button>
      <Button
        variant="ghost"
        onClick={() => {
          forgetEstimate();
          setPending(false);
        }}
      >
        Forget estimate
      </Button>
    </section>
  );
}
