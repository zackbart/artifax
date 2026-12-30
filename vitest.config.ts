import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      miniflare: {
        compatibilityDate: "2026-12-01",
        compatibilityFlags: ["nodejs_compat"],
        d1Databases: ["DB"],
        r2Buckets: ["FILES"],
        bindings: { MIGRATIONS: await readD1Migrations("migrations") },
      },
    })),
  ],
  test: {
    deps: { optimizer: { ssr: { enabled: true, include: ["effect", "effect/http", "effect/http-api", "effect/testing"], rolldownOptions: { external: ["node:assert"] } } } },
    include: ["test/**/*.test.ts"], setupFiles: ["test/setup.ts"],
  },
});
