import { defineConfig, loadEnv } from "vite";
import { paraglideVitePlugin } from "@inlang/paraglide-js";

import tailwindcss from "@tailwindcss/vite";
import { plugin as effectUi } from "effect/ui/html/HtmlServerVite";

export default defineConfig(({ mode }) => {
  const { PORT, VITE_SITE_URL } = loadEnv(mode, import.meta.dirname, [
    "PORT",
    "VITE_SITE_URL",
  ]);
  return {
    resolve: {
      alias: {
        "@": `${import.meta.dirname}/src`,
      },
      dedupe: ["effect", "@inlang/paraglide-js"],
      tsconfigPaths: true,
    },
    build: { outDir: "dist/client" },
    optimizeDeps: {
      exclude: ["@krak-stack/auth", "@krak-stack/registry"],
      include: ["effect", "effect/ui", "effect/ui/html", "effect/ui/kit"],
    },
    ssr: { noExternal: ["@krak-stack/auth", "@krak-stack/registry"] },
    server: {
      port: Number(PORT) || 3000,
      allowedHosts: VITE_SITE_URL ? [new URL(VITE_SITE_URL).hostname] : [],
    },
    plugins: [
      paraglideVitePlugin({
        project: "./project.inlang",
        outdir: "./src/paraglide",
        strategy: ["url", "cookie", "preferredLanguage", "baseLocale"],
        cookieName: "locale",
        urlPatterns: [
          {
            pattern: "/:path(.*)?",
            localized: [
              ["en", "/en/:path(.*)?"],
              ["fr", "/fr/:path(.*)?"],
            ],
          },
        ],
        routeStrategies: [{ match: "/api/:path(.*)?", exclude: true }],
      }),
      tailwindcss(),
      effectUi({ entry: "/src/server.ts", serverOutDir: "dist/server" }),
    ],
  };
});
