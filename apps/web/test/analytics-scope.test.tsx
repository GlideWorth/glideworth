import { cleanup, render } from "@testing-library/react";
import type { PostHogConfig } from "posthog-js";
import { afterEach, describe, expect, it, vi } from "vitest";

const sdk = vi.hoisted(() => ({
  __loaded: false,
  init: vi.fn((_key: string, _options: Partial<PostHogConfig>) => {
    sdk.__loaded = true;
  }),
  identify: vi.fn(),
  get_property: vi.fn((): unknown => sdk.identify.mock.lastCall?.[0]),
  register: vi.fn(),
  reset: vi.fn(),
  captureException: vi.fn(),
  stopSessionRecording: vi.fn(),
  startSessionRecording: vi.fn(),
}));
const state = vi.hoisted(() => ({ signedIn: false }));
vi.mock("posthog-js", () => ({ default: sdk }));
vi.mock("@tanstack/react-router", () => ({ useRouterState: () => location.pathname }));
vi.mock("../src/lib/auth", () => ({
  useSession: () => ({
    data: state.signedIn
      ? {
          kind: "authenticated",
          cloud: {
            user: { id: "opaque-id", email: "PrivateName@example.invalid", name: "PrivateName" },
            workspace: {
              name: "PrivateHousehold",
              role: "owner",
              access: { level: "full", reason: "trial" },
            },
          },
        }
      : { kind: "cloud-signed-out" },
  }),
}));

afterEach(() => {
  cleanup();
  history.replaceState({}, "", "/");
  state.signedIn = false;
  sdk.__loaded = false;
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

async function load(path: string, hosted = true) {
  vi.resetModules();
  history.replaceState({}, "", path);
  vi.stubEnv("VITE_PUBLIC_POSTHOG_PROJECT_TOKEN", hosted ? "phc_test" : "");
  vi.stubEnv("VITE_PUBLIC_POSTHOG_HOST", hosted ? "https://us.i.posthog.com" : "");
  const { Analytics } = await import("../src/lib/analytics");
  return () => <Analytics fallback={() => null}>Planner</Analytics>;
}

describe("hosted analytics scope", () => {
  it("renders the self-hosted app without starting PostHog", async () => {
    state.signedIn = true;
    const app = await load("/plans/PrivatePlan", false);
    expect(render(app()).getByText("Planner")).toBeTruthy();
    expect(sdk.init).not.toHaveBeenCalled();
    expect(sdk.identify).not.toHaveBeenCalled();
  });

  it.each(["/try", "/share/PrivateToken", "/demo/share/PrivateToken"])(
    "does not load on %s",
    async (path) => {
      const app = await load(path);
      render(app());
      expect(sdk.init).not.toHaveBeenCalled();
      expect(sdk.startSessionRecording).not.toHaveBeenCalled();
    },
  );

  it("uses the same masking for the editable demo with a separate anonymous identity", async () => {
    state.signedIn = true;
    const app = await load("/demo/plans/PrivatePlan");
    render(app());
    expect(sdk.init).toHaveBeenCalledWith(
      "phc_test",
      expect.objectContaining({
        persistence_name: "phc_test_masked_demo",
        session_recording: expect.objectContaining({ maskTextSelector: "*", maskAllInputs: true }),
      }),
    );
    expect(sdk.identify).not.toHaveBeenCalled();
  });

  it("identifies by id alone, keeps only access categories and resets on sign-out", async () => {
    state.signedIn = true;
    const app = await load("/plans/PrivatePlan");
    const view = render(app());
    expect(sdk.identify.mock.calls).toEqual([["opaque-id"]]);
    expect(sdk.register.mock.calls).toEqual([
      [
        {
          access_level: "full",
          plan_status: "trial",
          workspace_role: "owner",
        },
      ],
    ]);
    state.signedIn = false;
    view.rerender(app());
    expect(sdk.reset).toHaveBeenCalledOnce();
  });

  it("clears an account id restored by the SDK on a signed-out reload", async () => {
    sdk.get_property.mockReturnValueOnce("old-account-id");
    const app = await load("/signin");
    render(app());
    expect(sdk.reset).toHaveBeenCalledOnce();
    expect(sdk.identify).not.toHaveBeenCalled();
  });

  it("stops replay and suppresses late SDK events while on an excluded route, then resumes", async () => {
    const app = await load("/plans");
    const view = render(app());
    const filter = sdk.init.mock.calls[0]![1].before_send;
    if (typeof filter !== "function") throw new Error("Missing event filter");
    const event = { uuid: "event", event: "$snapshot", properties: { $snapshot_data: [] } };
    expect(filter(event)).toBeTruthy();
    history.pushState({}, "", "/share/PrivateToken");
    view.rerender(app());
    expect(sdk.stopSessionRecording).toHaveBeenCalledOnce();
    expect(filter(event)).toBeNull();
    history.pushState({}, "", "/try");
    view.rerender(app());
    expect(filter(event)).toBeNull();
    expect(sdk.startSessionRecording).not.toHaveBeenCalled();
    history.pushState({}, "", "/plans");
    view.rerender(app());
    expect(sdk.startSessionRecording).toHaveBeenCalledOnce();
    expect(sdk.init).toHaveBeenCalledOnce();
    expect(filter(event)).toBeTruthy();
  });
});
