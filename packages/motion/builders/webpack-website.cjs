// The bridge to the website's compositions (src/website/registry.tsx). Their "./runtime" import is
// pointed at src/engine.ts, which exposes the same names on Remotion; "@/" is the website's src; and
// the two icon packages they use resolve from this package (the website's own node_modules may not be
// installed). Exact aliases only: putting this package's node_modules first for every import made
// Remotion load an older zod. Remotion already pins React.
// Used by builders/build-video.mjs, builders/website-assets.mjs and remotion.config.ts (Studio).
const { join, resolve } = require("node:path");
const { existsSync, realpathSync } = require("node:fs");

const PKG = resolve(__dirname, "..");
// The website's src. In the repo it sits two levels up; a copy of this package in a case folder sets
// NOISIA_REPO to the repo's root (the shell, or this package's .env) instead of rewriting paths with sed.
// Root.tsx and src/website/registry.tsx import it as "@/…", so this is the only place it is resolved.
// Resolved when the bridge runs, not when this file is required: website-assets.mjs requires it before
// it reads .env, and a NOISIA_REPO set only there was missed.
function repo() {
  return process.env.NOISIA_REPO ? resolve(process.env.NOISIA_REPO.replace(/^~/, process.env.HOME || "~")) : resolve(PKG, "..", "..");
}
function site() {
  const dir = join(repo(), "apps", "website-next", "src");
  if (!existsSync(dir)) {
    throw new Error(`webpack-website: no website at ${dir}. Set NOISIA_REPO to the repo root (the folder with apps/website-next).`);
  }
  return dir;
}
// The package folder itself (iconoir-react does not export ./package.json, so no require.resolve).
const own = (m) => realpathSync(join(PKG, "node_modules", m));

function websiteBridge(config) {
  const SITE = site();
  return {
    ...config,
    resolve: {
      ...config.resolve,
      alias: {
        ...(config.resolve && config.resolve.alias),
        [join(SITE, "motion", "runtime")]: join(PKG, "src", "engine.ts"),
        "@": SITE,
        // The kit's shared assets (assets/icons.json in src/brand/marks.tsx), from the same repo root.
        "@kit": join(repo(), "packages", "pitch-kit"),
        "iconoir-react": own("iconoir-react"),
        "simple-icons": own("simple-icons"),
      },
    },
  };
}

module.exports = { websiteBridge, site, repo };
