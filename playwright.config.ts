import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "verify/journeys",
  outputDir: ".verify/failures",
  fullyParallel: true,
  forbidOnly: true,
  retries: 0,
  workers: 4,
  timeout: 20_000,
  expect: { timeout: 8_000 },
  reporter: "list",
  use: { trace: "retain-on-failure", viewport: { width: 1280, height: 800 } },
});
