import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { errorResult, resultOf, reviewProposed as card } from "../src/fixtures";
import type { ToolResult } from "../src/types";
import { deferred, renderApp } from "./helpers";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function stored(status: string, data = card): ToolResult {
  const body = { id: data.changeSetId, planId: data.plan.planId, status };
  return { content: [{ type: "text", text: JSON.stringify(body) }] };
}

it.each(["applied", "discarded", "conflict"])(
  "reopens a proposed snapshot now %s",
  async (status) => {
    const { host } = renderApp(resultOf(card), {
      handlers: { get_change_set: () => stored(status) },
    });
    expect(screen.queryByRole("button", { name: /Apply|Discard/ })).toBeNull();
    await screen.findByRole("heading", { name: new RegExp(status, "i") });
    expect(screen.queryByRole("button", { name: /Apply|Discard/ })).toBeNull();
    expect(host.calls).toEqual([
      { name: "get_change_set", arguments: { changeSetId: card.changeSetId } },
    ]);
    expect(host.contextNotes).toEqual([]);
  },
);

it("refreshes two open cards independently after batch approval and stops polling", async () => {
  vi.useFakeTimers();
  const cards = [
    card,
    { ...card, changeSetId: "cs_other", plan: { ...card.plan, planId: "other" } },
  ];
  const applied = new Set<string>();
  const views = cards.map((data) =>
    renderApp(resultOf(data), {
      handlers: {
        get_change_set: ({ changeSetId }) =>
          stored(applied.has(String(changeSetId)) ? "applied" : "proposed", data),
      },
    }),
  );
  await act(async () => {});
  expect(screen.getAllByRole("button", { name: "Apply" })).toHaveLength(2);
  for (const data of cards) applied.add(data.changeSetId);
  await act(() => vi.advanceTimersByTimeAsync(15000));
  for (const { container, host } of views) {
    expect(within(container).getByRole("heading", { name: /applied/i })).toBeTruthy();
    expect(host.calls.map((c) => c.name)).toEqual(["get_change_set", "get_change_set"]);
  }
  expect(screen.queryByRole("button", { name: /Apply|Discard/ })).toBeNull();
});

it("rechecks before writing and ignores a late pending poll", async () => {
  const late = deferred<ToolResult>();
  const reads = [stored("proposed"), late.promise, stored("discarded")];
  const { host } = renderApp(resultOf(card), {
    handlers: { get_change_set: () => reads.shift()! },
  });
  const apply = await screen.findByRole("button", { name: "Apply" });
  fireEvent.focus(window);
  fireEvent.click(apply);
  await screen.findByRole("heading", { name: /discarded/i });
  await act(async () => late.resolve(stored("proposed")));
  expect(screen.queryByRole("button", { name: /Apply|Discard/ })).toBeNull();
  expect(host.calls.every((c) => c.name === "get_change_set")).toBe(true);
});

it("recovers from an unavailable host and rejects another proposal's status", async () => {
  const reads = [
    errorResult("UNAVAILABLE", "unsupported"),
    stored("applied", { ...card, changeSetId: "other" }),
    stored("proposed"),
  ];
  renderApp(resultOf(card), { handlers: { get_change_set: () => reads.shift()! } });
  await screen.findByText(/couldn’t verify/i);
  await act(async () => fireEvent.focus(window));
  expect(screen.queryByRole("button", { name: "Apply" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Check again" }));
  await screen.findByRole("button", { name: "Apply" });
});

it("does not write after the host replaces a card during its status check", async () => {
  const late = deferred<ToolResult>();
  const reads = [stored("proposed"), late.promise];
  const { host } = renderApp(resultOf(card), {
    handlers: { get_change_set: () => reads.shift()! },
  });
  fireEvent.click(await screen.findByRole("button", { name: "Discard" }));
  act(() =>
    host.setResult(resultOf({ ...card, changeSetId: "cs_replacement", status: "applied" })),
  );
  await act(async () => late.resolve(stored("proposed")));
  expect(host.calls.map((c) => c.name)).toEqual(["get_change_set", "get_change_set"]);
  expect(screen.getByRole("heading", { name: /applied/i })).toBeTruthy();
});

it("resolves a decision made between the check and write without claiming credit", async () => {
  const reads = [stored("proposed"), stored("proposed"), stored("applied")];
  const { host } = renderApp(resultOf(card), {
    handlers: {
      get_change_set: () => reads.shift()!,
      discard_change_set: () => errorResult("CHANGESET_NOT_PROPOSED", "Already applied"),
    },
  });
  fireEvent.click(await screen.findByRole("button", { name: "Discard" }));
  await screen.findByRole("heading", { name: /applied/i });
  expect(host.contextNotes).toEqual([]);
  expect(screen.queryByRole("button", { name: /Apply|Discard/ })).toBeNull();
});

it("times out a silent host and ignores its late reply", async () => {
  vi.useFakeTimers();
  const late = deferred<ToolResult>();
  renderApp(resultOf(card), { handlers: { get_change_set: () => late.promise } });
  await act(() => vi.advanceTimersByTimeAsync(10000));
  await act(async () => late.resolve(stored("proposed")));
  expect(screen.getByText(/couldn’t verify/i)).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Apply|Discard/ })).toBeNull();
});
