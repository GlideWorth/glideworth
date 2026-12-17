/**
 * Hosted builds only. Caddy forwards /relay to PostHog in production. Self-host images and local
 * builds leave both build variables empty. See analytics-privacy.ts for exactly what may be sent.
 */
import {
  PostHogErrorBoundary,
  type PostHogErrorBoundaryFallbackProps,
  PostHogProvider,
  usePostHog,
} from "@posthog/react";
import { useRouterState } from "@tanstack/react-router";
import posthog from "posthog-js";
import { type ComponentType, type ReactNode, useEffect, useLayoutEffect } from "react";
import { isPrivatePath, privacyOptions } from "./analytics-privacy";
import { useSession } from "./auth";
import { isDemo } from "./demo";
import { enableFeedback } from "./feedback";

const token = import.meta.env.VITE_PUBLIC_POSTHOG_PROJECT_TOKEN as string | undefined;
const host = import.meta.env.VITE_PUBLIC_POSTHOG_HOST as string | undefined;

/** The path Caddy forwards to PostHog in production (infra/scripts/gen-csp.sh). */
const RELAY_PATH = "/relay";

/** `us.i.posthog.com` (ingestion) -> `us.posthog.com` (the app, for links from the toolbar and surveys). */
export function uiHostFor(ingestHost: string): string {
  return ingestHost.replace(/^(https?:\/\/[a-z]+)\.i\.posthog\.com/i, "$1.posthog.com");
}

/**
 * Send an error the app caught itself (the router's per-route error boundary) to PostHog. Those never reach
 * `PostHogErrorBoundary` or the window error handler, so they would go unreported. No-op without PostHog.
 */
export function reportError(error: unknown): void {
  if (token && host && posthog.__loaded && !isPrivatePath(window.location.pathname))
    posthog.captureException(error);
}

/**
 * Follows the session: identify on sign-in by opaque account id only, reset on sign-out or a different user. Registers
 * the workspace's plan status, access level and the person's role on every event, so funnels and replays can be
 * filtered by trial vs paying.
 */
function Identity() {
  const posthog = usePostHog();
  const session = useSession().data;
  const cloud = session?.kind === "authenticated" ? session.cloud : undefined;
  const userId = cloud?.user.id;
  const workspace = cloud?.workspace;
  const planStatus = workspace?.access?.reason;
  const accessLevel = workspace?.access?.level;
  const role = workspace?.role;

  useEffect(() => {
    // An unresolved session must not clear the anonymous id during the first status request.
    if (!session) return;
    // The SDK can restore a signed-in identity across reloads and provider remounts.
    const previous: unknown = posthog.get_property("$user_id");
    if (previous && previous !== userId) posthog.reset();
    if (userId && previous !== userId) posthog.identify(userId);
  }, [posthog, session, userId]);

  useEffect(() => {
    if (!userId) return;
    posthog.register({
      ...(planStatus ? { plan_status: planStatus } : {}),
      ...(accessLevel ? { access_level: accessLevel } : {}),
      ...(role ? { workspace_role: role } : {}),
    });
  }, [posthog, userId, planStatus, accessLevel, role]);

  return null;
}

interface AnalyticsProps {
  children: ReactNode;
  fallback: ComponentType<{ error: Error; reset: () => void }>;
}

export function Analytics(props: AnalyticsProps) {
  if (!token || !host) return <>{props.children}</>;
  return <HostedAnalytics {...props} apiKey={token} ingestHost={host} />;
}

function HostedAnalytics({
  children,
  fallback: Fallback,
  apiKey,
  ingestHost,
}: AnalyticsProps & { apiKey: string; ingestHost: string }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const excluded = isPrivatePath(pathname) || isPrivatePath(window.location.pathname);

  // No SDK on a direct visit to a share or /try. On SPA navigation, stop the recorder in the
  // commit before mutation observers run. before_send also drops events while the SDK is paused.
  useLayoutEffect(() => {
    if (excluded) return;
    if (posthog.__loaded) {
      posthog.startSessionRecording();
    } else {
      posthog.init(apiKey, {
        ...privacyOptions,
        api_host: import.meta.env.DEV ? ingestHost : RELAY_PATH,
        ui_host: uiHostFor(ingestHost),
        defaults: "2026-01-30",
        person_profiles: "identified_only",
        persistence: "localStorage",
        // A fresh key avoids restoring prior unmasked snapshots, URLs or person properties.
        // An editable demo also has its own anonymous id, even after a visit to a signed-in plan.
        persistence_name: apiKey + (isDemo() ? "_masked_demo" : "_masked_app"),
        capture_pageview: "history_change",
        capture_pageleave: true,
        loaded: () => enableFeedback(posthog),
      });
    }
    return () => posthog.stopSessionRecording();
  }, [apiKey, ingestHost, excluded]);

  if (excluded) return <>{children}</>;
  const onError = ({ error, resetError }: PostHogErrorBoundaryFallbackProps) => (
    <Fallback error={error as Error} reset={() => resetError?.()} />
  );
  return (
    <PostHogProvider client={posthog}>
      {!isDemo() && <Identity />}
      <PostHogErrorBoundary fallback={onError}>{children}</PostHogErrorBoundary>
    </PostHogProvider>
  );
}
