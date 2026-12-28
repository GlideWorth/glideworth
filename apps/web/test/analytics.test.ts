import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { CaptureResult } from "posthog-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CapturedNetworkRequest } from "posthog-js";
import {
  isSharePath,
  scrubEvent,
  scrubNetworkRequest,
  scrubUrl,
  isPrivatePath,
  privacyOptions,
} from "../src/lib/analytics-privacy";
import { uiHostFor } from "../src/lib/analytics";

const posthogMock = vi.hoisted(() => ({ __loaded: false, captureException: vi.fn() }));
vi.mock("posthog-js", () => ({ default: posthogMock }));

describe("scrubUrl", () => {
  it("drops the query string and fragment", () => {
    expect(scrubUrl("https://app.glideworth.com/verify-email#token=abc")).toBe(
      "https://app.glideworth.com/verify-email",
    );
    expect(scrubUrl("https://app.glideworth.com/settings/billing?checkout=success")).toBe(
      "https://app.glideworth.com/settings/billing",
    );
    expect(scrubUrl("/signin/2fa#challenge=x&next=/plans")).toBe("/signin/2fa");
  });

  it("hides share-link tokens", () => {
    expect(scrubUrl("https://app.glideworth.com/share/s3cr3t-token")).toBe(
      "https://app.glideworth.com/share/:token",
    );
    expect(scrubUrl("/share/s3cr3t/print?x=1")).toBe("/share/:token");
  });

  it("keeps ordinary routes, templates dynamic segments and fails closed on arbitrary paths", () => {
    expect(scrubUrl("https://app.glideworth.com/plans/abc123")).toBe(
      "https://app.glideworth.com/plans/:plan",
    );
    expect(scrubUrl("/demo/plans/Private%20Plan?balance=523719#token")).toBe("/demo/plans/:plan");
    expect(scrubUrl("/demo/compare")).toBe("/demo/compare");
    expect(scrubUrl("/settings/PrivateName")).toBe("/other");
    expect(scrubUrl("/PrivateName/523719")).toBe("/other");
    expect(scrubUrl("https://PrivateName.example/PrivatePlan")).toBe("/other");
    expect(scrubUrl("https://PrivateName:password@app.glideworth.com/plans")).toBe(
      "https://app.glideworth.com/plans",
    );
  });
});

function capture(event: string, properties: Record<string, unknown>): CaptureResult {
  return { uuid: "event-id", event, properties };
}

