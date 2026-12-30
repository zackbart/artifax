import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        plugins: [
          cloudflareTest(async () => ({
            main: "src/research/database.ts",
            miniflare: {
              compatibilityDate: "2026-12-01",
              compatibilityFlags: ["nodejs_compat"],
              d1Databases: ["DB", "BEFORE_SEARCH"],
              r2Buckets: ["FILES"],
              durableObjects: { RESEARCH: { className: "ResearchDatabase", useSQLite: true } },
              bindings: { MIGRATIONS: await readD1Migrations("migrations") },
            },
          })),
        ],
        test: {
          name: "worker",
          include: ["test/*.test.ts"],
          setupFiles: ["test/setup.ts"],
          deps: {
            optimizer: {
              ssr: {
                enabled: true,
                include: [
                  "@modelcontextprotocol/client",
                  "effect",
                  "effect/ai",
                  "effect/http",
                  "effect/http-api",
                  "effect/testing",
                  "fast-check",
                ],
                rolldownOptions: { external: ["node:assert"] },
              },
            },
          },
        },
      },
      { test: { name: "repo", environment: "node", include: ["tools/*.test.ts", "test/plain/*.test.ts"] } },
    ],
  },
});
