/**
 * Changing the currency of an item that already holds amounts: ask whether to convert them at the exchange
 * rate (the money moved, or should be seen in another currency) or keep them as typed (they were entered in
 * the wrong currency). The conversion is core's `convertItemMoney`, the same one the API's `convertCurrency`
 * household operation uses, so both convert the same fields. A new or empty item just switches.
 */
import {
  type ConvertibleKind,
  convertItemMoney,
  type EventKind,
  type FxRate,
  fxRateBetween,
  fxRateTo,
  hasItemCurrencyMoney,
} from "@glideworth/core";
import { ArrowRightLeft, X } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Button } from "../../components/ui/button";
import { useFormat } from "../../lib/workspace";
import { FxRateInline } from "../crossborder/fields";

type WithCurrency = { currency?: string | undefined };

export interface CurrencyChange<T extends WithCurrency> {
  kind: ConvertibleKind | EventKind;
  /** The item as it is now (undefined while it loads). */
  item: T | undefined;
  /** The household currency: an item in it leaves `currency` unset. */
  base: string;
  /** The rates to convert with: the ones the page shows its totals with. */
  rates: readonly FxRate[];
  /** Store the changed item. */
  apply: (fn: (item: T) => T, label: string) => void;
  /** Undo label, e.g. "Change asset currency". */
  label: string;
}

/**
 * `request(currency)` changes the item's currency, first asking when it holds amounts; `choice` is the
 * question to render under the currency field (null when nothing is being asked). A form that also changes
 * the currency from somewhere else (a "use the country's currency" button further down) passes a place to
 * `request` and renders `choiceAt(place)` there, so the question appears where it was asked.
 */
export function useCurrencyChange<T extends WithCurrency>(
  opts: CurrencyChange<T>,
): {
  request: (currency: string | undefined, at?: string) => void;
  choice: ReactNode;
  choiceAt: (at: string) => ReactNode;
} {
  const [pending, setPendingState] = useState<{ to: string; at: string } | null>(null);
  const { item, base, kind, apply, label } = opts;
  const from = item?.currency ?? base;
  const setCurrency =
    (to: string) =>
    (it: T): T => {
      const { currency: _, ...rest } = it;
      return (to === base ? rest : { ...rest, currency: to }) as T;
    };
  const request = (currency: string | undefined, at = "field") => {
    if (!item) return;
    const setPending = (to: string | null) => setPendingState(to ? { to, at } : null);
    const to = currency ?? base;
    if (to === from) {
      setPending(null);
      return;
    }
    if (!hasItemCurrencyMoney(kind, item)) {
      setPending(null);
      apply(setCurrency(to), label);
      return;
    }
    setPending(to);
  };
  const choiceAt = (at: string) =>
    item && pending && pending.at === at && pending.to !== from ? (
      <CurrencyChangeChoice
        kind={kind}
        item={item}
        from={from}
        to={pending.to}
        base={base}
        rates={opts.rates}
        onConvert={(rate) => {
          setPendingState(null);
          apply(
            (it) => setCurrency(pending.to)(convertItemMoney(kind, it, rate).item),
            `${label} (converted)`,
          );
        }}
        onKeep={() => {
          setPendingState(null);
          apply(setCurrency(pending.to), label);
        }}
        onCancel={() => setPendingState(null)}
      />
    ) : null;
  return { request, choice: choiceAt("field"), choiceAt };
}

function CurrencyChangeChoice<T extends WithCurrency>({
  kind,
  item,
  from,
  to,
  base,
  rates,
  onConvert,
  onKeep,
  onCancel,
}: {
  kind: ConvertibleKind | EventKind;
  item: T;
  from: string;
  to: string;
  base: string;
  rates: readonly FxRate[];
  onConvert: (rate: number) => void;
  onKeep: () => void;
  onCancel: () => void;
}) {
  const f = useFormat();
  const rate = fxRateBetween(rates, from, to, base);
  // The first amount converted (the balance or value) as the example.
  const example =
    rate === null
      ? undefined
      : convertItemMoney(kind, item, rate).converted.find((c) => c.from !== 0);
  // The currency still without a rate to the household's (the one to ask for).
  const missing = [from, to].find((c) => c !== base && fxRateTo(rates, c, base) === null);
  return (
    <div
      role="group"
      aria-label={`Change currency from ${from} to ${to}`}
      className="flex flex-col gap-2.5 rounded-md border border-border bg-surface-2 px-3 py-2.5 text-[12.5px] sm:col-span-2"
    >
      <div className="flex items-start gap-2">
        <ArrowRightLeft className="mt-0.5 size-3.5 shrink-0 text-ink-3" aria-hidden />
        <p className="min-w-0 flex-1 font-medium text-ink">
          Change from {from} to {to}: convert the amounts, or keep the numbers as typed?
        </p>
        <Button
          size="icon"
          variant="ghost"
          className="-my-1 size-6"
          aria-label="Keep the current currency"
          onClick={onCancel}
        >
          <X />
        </Button>
      </div>
      {rate !== null ? (
        <p className="text-ink-2">
          {example ? (
            <>
              <span className="num">{f.moneyIn(example.from, from)}</span> becomes{" "}
              <span className="num">{f.moneyIn(example.to, to)}</span> at{" "}
            </>
          ) : (
            "At "
          )}
          <span className="num">
            1 {from} = {f.number(rate, 4)} {to}
          </span>
          , today’s rate from your exchange rates.
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="text-ink-2">
            There is no exchange rate between {from} and {to} yet, so the amounts can’t be
            converted. Add one to convert them.
          </p>
          {missing ? <FxRateInline currency={missing} base={base} /> : null}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="primary"
          disabled={rate === null}
          onClick={() => rate !== null && onConvert(rate)}
        >
          Convert to {to}
        </Button>
        <Button size="sm" variant="secondary" onClick={onKeep}>
          Keep the numbers as typed
        </Button>
      </div>
      <p className="text-[11.5px] text-ink-3">
        Keep the numbers if you entered them in the wrong currency; convert if the money moved or
        you want to see it in {to}.
      </p>
    </div>
  );
}
