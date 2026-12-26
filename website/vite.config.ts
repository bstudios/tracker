import { cloudflare } from "@cloudflare/vite-plugin";
import { reactRouter } from "@react-router/dev/vite";
import { sentryReactRouter } from "@sentry/react-router/vite";
import { defineConfig } from "vite";

/**
 * Source maps are only built when there is somewhere to send them.
 *
 * Uploading to Sentry needs credentials that only the deploy has, so the presence of
 * `SENTRY_AUTH_TOKEN` is what switches the whole thing on rather than a separate flag —
 * a plain local `npm run build` then behaves exactly as it did before.
 *
 * This gates map *generation*, not just upload. The client half of the build is served
 * verbatim as the site's static assets, so a `.map` left behind there is a public copy of
 * the source. `buildEnd` in `react-router.config.ts` deletes the browser maps after every
 * build as well, but not generating them at all is the stronger guarantee.
 */
const uploadSourceMapsToSentry = Boolean(process.env.SENTRY_AUTH_TOKEN);

/**
 * The name the uploaded maps are filed under, which has to be the same string the running
 * worker reports as its release or the Sentry releases page lists builds with no events
 * beside events with no build. It is the commit SHA: Workers Builds provides that as
 * `WORKERS_CI_COMMIT_SHA` on every build, and `SENTRY_RELEASE` overrides it for a build
 * run anywhere else.
 *
 * Note that stack traces resolve either way — the plugin stamps a debug id into every
 * bundle and its map, and Sentry matches on that rather than on the release.
 */
const sentryRelease =
  process.env.SENTRY_RELEASE || process.env.WORKERS_CI_COMMIT_SHA;

export const sentryBuildOptions = {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  telemetry: false,
  release: { name: sentryRelease },
  sourcemaps: {
    upload: uploadSourceMapsToSentry,
    injectDebugIds: uploadSourceMapsToSentry,
    // Sentry is told to delete nothing. The browser maps are removed by `buildEnd` in
    // `react-router.config.ts`, which does it whether or not the upload ran; the worker's
    // maps have to survive so that `cf deploy` can upload them to Cloudflare as well and
    // un-minify the Workers dashboard's own stack traces.
    delete: false,
  },
};

export default defineConfig((config) => ({
  build: {
    // "hidden" emits the maps without a `sourceMappingURL` comment pointing at them, so
    // the browser never goes looking for a file that is about to be deleted.
    sourcemap: uploadSourceMapsToSentry ? ("hidden" as const) : false,
  },
  // Resolves the `~/*` aliases declared in `tsconfig.cloudflare.json`.
  resolve: { tsconfigPaths: true },
  environments: {
    ssr: {
      optimizeDeps: {
        // The Sentry plugin injects an import of this into the server entry, which Vite
        // only discovers on the first request. It then re-bundles the worker's
        // dependencies mid-render and that request fails with two copies of React.
        include: ["@sentry/react-router"],
      },
    },
  },
  define: {
    // The worker cannot read the build environment at runtime, so the release name is
    // baked in here for `app/utils/sentry.server.ts` to report.
    "import.meta.env.VITE_SENTRY_RELEASE": JSON.stringify(sentryRelease ?? ""),
  },
  plugins: [
    cloudflare({
      viteEnvironment: { name: "ssr" },
    }),
    reactRouter(),
    sentryReactRouter(sentryBuildOptions, config),
  ],
}));
