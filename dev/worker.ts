import { AGENT_PATH } from "../src/server/agent.ts";
import { createApp } from "../src/server/app.ts";
import type { Env } from "../src/server/worker.ts";

export { ResearchDatabase } from "../src/research/database.ts";

const devUser = (request: Request) => request.headers.get("x-dev-user") ?? "dev@example.com";

let app: ReturnType<typeof createApp> | undefined;

export default {
  fetch: (request, env) => {
    const { hostname, pathname, port } = new URL(request.url);
    app ??= createApp({
      db: env.DB,
      files: env.FILES,
      research: env.RESEARCH,
      assets: env.ASSETS,
      browser: env.BROWSER,
      appOrigin: `http://localhost:${port}`,
      contentOrigin: `http://127.0.0.1:${port}`,
      linkKey: "local-development-only-link-key-000",
      identify: async (incoming) => ({ ok: true, author: devUser(incoming) }),
    });
    const isAgent = hostname === "localhost" && pathname === AGENT_PATH;
    return isAgent ? app.agent(request, devUser(request)) : app.fetch(request);
  },
} satisfies ExportedHandler<Pick<Env, "DB" | "FILES" | "RESEARCH" | "ASSETS" | "BROWSER">>;
