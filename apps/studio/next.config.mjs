import createNextIntlPlugin from "next-intl/plugin";

const BRAND_ID = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";

// The old Studio brand screens that have a home in the single app. The app
// names a brand by its slug, so `/go/brand/[id]` looks it up and finishes the
// trip. Keep in step with `src/lib/navigation/legacy-routes.ts`; a test
// compares the two.
export const LEGACY_STUDIO_BRAND_SCREENS = ["", "/data", "/data/mentions", "/topics", "/reports", "/settings", "/brand-os"];

/** @type {import('next').NextConfig} */
const nextConfig = {
  distDir: process.env.NODE_ENV === "development" ? ".next-dev" : ".next",
  // The PDF reader loads its own parser when the first PDF arrives. It is left as it is
  // in node_modules, on the server only, instead of being rebuilt into the bundle.
  serverExternalPackages: ["unpdf"],
  async redirects() {
    return LEGACY_STUDIO_BRAND_SCREENS.map((rest) => ({
      source: `/studio/brands/:id(${BRAND_ID})${rest}`,
      destination: `/go/brand/:id${rest}`,
      permanent: false
    }));
  }
};

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

export default withNextIntl(nextConfig);
