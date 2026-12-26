import { glob, rm } from "node:fs/promises";
import path from "node:path";
import type { Config } from "@react-router/dev/config";
import { sentryOnBuildEnd } from "@sentry/react-router/vite";

type BuildEnd = NonNullable<Config["buildEnd"]>;

/**
 * Runs once both halves of the build have finished, which is the only point at which the
 * client and server source maps both exist.
 *
 * Two jobs, in this order:
 *
 * 1. Hand the maps to Sentry. `sentryOnBuildEnd` reads its settings from the
 *    `sentryReactRouter` plugin in `vite.config.ts`, and uploads nothing unless
 *    `SENTRY_AUTH_TOKEN` is set — so a plain local build is unaffected. It looks for the
 *    maps in React Router's `buildDirectory`, but the Cloudflare Vite plugin writes the
 *    build as Build Output under `.cloudflare/output/` instead, so it is pointed at the
 *    directory the two halves actually landed in.
 *
 * 2. Delete every browser source map. The client output directory is served verbatim as
 *    the site's static assets, so a `.map` left there is a public copy of the source. This
 *    is done here rather than left to Sentry so that it does not depend on the upload
 *    having run or succeeded. The worker's maps are deliberately kept: that directory is
 *    never served to anyone, and `cf deploy` uploads the maps it finds there to Cloudflare
 *    so the Workers dashboard's own stack traces are un-minified too.
 */
const buildEnd: BuildEnd = async (args) => {
  const { root, environments } = args.viteConfig;
  const clientDirectory = path.resolve(root, environments.client.build.outDir);
  const serverDirectory = path.resolve(root, environments.ssr.build.outDir);

  try {
    await sentryOnBuildEnd({
      ...args,
      reactRouterConfig: {
        ...args.reactRouterConfig,
        buildDirectory: commonDirectory(clientDirectory, serverDirectory),
      },
    });
  } finally {
    for await (const map of glob("**/*.map", { cwd: clientDirectory })) {
      await rm(path.join(clientDirectory, map), { force: true });
    }
  }
};

/** The deepest directory that contains both paths. */
const commonDirectory = (first: string, second: string) => {
  const firstParts = first.split(path.sep);
  const secondParts = second.split(path.sep);
  const shared: string[] = [];
  for (const [index, part] of firstParts.entries()) {
    if (secondParts[index] !== part) break;
    shared.push(part);
  }
  return shared.join(path.sep) || path.sep;
};

export default {
  // Config options...
  // Server-side render by default, to enable SPA mode set this to `false`
  ssr: true,
  // return a list of URLs to prerender at build time
  /*async prerender() {
    return ["/", "/about", "/contact"];
  },*/

  buildEnd,
} satisfies Config;