describe("scrubEvent", () => {
  it.each([
    "retirement_comparison_started",
    "retirement_comparison_canceled",
    "retirement_comparison_completed",
    "retirement_comparison_failed",
    "retirement_branch_saved",
  ])("keeps the %s interaction without identifying the plan or outcome", (event) => {
    const input = capture(event, {
      $pathname: "/",
      plan: "Private",
      amount: 523719,
      plan_id: "PrivatePlan",
      retire: 58,
      funded: 83,
      branch: "PrivateName",
    });
    const output = scrubEvent(input);
    expect(output?.event).toBe(event);
    expect(output?.properties).toEqual({ $pathname: "/" });
  });
  it("templates current and previous URLs, and drops campaigns, referrers and person properties", () => {
    const input = capture("$identify", {
      $current_url: "https://app.glideworth.com/plans/PrivatePlan?balance=523719#secret",
      $pathname: "/plans/PrivatePlan",
      $prev_pageview_pathname: "/share/PrivateToken",
      $session_entry_url: "/signup?name=PrivateName",
      $referrer: "https://www.google.com/search?q=PrivateName",
      utm_source: "PrivateName",
      plan_count: 2,
      $set: { email: "PrivateName@example.invalid" },
      distinct_id: "account-id",
      $anon_distinct_id: "browser-id",
      $session_id: "session-id",
      $process_person_profile: true,
      workspace_role: "owner",
      plan_status: "active",
    });
    input.$set_once = { $initial_current_url: "/accept#token=PrivateToken" };
    input.$set = { name: "PrivateName" };
    expect(scrubEvent(input)).toEqual({
      uuid: "event-id",
      event: "$identify",
      properties: {
        $current_url: "https://app.glideworth.com/plans/:plan",
        $pathname: "/plans/:plan",
        $prev_pageview_pathname: "/share/:token",
        distinct_id: "account-id",
        $anon_distinct_id: "browser-id",
        $session_id: "session-id",
        $process_person_profile: true,
        workspace_role: "owner",
        plan_status: "active",
      },
    });
  });

  it("keeps only numeric web vitals without URLs, element data or attribution", () => {
    const out = scrubEvent(
      capture("$web_vitals", {
        $web_vitals_LCP_value: 1200,
        $web_vitals_LCP_event: { value: 1200, attribution: { url: "/share/tok" } },
        $web_vitals_CLS_value: "PrivatePlan",
        $elements: [{ tag_name: "a", href: "/share/tok" }],
      }),
    );
    expect(out?.properties).toEqual({ $web_vitals_LCP_value: 1200 });
  });

  it("rejects heatmaps (including URL keys), copy events and unknown event names entirely", () => {
    for (const name of ["$$heatmap", "$copy_autocapture", "PrivatePlan"]) {
      expect(
        scrubEvent(
          capture(name, {
            $heatmap_data: { "/share/secret": [{ x: 1 }] },
            $selected_content: "PrivateName",
          }),
        ),
      ).toBeNull();
    }
  });

  it.each(["$autocapture", "$dead_click", "$rageclick"])(
    "keeps only a route and control for %s",
    (event) => {
      const out = scrubEvent(
        capture(event, {
          $event_type: "click",
          $pathname: "/demo/plans/PrivatePlan",
          $elements_chain: 'button.PrivateClass:text="PrivateName"href="/share/secret";div',
          $elements: [{ tag_name: "button", $el_text: "PrivateName", title: "523719" }],
          $external_click_url: "https://example.invalid/PrivatePlan",
          $el_text: "PrivateName",
          $input_value: "523719",
          $selected_content: "PrivatePlan",
          $exception: { value: "PrivatePlan" },
        }),
      );
      expect(out?.properties).toEqual({
        $event_type: "click",
        $pathname: "/demo/plans/:plan",
        control: "button",
      });
    },
  );

  it("allows the named product events and only fixed labels", () => {
    expect(
      scrubEvent(
        capture("demo_started", {
          entry_path: "/plans/PrivatePlan",
          has_saved_edits: true,
          plan_name: "PrivatePlan",
        }),
      )?.properties,
    ).toEqual({ entry_path: "/plans/:plan", has_saved_edits: true });
    expect(
      scrubEvent(
        capture("plan_created", {
          creation_source: "template",
          template_id: "PrivatePlan",
          balance: 523719,
          source: "PrivateName",
        }),
      )?.properties,
    ).toEqual({ creation_source: "template" });
  });

  it("drops the benign ResizeObserver loop notification", () => {
    expect(
      scrubEvent(
        capture("$exception", {
          $exception_message: "ResizeObserver loop completed with undelivered notifications.",
          $exception_list: [
            {
              type: "Error",
              value: "ResizeObserver loop completed with undelivered notifications.",
            },
          ],
        }),
      ),
    ).toBeNull();
    expect(
      scrubEvent(
        capture("$exception", {
          $exception_list: [{ type: "Error", value: "ResizeObserver loop limit exceeded" }],
        }),
      ),
    ).toBeNull();
  });

  it("rebuilds exceptions using standard types and mapped chunk positions only", () => {
    const chunk_id = "e72a348f-1b69-4b6b-a9e5-e3c5e8faaa05";
    const out = scrubEvent(
      capture("$exception", {
        $exception_message: "PrivatePlan 523719",
        $exception_steps: ["PrivatePlan"],
        $exception_list: [
          {
            type: "TypeError",
            value: "PrivateName",
            mechanism: { source: "PrivateName" },
            stacktrace: {
              frames: [
                {
                  filename: "/plans/PrivatePlan",
                  function: "PrivateName",
                  lineno: 1,
                  colno: 123,
                  chunk_id,
                  context_line: "PrivatePlan",
                  vars: { amount: 523719 },
                },
                { filename: "/share/PrivateToken", lineno: 2 },
              ],
            },
          },
          { type: "PrivatePlan", value: "523719" },
        ],
      }),
    );
    expect(out?.properties).toEqual({
      $exception_list: [
        {
          type: "TypeError",
          value: "[masked]",
          stacktrace: {
            type: "raw",
            frames: [{ platform: "web:javascript", chunk_id, lineno: 1, colno: 123 }],
          },
        },
      ],
    });
    expect(
      JSON.stringify(
        scrubEvent(
          capture("$exception", {
            $exception_list: [{ type: "PrivateName" }],
          }),
        ),
      ),
    ).not.toContain("PrivateName");
  });

  it("leaves recorder-masked data intact without forwarding other snapshot properties", () => {
    const data = [{ type: 4, data: { href: "https://app.glideworth.com/plans/:plan" } }];
    const out = scrubEvent(
      capture("$snapshot", {
        $snapshot_data: [
          ...data,
          { type: 4, data: { href: "/plans/PrivatePlan" } },
          { type: 3, cv: "2024-10", data: { source: 8, adds: "PrivateCompressedCSS" } },
          { type: 3, data: { source: 9, commands: ["PrivateCanvas"] } },
          { type: 3, data: { source: 13, set: { value: "PrivateStyle" } } },
          { type: 5, data: { tag: "$posthog_config", payload: "PrivateConfig" } },
          { type: 6, data: { plugin: "rrweb/console@1", payload: "PrivateLog" } },
          { type: 6, data: { plugin: "network", payload: "PrivateRequest" } },
        ],
        $snapshot_bytes: 1024,
        $session_id: "session",
        $window_id: "window",
        $set: { name: "PrivateName" },
        $sdk_debug_replay_rrweb_error: "PrivatePlan",
      }),
    );
    expect(out?.properties.$snapshot_data).toEqual(data);
    expect(out?.properties.$snapshot_data[0]).toBe(data[0]);
    expect(out?.properties).toMatchObject({
      $snapshot_bytes: 1024,
      $session_id: "session",
      $window_id: "window",
    });
    expect(JSON.stringify(out)).not.toContain("Private");
  });

  it("passes null through", () => {
    expect(scrubEvent(null)).toBeNull();
  });
});

