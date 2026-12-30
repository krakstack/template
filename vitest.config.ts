import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

const env = loadEnv("test", import.meta.dirname, "TEST_DATABASE_URL");

export default defineConfig({
  resolve: {
    alias: {
      "@": new URL("./src", import.meta.url).pathname,
    },
  },
  test: {
    server: {
      deps: {
        inline: ["@krak-stack/auth", "@krak-stack/registry"],
      },
    },
    env: {
      TEST_DATABASE_URL: env.TEST_DATABASE_URL,
    },
    include: [
      "src/**/*.test.ts",
      "src/**/*.test.tsx",
      "tests/**/*.test.ts",
      "tests/**/*.test.tsx",
    ],
  },
});
