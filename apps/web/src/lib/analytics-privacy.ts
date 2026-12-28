/** The hosted app's PostHog boundary. Replays are masked at the DOM, before compression.
 * Every other event is rebuilt from known fields, including the SDK's own automatic events.
 */
import type { CaptureResult, CapturedNetworkRequest, PostHogConfig } from "posthog-js";
import { EventType, IncrementalSource } from "posthog-js/rrweb-types";
import { FEEDBACK_KIND_QUESTION, feedbackSubmission } from "./feedback";

export function isSharePath(pathname: string): boolean {
  return /^\/(?:demo\/)?share(?:\/|$)/i.test(pathname);
}

export function isPrivatePath(pathname: string): boolean {
  // Match the router's decoded paths too.
  try {
    const path = decodeURIComponent(pathname).replace(/\/+/g, "/");
    return isSharePath(path) || /^\/try(?:\/|$)/i.test(path);
  } catch {
    return true;
  }
}

const ROUTES = new Set(
  `/ /finances /plans /results /chance /cashflow /taxes /compare /progress /insights
   /estate /builder /reports /summary /settings /welcome /welcome/setup /import /accept
   /signup /check-email /verify-email /signin /signin/2fa /forgot-password /reset-password
   /set-password /invite /confirm-email /signup/google /signin/google-exists /google-link
   /sign-up /register /sign-in /login`.split(/\s+/),
);
const SETTINGS =
  /^\/settings\/(profile|appearance|planning|checkins|sharing|people|apps|audit|data|keys|webhooks|ai|about|account|security|workspace|members|billing)$/;

function routeFor(pathname: string): string {
  const demo = /^\/demo(?:\/|$)/.test(pathname) ? "/demo" : "";
  const path = pathname.slice(demo.length).replace(/\/+$/, "") || "/";
  if (path === "/") return demo || "/";
  if (ROUTES.has(path) || SETTINGS.test(path)) return demo + path;
  if (path.startsWith("/plans/")) return demo + "/plans/:plan";
  if (isSharePath(path)) return demo + "/share/:token";
  return demo + "/other";
}

/** Plan ids can come from imported documents. Even unknown routes must never carry arbitrary text. */
export function scrubUrl(value: string): string {
  try {
    const origin = typeof location === "undefined" ? "https://app.glideworth.com" : location.origin;
    const url = new URL(value, origin);
    if (url.origin !== origin && url.origin !== "https://app.glideworth.com") return "/other";
    return (value.startsWith("/") ? "" : url.origin) + routeFor(url.pathname);
  } catch {
    return "/other";
  }
}

/** Replay calls this with just { name } for the page itself. Reject all request records. */
export function scrubNetworkRequest(
  request: CapturedNetworkRequest,
): CapturedNetworkRequest | null {
  if (Object.keys(request).length !== 1 || typeof request.name !== "string") return null;
  return { ...request, name: scrubUrl(request.name) };
}

// Keep the shape and hierarchy of the app in replay. Only fixed layout utilities survive, never
// arbitrary Tailwind values, data attributes, inline CSS (including chart widths), labels or links.
const LAYOUT = new Set(
  `flex inline-flex flex-col flex-wrap flex-1 shrink-0 grow block inline-block grid
   grid-cols-1 grid-cols-2 grid-cols-3 grid-cols-4 hidden items-center items-start
   items-end justify-center justify-between justify-end relative absolute fixed inset-0
   sticky top-0 bottom-0 right-0 left-0 w-full h-full min-w-0 min-h-0 max-w-full mx-auto
   ml-auto truncate overflow-hidden overflow-auto overflow-y-auto overflow-x-auto
   whitespace-nowrap border border-b border-t border-r border-l border-border rounded
   rounded-md rounded-lg rounded-xl rounded-full shadow-card shadow-pop bg-surface
   bg-surface-2 bg-surface-3 bg-accent text-center text-right text-sm text-xs text-lg
   text-xl text-2xl font-medium font-semibold`.split(/\s+/),
);
const SPACING = /^(?:gap|p|px|py|mt|mb|size)-(?:0|0\.5|1|1\.5|2|2\.5|3|3\.5|4|5|6|8|10|12)$/;

