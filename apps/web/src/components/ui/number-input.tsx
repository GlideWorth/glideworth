/**
 * Locale-aware numeric inputs. Values are plain numbers (major units / decimal fractions);
 * display uses Intl for the active locale and currency. Editing shows the raw number, blur
 * re-formats. No hard-coded currency symbols.
 *
 * Money inputs (`CurrencyInput`, `AmountInput`) honour "Hide amounts": while amounts are hidden the
 * field shows the mask until it is focused, shows the real value while it is being edited, and
 * masks again on blur. Screen readers hear "amount hidden" instead of the dots.
 */
import type { Amount, ValueBasis } from "@glideworth/core";
import { type ComponentProps, useEffect, useId, useRef, useState } from "react";
import { holdFieldError, releaseFieldError } from "../../lib/field-errors";
import { cn } from "../../lib/cn";
import {
  AMOUNT_MASK,
  AMOUNT_MASK_SPOKEN,
  currencySymbol,
  formatNumber,
  parseLocaleNumber,
} from "../../lib/format";
import { useFormat } from "../../lib/workspace";
import { inputBase } from "./input";

type BaseProps = Omit<ComponentProps<"input">, "value" | "onChange" | "prefix" | "min" | "max"> & {
  value: number | null;
  /**
   * Smallest and largest accepted value, in the units the field stores. Typed text outside them
   * stays in the field with a message under it and is not passed on, so it can never reach the
   * plan as an invalid value.
   */
  min?: number;
  max?: number;
  onValueChange: (v: number | null) => void;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  locale?: string;
  /** A money amount: masked while amounts are hidden, except while the field has focus. */
  sensitive?: boolean;
};

export function NumberInput({
  value,
  onValueChange,
  min,
  max,
  decimals = 2,
  prefix,
  suffix,
  locale,
  sensitive = false,
  className,
  ...rest
}: BaseProps) {
  const fmt = useFormat();
  const masked = sensitive && fmt.hidden;
  const loc = locale ?? fmt.locale;
  const display = (v: number | null) => (v === null ? "" : formatNumber(v, loc, decimals));
  const [text, setText] = useState(display(value));
  const edited = useRef(false);
  const [focused, setFocused] = useState(false);
  const maskNoteId = useId();
  const errorId = useId();
  const [error, setError] = useState<string | null>(null);
  const showMask = masked && !focused && value !== null;
  const describedBy =
    [rest["aria-describedby"], showMask ? maskNoteId : null, error ? errorId : null]
      .filter(Boolean)
      .join(" ") || undefined;
  const bound = (b: number) =>
    `${new Intl.NumberFormat(loc, { maximumFractionDigits: decimals }).format(b)}${suffix ?? ""}`;
  const outOfRange = (n: number) =>
    min !== undefined && n < min
      ? `Must be at least ${bound(min)}`
      : max !== undefined && n > max
        ? `Must be at most ${bound(max)}`
        : null;
  const inputError = (raw: string, n: number | null) => {
    if (!raw.trim()) return null;
    const example = formatNumber(12345.67, loc, 2);
    if (n === null) return `Check the number format. For example, ${example}`;
    // In a money field, "16,000" may mean sixteen or sixteen thousand.
    // Ask for an unambiguous value instead of guessing which convention was used.
    if (sensitive && decimals < 3) {
      const separator = new Intl.NumberFormat(loc)
        .formatToParts(1.2)
        .find((p) => p.type === "decimal")?.value;
      const match = raw.trim().match(/^(?:[^0-9]*)([1-9]\d{0,2})([.,])\d{3}[^0-9]*$/);
      if (match && match[2] === separator)
        return `Check the decimal separator. Enter thousands without separators or use this format: ${example}`;
    }
    return outOfRange(n);
  };
  const hold = (message: string | null) => {
    setError(message);
    if (message) holdFieldError(errorId);
    else releaseFieldError(errorId);
  };
  useEffect(() => () => releaseFieldError(errorId), [errorId]);
  // A new value from outside (undo, another tab, a reset) replaces text that was not accepted.
  const lastValue = useRef(value);
  useEffect(() => {
    if (lastValue.current === value) return;
    lastValue.current = value;
    if (focused) return;
    setError(null);
    releaseFieldError(errorId);
  }, [value, focused, errorId]);
  useEffect(() => {
    if (!focused && !error) setText(value === null ? "" : formatNumber(value, loc, decimals));
  }, [value, focused, error, loc, decimals]);
  return (
    <>
      <div
        className={cn(
          inputBase,
          "flex items-center gap-1.5 px-2 focus-within:border-focus focus-within:ring-2 focus-within:ring-focus/20",
          error && "border-negative focus-within:border-negative focus-within:ring-negative/20",
          className,
        )}
      >
        {prefix ? <span className="text-ink-3 text-[12px] select-none">{prefix}</span> : null}
        <input
          inputMode="decimal"
          className="num min-w-0 flex-1 self-stretch bg-transparent text-right outline-none"
          value={showMask ? AMOUNT_MASK : text}
          onFocus={() => {
            edited.current = false;
            setFocused(true);
          }}
          onBlur={() => {
            setFocused(false);
            if (error || !edited.current) return;
            const n = parseLocaleNumber(text, loc);
            if (n === null && text.trim() !== "") {
              hold(inputError(text, n));
              return;
            }
            onValueChange(n);
            setText(display(n));
          }}
          onChange={(e) => {
            edited.current = true;
            setText(e.target.value);
            const n = parseLocaleNumber(e.target.value, loc);
            const message = inputError(e.target.value, n);
            hold(message);
            if (n !== null && !message) {
              lastValue.current = n;
              onValueChange(n);
            }
          }}
          {...rest}
          aria-invalid={error ? true : rest["aria-invalid"]}
          aria-describedby={describedBy}
        />
        {showMask ? (
          <span id={maskNoteId} className="sr-only">
            {AMOUNT_MASK_SPOKEN}
          </span>
        ) : null}
        {suffix ? <span className="text-ink-3 text-[12px] select-none">{suffix}</span> : null}
      </div>
      {error ? (
        <p id={errorId} role="alert" className="basis-full text-[11.5px] text-negative">
          {error}. Not saved until it is fixed.
        </p>
      ) : null}
    </>
  );
}

