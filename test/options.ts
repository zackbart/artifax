import { env } from "cloudflare:workers";
import type { AppOptions } from "../src/server/app.ts";

export const APP = "https://pages.example.com";

export const options: AppOptions = {
  db: env.DB,
  files: env.FILES,
  research: env.RESEARCH,
  assets: { fetch: async () => new Response("") } as unknown as Fetcher,
  browser: { fetch: async () => new Response("Too many browsers", { status: 429 }) },
  appOrigin: APP,
  contentOrigin: "https://pages-content.example.net",
  linkKey: "test-key-test-key-test-key-test-key",
  identify: async () => ({ ok: true, author: "alice@example.com" }),
};