export function maskReplayAttribute(name: string, value: string, element?: Element): string {
  if (name === "class") {
    return value
      .split(/\s+/)
      .filter((token) => {
        const base = token.replace(/^(?:sm|md|lg|xl|2xl):/, "");
        return LAYOUT.has(base) || SPACING.test(base);
      })
      .join(" ");
  }
  // Keep the public build stylesheet for layout. Never inline mutable CSS or pass an arbitrary href.
  if (
    (name === "href" || name === "rel") &&
    element instanceof HTMLLinkElement &&
    element.rel === "stylesheet" &&
    /^\/assets\/index-[\w-]{8}\.css$/.test(element.getAttribute("href") ?? "") &&
    element.href.startsWith(location.origin + "/assets/")
  ) {
    return name === "href" ? element.href : "stylesheet";
  }
  if (name === "rr_width" || name === "rr_height") {
    // rrweb needs the placeholder's dimensions for blocked elements.
    return /^\d+(?:\.\d+)?px$/.test(value) ? value : "";
  }
  return "";
}

const maskText = (text: string) => (text.trim() ? "••••" : " ");

export const privacyOptions = {
  // Use exactly the recorder that supports maskAttributeFn, with no unversioned fallback.
  strict_script_versioning: true,
  save_campaign_params: false,
  save_referrer: false,
  disable_capture_url_hashes: true,
  advanced_disable_feature_flags: true,
  advanced_disable_feature_flags_on_first_load: true,
  disable_surveys: true,
  disable_product_tours: true,
  disable_conversations: true,
  capture_webmcp: false,
  autocapture: { dom_event_allowlist: ["click"], capture_copied_text: false },
  mask_all_element_attributes: true,
  mask_all_text: true,
  capture_dead_clicks: true,
  rageclick: true,
  capture_heatmaps: false,
  capture_exceptions: {
    capture_unhandled_errors: true,
    capture_unhandled_rejections: true,
    capture_console_errors: false,
  },
  error_tracking: { exception_steps: { enabled: false } },
  capture_performance: { network_timing: false, web_vitals: true, web_vitals_attribution: false },
  metrics: { network: false },
  logs: { captureConsoleLogs: false },
  enable_recording_console_log: false,
  session_recording: {
    maskAllInputs: true,
    maskTextSelector: "*",
    maskTextFn: maskText,
    maskInputFn: maskText,
    // In rrweb the global switch disables the custom attribute filter. Pin the switch
    // here so a project default cannot bypass our allowlist for layout classes.
    maskAllElementAttributes: false,
    maskAttributeFn: maskReplayAttribute,
    inlineStylesheet: false,
    slimDOMOptions: { script: true, comment: true },
    attributeFilter: ["class"],
    blockSelector: [
      "canvas,svg,img,picture,video,audio,iframe,object,embed,script,style",
      "select,option,input[type=file],input[type=range],[contenteditable]",
      "meter,progress,[role=img],[role=slider],[role=progressbar],[_echarts_instance_]",
    ].join(","),
    captureCanvas: { recordCanvas: false },
    captureJsonLd: false,
    recordCrossOriginIframes: false,
    recordHeaders: false,
    recordBody: false,
    maskCapturedNetworkRequestFn: scrubNetworkRequest,
  },
  before_send: scrubEvent,
} satisfies Partial<PostHogConfig>;

const EVENTS = new Set([
  "retirement_comparison_started",
  "retirement_comparison_canceled",
  "retirement_comparison_completed",
  "retirement_comparison_failed",
  "retirement_branch_saved",
  "$pageview",
  "$pageleave",
  "$snapshot",
  "$identify",
  "$web_vitals",
  "$exception",
  "$autocapture",
  "$dead_click",
  "$rageclick",
  "signup_started",
  "account_created",
  "email_verified",
  "sign_in_completed",
  "two_factor_sign_in_completed",
  "onboarding_plan_created",
  "plan_created",
  "csv_import_completed",
  "share_link_created",
  "billing_checkout_started",
  "billing_checkout_completed",
  "demo_started",
  "demo_signup_clicked",
  "survey shown",
  "survey dismissed",
  "survey sent",
]);

