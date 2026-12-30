import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test as base, expect, type Page } from "@playwright/test";
import { agentFor } from "./agent.ts";
import { start, stop } from "./instance.ts";

type Agent = ReturnType<typeof agentFor>;

interface Journey {
  readonly agent: Agent;
  readonly agentNamed: (author: string) => Agent;
  readonly proof: (name: string) => Promise<void>;
  readonly appErrors: Array<string>;
}

export const pageContent = (page: Page) => page.locator("iframe").contentFrame();

export const test = base.extend<Journey, { readonly url: string }>({
  url: [
    async ({}, use) => {
      const directory = await mkdtemp(join(tmpdir(), "artifax-verify-"));
      const instance = await start(directory);
      await use(instance.url);
      stop(instance);
      await rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    },
    { scope: "worker", timeout: 60_000 },
  ],
  baseURL: ({ url }, use) => use(url),
  agent: ({ url }, use) => use(agentFor({ url })),
  agentNamed: ({ url }, use) => use((author) => agentFor({ url, headers: { "x-dev-user": author } })),
  appErrors: [
    async ({ page, url }, use) => {
      const errors: Array<string> = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => {
        if (message.type() === "error" && message.location().url.startsWith(url)) errors.push(message.text());
      });
      await use(errors);
      expect(errors, "the app logged errors").toEqual([]);
    },
    { auto: true },
  ],
  proof: async ({ page }, use, info) => {
    let count = 0;
    await use(async (name) => {
      count += 1;
      const journey = info.titlePath.slice(1).join(" ").replaceAll(/\W+/g, "-").toLowerCase();
      const path = `.verify/proof/${journey}/${count}-${name.replaceAll(/\W+/g, "-")}.png`;
      await page.screenshot({ path });
      console.log(path);
    });
  },
});

export { expect };
