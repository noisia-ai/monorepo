import {checkStartup} from "../../infrastructure/db/runtime-environment.mjs";
import {readFileSync} from "node:fs";
import createNextIntlPlugin from "next-intl/plugin";

const BRAND_ID = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";

// The old Studio brand screens that have a home in the single app. The app
// names a brand by its slug, so `/go/brand/[id]` looks it up and finishes the
// trip. Keep in step with `src/lib/navigation/legacy-routes.ts`; a test
// compares the two.
export const LEGACY_STUDIO_BRAND_SCREENS = ["", "/data", "/data/mentions", "/data/governed-views", "/topics", "/reports", "/settings", "/brand-os"];

// These assets are read by name from the lock at request time.
const studyKit = JSON.parse(readFileSync(new URL("./src/lib/study-preview/kit.lock.json", import.meta.url), "utf8"));

/** @type {import('next').NextConfig} */
const nextConfig = {
  distDir: process.env.NODE_ENV === "development" ? ".next-dev" : ".next",
  // The PDF reader loads its own parser when the first PDF arrives. It is left as it is
  // in node_modules, on the server only, instead of being rebuilt into the bundle.
  serverExternalPackages: ["unpdf","playwright","playwright-core","pptxgenjs"],
  outputFileTracingIncludes: {
    "/brands/*/studies/online": [
      "./study-kit/motion/*",
      ...Object.keys(studyKit.files).map(file => "./study-kit/" + file),
      ...Object.keys(studyKit.fonts).map(file => "./public/fonts/" + file)
    ],
    "/ui/study/render": [
      ...Object.keys(studyKit.files).map(file => "./study-kit/" + file),
      ...Object.keys(studyKit.fonts).map(file => "./public/fonts/" + file)
    ],
    // Study art (the Noisia logo and backgrounds) is read from disk wherever a
    // slide renders on the server: pages, exports and agent tools.
    "/**": ["./public/study-art/*"]
  },
  async headers() {
    return ["/brands/:slug/studies/online", "/brands/:slug/studies/online/historias/:n", "/brands/:slug/studies/online/historias/:studyId/:n", "/ui/study-page", "/ui"].map(source => ({
      source, headers: [{key:"Content-Security-Policy", value:"img-src 'self' data:"}],
    }));
  },
  async rewrites() {
    // Redirects and file streams need their original handlers. Everything else
    // opened as a document has a safe landing, including POST-only URLs.
    const source = "/api/:path((?!auth/(?:login|logout|register|kinde_callback)/?$|public/(?:openapi[.]yaml/?$|v[12]/reports/)|data-os/signal/[^/]+/topic-discovery-review/exports/).*)";
    const destination = "/link-unavailable";
    return {
      beforeFiles: [
        { source, destination, has: [{ type: "header", key: "sec-fetch-mode", value: "navigate" }] },
        { source, destination, has: [{ type: "header", key: "sec-fetch-dest", value: "document|iframe" }] },
        { source, destination, has: [{ type: "header", key: "accept", value: ".*text/html.*" }],
          missing: [{ type: "header", key: "sec-fetch-mode" }] }
      ],
      afterFiles: [],
      fallback: []
    };
  },
  async redirects() {
    const formerPaths = {
      "/knowledge": "/listening",
      "/knowledge/topics": "/listening/topics",
      "/knowledge/mentions": "/listening/mentions",
      "/knowledge/setup": "/settings/topics",
      "/deliverables": "/studies",
      "/deliverables/manage": "/studies/manage",
      "/sources": "/sources/searches",
      "/sources/mentions": "/sources/processing",
      "/access": "/settings/people",
      "/settings": "/settings/operations",
      "/settings/brand-context": "/settings/profile"
    };
    const aliases = Object.entries(formerPaths).map(([from, to]) => ({
      source: `/brands/:slug${from}`,
      destination: `/brands/:slug${to}`,
      permanent: true
    }));
    return LEGACY_STUDIO_BRAND_SCREENS.map((rest) => ({
      source: `/studio/brands/:id(${BRAND_ID})${rest}`,
      destination: `/go/brand/:id${rest}`,
      permanent: false
    })).concat(aliases, [
      {source:"/studio/brands/new",destination:"/new/brand",permanent:true},
      ...["team","ui","settings","brands"].map(section=>({source:"/studio/"+section,destination:"/"+section,permanent:true})),
      {source:`/studio/brands/:id(${BRAND_ID})/:rest*`,destination:"/go/brand/:id",permanent:true},
      {source:"/studio/:rest*",destination:"/brands",permanent:true},
      {source:"/pulse/:rest*",destination:"/brands",permanent:true},
      {source:"/signal-v2/:outputId",destination:"/signal/:outputId",permanent:true},
      {source:"/signal/:outputId/deck",destination:"/signal/:outputId",permanent:true}
    ]);
  }
};

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const configured = withNextIntl(nextConfig);
export default function studioConfig(phase) {
  if (phase === "phase-production-server") checkStartup("studio",process.env);
  return configured;
}
