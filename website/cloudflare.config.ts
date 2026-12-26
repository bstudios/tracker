import { bindings, defineConfig, exports } from "cf/config";

/**
 * The D1 database every environment talks to. Exported because `cf d1 migrations` takes
 * the database ID as an argument rather than reading it from a binding, so the
 * `db:migrate*` scripts in `package.json` repeat this value — keep the two in step.
 */
export const D1_DATABASE_ID = "3dfa76f7-8cc4-435e-8975-dc8b112f1b8f";

export default defineConfig({
  accountId: "b02c7bb80b108e24cb7cd05f60e25dbd",
  worker: {
    name: "tracker",
    compatibilityDate: "2026-06-23",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "./workers/app.ts",
    workersDev: false,
    previewUrls: false,
    // `destinations` are the OpenTelemetry exporters configured on this account under
    // Workers & Pages -> Observability -> Destinations. They are Cloudflare-side config, not
    // repository config: the OTLP endpoint and the `x-sentry-auth` header live in the
    // dashboard, and these names are all that ties a Worker to them. See the Readme for the
    // endpoints and header to set if they ever need recreating.
    //
    // This export is separate from, and additional to, the Sentry SDK wired into
    // `workers/app.ts`. The SDK reports what the application knows about — which route
    // matched, which D1 query ran, which error was thrown — while this exports what the
    // Workers runtime itself records about every invocation, including the ones that never
    // reach application code. Both land in the same Sentry project.
    observability: {
      logs: {
        enabled: true,
        headSamplingRate: 1,
        persist: true,
        invocationLogs: true,
        destinations: ["sentry-logs-project-tracker"],
      },
      traces: {
        enabled: true,
        headSamplingRate: 1,
        persist: true,
        destinations: ["sentry-traces-project-tracker"],
      },
    },
    assets: {
      runWorkerFirst: false,
    },
    domains: ["tracker.bithell.studio"],
    env: {
      CLOUDFLARE_ACCESS_POLICY_AUD: bindings.text(
        "3bf1c92ea8fe760b6ad94c57b40dcc84dbef8652050e52103d360517ca474372",
      ),
      CLOUDFLARE_ACCESS_TEAM_DOMAIN: bindings.text(
        "bstudios.cloudflareaccess.com",
      ),
      // Absolute origin the logbook workflow points Browser Rendering at.
      PUBLIC_BASE_URL: bindings.text("https://tracker.bithell.studio"),
      EMAIL_FROM: bindings.text("logbook@bithell.studio"),
      // Signs the `/print/logbook/...` URLs the PDFs are rendered from. A secret, so its
      // value lives on the Worker (and in `.dev.vars` locally) and never in this file; a
      // deploy is refused until it has been set. See the Readme.
      PDF_SIGNING_SECRET: bindings.secret(),
      DB: bindings.d1({
        name: "tracker-prod",
        id: D1_DATABASE_ID,
      }),
      // Rendered logbook PDFs for finished days, so a day is only ever rendered once.
      R2_BUCKET: bindings.r2({
        name: "tracker",
      }),
      // Cloudflare Email Service, used to send that PDF as an attachment.
      EMAIL: bindings.sendEmail({}),
      DAILY_LOGBOOK_EMAIL: bindings.workflow({
        name: "daily-logbook-email",
        worker: "tracker",
        exportName: "DailyLogbookEmailWorkflow",
      }),
      // Renders the signed /print/logbook page to a PDF. There is no local simulator, so
      // `npm run dev` proxies to the real service.
      BROWSER: bindings.browser({
        dev: {
          remote: true,
        },
      }),
      CF_VERSION_METADATA: bindings.versionMetadata(),
      TRACKER_PASSWORD_LOGIN_RATE_LIMITER: bindings.rateLimit({
        namespace: "1001",
        simple: {
          limit: 10,
          period: 60,
        },
      }),
    },
    exports: {
      DailyLogbookEmailWorkflow: exports.workflow({
        name: "daily-logbook-email",
        // 00:05 UTC, sending the UTC day that has just ended — the same day boundary as
        // events.date_string and every page in the app.
        schedules: ["5 0 * * *"],
      }),
    },
  },
});