// SDK transport, session and device fields. No person properties, entry URLs, campaign tags,
// referrers, autocapture element chains, heatmap keys, debug strings or nested context.
const SCALARS = [
  "token",
  "distinct_id",
  "$device_id",
  "$user_id",
  "$anon_distinct_id",
  "$session_id",
  "$window_id",
  "$pageview_id",
  "$is_identified",
  "$process_person_profile",
  "$insert_id",
  "$time",
  "$lib",
  "$lib_version",
  "$config_defaults",
  "$recording_status",
  "$browser",
  "$browser_version",
  "$os",
  "$os_version",
  "$device_type",
  "$viewport_height",
  "$viewport_width",
  "$screen_height",
  "$screen_width",
  "$prev_pageview_duration",
];

const LABELS: Record<string, readonly unknown[]> = {
  plan_status: [
    "trial",
    "active",
    "past_due_grace",
    "comped",
    "trial_expired",
    "past_due",
    "unpaid",
    "canceled",
    "paused",
    "incomplete",
    "no_subscription",
    "suspended",
  ],
  access_level: ["full", "read_only", "suspended"],
  workspace_role: ["owner", "editor", "viewer"],
  method: ["google", "email"],
  source: [
    "direct",
    "estimate",
    "coast-fire",
    "fire",
    "fat-fire",
    "barista-fire",
    "how-long",
    "withdrawal",
    "monte-carlo",
    "rmd",
    "inherited-rmd",
    "sepp-72t",
    "rule-of-55",
    "k401-withdrawal",
    "irmaa",
    "uk-fire",
    "uk-pension-age",
    "uae-gratuity",
    "retirement-tax",
    "roth-conversion",
    "aca-subsidy",
    "guardrails",
    "retirement-spending",
    "historical-backtest",
    "uk-drawdown",
    "social-security",
  ],
  authentication_method: ["recovery_code", "authenticator_code"],
  creation_source: ["template", "copy"],
  template_id: ["blank", "work-save-retire", "retire-early", "phased", "staggered"],
  amounts_visibility: ["full", "percent", "hidden"],
  money_basis: ["real", "nominal"],
  expires_in_days: [7, 14, 30, 90, 365],
  includes_success_rate: [true, false],
  import_kind: ["account-balances", "progress-snapshots", "transactions"],
  billing_interval: ["month", "year"],
  during_trial: [true, false],
  placement: ["banner", "account_only", "share"],
  has_saved_edits: [true, false],
  $event_type: ["click"],
};

// Keep only known JS error types and locations in source-mapped build chunks. Messages, function
// names, component stacks, source snippets and even raw filenames can contain imported text.
const JS_ERRORS = new Set([
  "Error",
  "TypeError",
  "RangeError",
  "ReferenceError",
  "SyntaxError",
  "URIError",
  "AggregateError",
]);
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Chrome reports this as an unhandled Error; it is a benign layout notification, not an app crash. */
const RESIZE_OBSERVER_LOOP =
  /^ResizeObserver loop (?:limit exceeded|completed with undelivered notifications)\.?$/;

function exceptionText(source: Record<string, unknown>): string {
  if (typeof source.$exception_message === "string") return source.$exception_message;
  const list = source.$exception_list;
  const first = Array.isArray(list) ? list[0] : undefined;
  return isRecord(first) && typeof first.value === "string" ? first.value : "";
}

function scrubException(list: unknown) {
  const error: unknown = Array.isArray(list) ? list[0] : undefined;
  const type =
    isRecord(error) && typeof error.type === "string" && JS_ERRORS.has(error.type)
      ? error.type
      : "Error";
  const raw = isRecord(error) && isRecord(error.stacktrace) ? error.stacktrace.frames : undefined;
  const frames = Array.isArray(raw)
    ? raw.filter(isRecord).flatMap((frame) => {
        if (typeof frame.chunk_id !== "string" || !UUID.test(frame.chunk_id)) return [];
        return [
          {
            platform: "web:javascript",
            chunk_id: frame.chunk_id,
            ...(Number.isSafeInteger(frame.lineno) ? { lineno: frame.lineno } : {}),
            ...(Number.isSafeInteger(frame.colno) ? { colno: frame.colno } : {}),
          },
        ];
      })
    : [];
  return [{ type, value: "[masked]", stacktrace: { type: "raw", frames } }];
}

// rrweb captures CSSOM insertRule and style declaration changes independently of blocked <style>
// elements and attribute masks. Drop these, input values, plugin payloads and custom diagnostics,
// keeping only DOM updates and pointer/scroll activity. In posthog-js 1.450.0 the frame type and
// incremental source remain outside compression even for a compressed stylesheet mutation.
const REPLAY_SOURCES = new Set<number>([
  IncrementalSource.Mutation,
  IncrementalSource.MouseMove,
  IncrementalSource.MouseInteraction,
  IncrementalSource.Scroll,
  IncrementalSource.ViewportResize,
  IncrementalSource.TouchMove,
  IncrementalSource.Drag,
]);