describe("recorder privacy", () => {
  it("scrubs recorder page URLs and discards every network record, including initial requests", () => {
    const name = "https://app.glideworth.com/share/tok?a=1";
    expect(scrubNetworkRequest({ name } as CapturedNetworkRequest)).toEqual({
      name: "https://app.glideworth.com/share/:token",
    });
    expect(scrubNetworkRequest({ name, isInitial: true } as CapturedNetworkRequest)).toBeNull();
    expect(
      scrubNetworkRequest({
        name,
        duration: 7,
        entryType: "resource",
        startTime: 1,
        method: "POST",
        requestBody: "PrivatePlan",
        responseBody: "523719",
        requestHeaders: { authorization: "PrivateToken" },
      } as CapturedNetworkRequest),
    ).toBeNull();
  });

  it("overrides project settings for click text, canvases, network and console content", () => {
    expect(privacyOptions).toMatchObject({
      strict_script_versioning: true,
      capture_performance: { network_timing: false, web_vitals_attribution: false },
      capture_heatmaps: false,
      mask_all_text: true,
      mask_all_element_attributes: true,
      enable_recording_console_log: false,
      logs: { captureConsoleLogs: false },
      save_campaign_params: false,
      save_referrer: false,
      session_recording: {
        maskAllInputs: true,
        maskAllElementAttributes: false,
        maskAttributeFn: expect.any(Function),
        maskTextSelector: "*",
        recordBody: false,
        recordHeaders: false,
        captureCanvas: { recordCanvas: false },
        captureJsonLd: false,
      },
    });
  });
});

describe("isSharePath", () => {
  it("matches shared-plan pages only", () => {
    expect(isSharePath("/share/tok")).toBe(true);
    expect(isSharePath("/share")).toBe(true);
    expect(isSharePath("/shared-things")).toBe(false);
    expect(isSharePath("/plans")).toBe(false);
    expect(isPrivatePath("/Share/tok")).toBe(true);
    expect(isPrivatePath("/%73hare/tok")).toBe(true);
    expect(isPrivatePath("/demo/share/tok")).toBe(true);
    expect(isPrivatePath("/try")).toBe(true);
    expect(isPrivatePath("/demo")).toBe(false);
  });
});

describe("uiHostFor", () => {
  it("maps the ingestion host to the PostHog app", () => {
    expect(uiHostFor("https://us.i.posthog.com")).toBe("https://us.posthog.com");
    expect(uiHostFor("https://eu.i.posthog.com")).toBe("https://eu.posthog.com");
    expect(uiHostFor("https://ph.example.com")).toBe("https://ph.example.com");
  });
});

describe("reportError", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
    posthogMock.captureException.mockClear();
    posthogMock.__loaded = false;
  });

  /** The module reads the PostHog env at import, so load a fresh copy after stubbing it. */
  async function load(withPostHog: boolean) {
    vi.resetModules();
    vi.stubEnv("VITE_PUBLIC_POSTHOG_PROJECT_TOKEN", withPostHog ? "phc_test" : "");
    vi.stubEnv("VITE_PUBLIC_POSTHOG_HOST", withPostHog ? "https://us.i.posthog.com" : "");
    return (await import("../src/lib/analytics")).reportError;
  }

  it("sends a caught error to PostHog on the hosted build", async () => {
    const reportError = await load(true);
    posthogMock.__loaded = true;
    const err = new Error("boom");
    reportError(err);
    expect(posthogMock.captureException).toHaveBeenCalledWith(err);
  });

  it("does nothing without PostHog (self-host and local builds)", async () => {
    const reportError = await load(false);
    posthogMock.__loaded = true;
    reportError(new Error("boom"));
    expect(posthogMock.captureException).not.toHaveBeenCalled();
  });

  it("does nothing before PostHog has started", async () => {
    const reportError = await load(true);
    reportError(new Error("boom"));
    expect(posthogMock.captureException).not.toHaveBeenCalled();
  });
});

// The public export deliberately has no hosted infrastructure or relay generator.
if (existsSync(resolve(__dirname, "../../../infra"))) {
  it("strips browser credentials and referrers on every path that relays PostHog traffic", () => {
    const generator = readFileSync(resolve(__dirname, "../../../infra/scripts/gen-csp.sh"), "utf8");
    const proxies = [
      ...generator.matchAll(/reverse_proxy https:\/\/\$\{ph_\w+\} \{([\s\S]*?)\n\s*\}/g),
    ];
    expect(proxies).toHaveLength(3);
    for (const [, block] of proxies) {
      expect(block).toContain("header_up -Cookie");
      expect(block).toContain("header_up -Authorization");
      expect(block).toContain("header_up -Referer");
      expect(block).toContain("header_up -X-Csrf-Token");
      expect(block).toContain("header_down -Set-Cookie");
    }
  });
}