/** Money input; `currency` overrides the household currency (foreign accounts, assets, events). */
export function CurrencyInput({
  currency,
  ...props
}: Omit<BaseProps, "prefix"> & { currency?: string | undefined }) {
  const fmt = useFormat();
  return (
    <NumberInput
      decimals={2}
      sensitive
      prefix={currencySymbol({ locale: fmt.locale, currency: currency ?? fmt.currency })}
      {...props}
    />
  );
}

/**
 * Edits a decimal fraction (0.07) displayed as a percentage (7): the user types 30 for 30%.
 * By default it accepts what a rate may be (-100% to 1000%); `share` limits it to 0-100% for
 * fields that are a part of a whole (a bond share, occupancy, a tax-free share). `min` and `max`
 * are fractions, like the value.
 */
export function PercentInput({
  value,
  onValueChange,
  decimals = 2,
  share = false,
  min = share ? 0 : -1,
  max = share ? 1 : 10,
  ...rest
}: BaseProps & { share?: boolean }) {
  return (
    <NumberInput
      {...rest}
      decimals={decimals}
      suffix="%"
      min={Math.round(min * 100 * 1e6) / 1e6}
      max={Math.round(max * 100 * 1e6) / 1e6}
      value={value === null ? null : Math.round(value * 100 * 1e6) / 1e6}
      onValueChange={(v) => onValueChange(v === null ? null : v / 100)}
    />
  );
}

/** Money + basis (today's money vs future/nominal) — the canonical way to enter an Amount. */
export function AmountInput({
  value,
  onChange,
  id,
  currency,
}: {
  value: Amount;
  onChange: (a: Amount) => void;
  id?: string;
  /** Currency of the amount when it is not the household's. */
  currency?: string | undefined;
}) {
  const toggle = (basis: ValueBasis) => onChange({ ...value, basis });
  return (
    <div className="flex items-center gap-1.5">
      <CurrencyInput
        id={id}
        currency={currency}
        value={value.value}
        onValueChange={(v) => onChange({ ...value, value: v ?? 0 })}
        className="min-w-0 flex-1"
      />
      <fieldset
        className="m-0 flex h-8 pointer-coarse:h-11 shrink-0 overflow-hidden rounded-md border border-border p-0 text-[11px]"
        aria-label="Value basis"
      >
        {(["real", "nominal"] as const).map((b) => (
          <button
            key={b}
            type="button"
            onClick={() => toggle(b)}
            aria-pressed={value.basis === b}
            title={b === "real" ? "Today's money (inflation-adjusted)" : "Future (nominal) money"}
            className={cn(
              "px-2 transition-colors",
              value.basis === b
                ? "bg-accent-soft text-accent font-semibold"
                : "text-ink-3 hover:bg-surface-2",
            )}
          >
            {b === "real" ? "Today" : "Future"}
          </button>
        ))}
      </fieldset>
    </div>
  );
}