function keepReplayFrame(frame: unknown): boolean {
  if (!isRecord(frame)) return false;
  const { type, data } = frame;
  if (
    type === EventType.FullSnapshot ||
    type === EventType.Load ||
    type === EventType.DomContentLoaded
  )
    return true;
  if (!isRecord(data)) return false;
  if (type === EventType.IncrementalSnapshot)
    return typeof data.source === "number" && REPLAY_SOURCES.has(data.source);
  // Page URLs have already passed through scrubNetworkRequest. Fail closed on an unmasked URL.
  if (type === EventType.Meta)
    return typeof data.href === "string" && data.href === scrubUrl(data.href);
  if (type === EventType.Custom && (data.tag === "$pageview" || data.tag === "$url_changed")) {
    return (
      isRecord(data.payload) &&
      typeof data.payload.href === "string" &&
      data.payload.href === scrubUrl(data.payload.href)
    );
  }
  return false;
}

/** before_send runs after the SDK has enriched the event. Build a new envelope to exclude e.g.
 * $set, $set_once and any new fields the SDK adds. Replay data is already masked and may be compressed.
 */
export function scrubEvent(input: CaptureResult | null): CaptureResult | null {
  if (!input || !EVENTS.has(input.event)) return null;
  if (typeof location !== "undefined" && isPrivatePath(location.pathname)) return null;
  const { event, uuid, timestamp } = input;
  const source: Record<string, unknown> = input.properties;
  if (event === "$exception" && RESIZE_OBSERVER_LOOP.test(exceptionText(source))) return null;
  const properties: Record<string, unknown> = {};
  for (const key of SCALARS) {
    const value = source[key];
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean")
      properties[key] = value;
  }
  if (event === "$snapshot") {
    if (!Array.isArray(source.$snapshot_data)) return null;
    properties.$snapshot_data = source.$snapshot_data.filter(keepReplayFrame);
    if (typeof source.$snapshot_bytes === "number")
      properties.$snapshot_bytes = source.$snapshot_bytes;
    if (typeof location !== "undefined") properties.$snapshot_host = location.hostname;
    return { event, uuid, timestamp, properties };
  }

  for (const [key, allowed] of Object.entries(LABELS)) {
    if (allowed.includes(source[key])) properties[key] = source[key];
  }
  for (const key of ["$pathname", "$current_url", "entry_path", "$prev_pageview_pathname"]) {
    const value = source[key];
    if (typeof value === "string") properties[key] = scrubUrl(value);
  }
  if (event === "$autocapture" || event === "$dead_click" || event === "$rageclick") {
    const chain = source.$elements_chain;
    const tag =
      typeof chain === "string" && /^(button|a|input|select|textarea|label)\b/.exec(chain)?.[1];
    if (tag) properties.control = tag;
  }
  if (event === "$web_vitals") {
    for (const metric of ["CLS", "FCP", "INP", "LCP", "TTFB"]) {
      const key = "$web_vitals_" + metric + "_value";
      if (typeof source[key] === "number") properties[key] = source[key];
    }
  }
  if (event === "$exception") {
    properties.$exception_list = scrubException(source.$exception_list);
    if (typeof source.$release_id === "string" && UUID.test(source.$release_id))
      properties.$release_id = source.$release_id;
  }
  if (event.startsWith("survey ")) {
    if (source.$survey_name !== "Send feedback" || typeof source.$survey_id !== "string")
      return null;
    properties.$survey_name = source.$survey_name;
    properties.$survey_id = source.$survey_id;
    // The one intentional text field is the message the user actively submits in the feedback dialog.
    if (event === "survey sent") {
      const kind = FEEDBACK_KIND_QUESTION.choices.find(
        (choice) => choice === source.$survey_response,
      );
      const message = source.$survey_response_1;
      const id = source.$survey_submission_id;
      if (!kind || typeof message !== "string" || typeof id !== "string" || !UUID.test(id))
        return null;
      Object.assign(properties, feedbackSubmission(source.$survey_id, id, kind, message));
    }
  }
  return { event, uuid, timestamp, properties };
}
