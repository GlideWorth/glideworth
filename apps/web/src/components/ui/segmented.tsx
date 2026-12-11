import { cn } from "../../lib/cn";

export function Segmented<V extends string>({
  value,
  onChange,
  options,
  "aria-label": label,
  size = "md",
  fill = false,
}: {
  value: V;
  onChange: (v: V) => void;
  options: { value: V; label: string; title?: string }[];
  "aria-label": string;
  size?: "sm" | "md";
  /** Take the full width of the container, with equal-width options. */
  fill?: boolean;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn(
        "rounded-md border border-border bg-surface-2 p-0.5",
        fill ? "flex w-full" : "inline-flex",
      )}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          title={o.title}
          onClick={() => onChange(o.value)}
          className={cn(
            fill && "flex-1",
            "shrink-0 rounded-[5px] font-medium transition-colors pointer-coarse:min-h-11 pointer-coarse:min-w-11",
            size === "sm" ? "px-2 py-0.5 text-[11.5px]" : "px-2.5 py-1 text-[12.5px]",
            value === o.value ? "bg-surface text-ink shadow-card" : "text-ink-3 hover:text-ink",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
