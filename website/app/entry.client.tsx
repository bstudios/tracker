/**
 * By default, Remix will handle hydrating your app on the client for you.
 * You are free to delete this file if you'd like to, but if you ever want it revealed again, you can run `npx remix reveal` ✨
 * For more information, see https://remix.run/file-conventions/entry.client
 */

import * as Sentry from "@sentry/react-router";
import { startTransition, StrictMode } from "react";
import { hydrateRoot } from "react-dom/client";
import { isRouteErrorResponse } from "react-router";
import { HydratedRouter } from "react-router/dom";
import {
  SENTRY_DATA_COLLECTION,
  SENTRY_DSN,
  SENTRY_ENABLED,
  SENTRY_RELEASE,
  SENTRY_TRACES_SAMPLE_RATE,
} from "~/utils/sentry";

Sentry.init({
  dsn: SENTRY_DSN,
  enabled: SENTRY_ENABLED,
  release: SENTRY_RELEASE,
  environment: SENTRY_ENABLED ? "production" : "development",
  tracesSampleRate: SENTRY_TRACES_SAMPLE_RATE,
  // Only logs the page sends deliberately, via `Sentry.logger.*`, are captured. Unlike the
  // worker, the browser console is not piped in (there is no `consoleLoggingIntegration`
  // here): it also carries React's development warnings and whatever Leaflet has to say
  // about a tile that did not load, none of which is worth a log line.
  integrations: [Sentry.reactRouterTracingIntegration()],
  // The login form posts the viewing password and the session cookie is what it buys, so
  // neither is worth sending. Session Replay is left off for the same reason.
  dataCollection: SENTRY_DATA_COLLECTION,
});

/**
 * Forwards route errors to Sentry, except 4xx responses a loader or middleware threw on
 * purpose — an expired Cloudflare Access session on `/admin` is a 401, which is the
 * expected outcome rather than a bug, and the error boundary already shows it.
 */
const onError: typeof Sentry.sentryOnError = (error, errorInfo) => {
  if (
    isRouteErrorResponse(error) &&
    error.status >= 400 &&
    error.status < 500
  ) {
    return;
  }
  Sentry.sentryOnError(error, errorInfo);
};

startTransition(() => {
  hydrateRoot(
    document,
    <StrictMode>
      <HydratedRouter
        // Wraps navigations, fetches and route loaders so a client-side navigation shows up
        // as a trace named after the route rather than one flat pageload.
        instrumentations={[
          // `onError` below already reports everything this would, and with the React
          // component stack attached, so letting both capture would file each error twice.
          Sentry.createSentryClientInstrumentation({ captureErrors: false }),
        ]}
        onError={onError}
      />
    </StrictMode>,
  );
});
