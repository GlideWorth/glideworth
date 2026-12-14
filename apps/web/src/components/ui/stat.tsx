import type { ReactNode } from "react";
import { cn } from "../../lib/cn";
import { privateChildren } from "./private-text";

export function Stat({
  label,
  value,
  sub,
  tone,
  className,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: "positive" | "negative";
  className?: string;
}) {
  return (
    <div className={cn("min-w-0", className)}>
      <div className="eyebrow">{label}</div>
      <div
        className={cn(
          "display num mt-1 text-[22px] leading-none font-semibold whitespace-nowrap sm:text-[26px]",
          tone === "negative" && "text-negative",
          tone === "positive" && "text-positive",
        )}
      >
        {privateChildren(value)}
      </div>
      {sub ? <div className="mt-1.5 text-[12px] text-ink-3">{privateChildren(sub)}</div> : null}
    </div>
  );
}
