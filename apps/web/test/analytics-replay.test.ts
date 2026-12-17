import { record, type eventWithTime, EventType, IncrementalSource } from "posthog-js/rrweb";
import { afterEach, expect, it } from "vitest";
import { privacyOptions } from "../src/lib/analytics-privacy";

afterEach(() => {
  document.body.replaceChildren();
  document.title = "";
});

// Exercise the installed recorder, including mutations. Configuration tests alone won't catch a
// changed hook, inline style diffs, generated form values or text nodes added after the snapshot.
it("records layout and clicks while masking the editable demo and all plan details", async () => {
  document.title = "PrivatePlan";
  document.body.innerHTML = `
    <main class="flex gap-2 PrivateClass w-[523719px]" data-id="PrivateData">
      <!--PrivateComment-->
      <a href="/plans/PrivatePath" aria-label="PrivateLabel" title="PrivateTitle">PrivatePlan</a>
      <button class="bg-accent" style="width: 27.56319%">523719</button>
      <input type="number" value="523719" placeholder="PrivatePlaceholder">
      <textarea>PrivateText</textarea><input type="file" name="PrivateFile">
      <select><option value="PrivateOption" selected>523719</option></select>
      <svg><path d="M523719 999"/><text>PrivateFigure</text></svg>
      <canvas>PrivateCanvas</canvas><img alt="PrivatePhoto" src="/PrivatePhoto">
      <style>.PrivateStyle { width: 523719px }</style>
    </main>`;
  // jsdom doesn't fetch stylesheets. Supply an in-memory CSSStyleSheet for the Vite build link.
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "/assets/index-7caafeed.css";
  const sheet = new CSSStyleSheet();
  sheet.insertRule(".flex { display: flex; }");
  Object.defineProperty(link, "sheet", { value: sheet });
  document.body.prepend(link);
  const events: eventWithTime[] = [];
  const stop = record({
    ...privacyOptions.session_recording,
    recordCanvas: false,
    emit: (event) => events.push(event),
  });
  try {
    // CSSOM mutations bypass the blocked <style> and DOM attribute masks.
    document.querySelector("style")!.sheet!.insertRule(".PrivateRule { width: 523719px; }");
    const button = document.querySelector("button")!;
    button.textContent = "PrivateMutation";
    button.style.width = "53.45678%";
    button.setAttribute("title", "PrivateAttribute");
    button.className = "flex gap-4 PrivateClassChanged";
    button.click();
    const input = document.querySelector("input")!;
    input.value = "908601";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 10));
  } finally {
    stop?.();
  }
  expect(events.some((e) => e.type === EventType.FullSnapshot)).toBe(true);
  expect(
    events.some(
      (e) =>
        e.type === EventType.IncrementalSnapshot &&
        e.data.source === IncrementalSource.MouseInteraction,
    ),
  ).toBe(true);
  const sent = privacyOptions.before_send({
    uuid: "recording",
    event: "$snapshot",
    properties: { $snapshot_data: events },
  });
  expect(sent?.properties.$snapshot_data).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ type: EventType.FullSnapshot }),
      expect.objectContaining({
        type: EventType.IncrementalSnapshot,
        data: expect.objectContaining({ source: IncrementalSource.MouseInteraction }),
      }),
    ]),
  );
  const data = JSON.stringify(sent?.properties.$snapshot_data);
  expect(data).toContain("/assets/index-7caafeed.css");
  expect(data).not.toContain("display: flex");
  expect(data).toContain("flex gap-2");
  expect(data).toContain("flex gap-4");
  expect(data).toContain("••••");
  expect(data).not.toMatch(/Private|523719|908601|27\.56319|53\.45678/);
  expect(data).not.toContain('"tagName":"path"');
});
