import { createApp } from "../src/server/app.ts";
import type { Env } from "../src/server/worker.ts";

let app: ReturnType<typeof createApp> | undefined;

export default {
  fetch: (request, env) => {
    const { port } = new URL(request.url);
    app ??= createApp({
      db: env.DB,
      files: env.FILES,
      assets: env.ASSETS,
      appOrigin: `http://localhost:${port}`,
      contentOrigin: `http://127.0.0.1:${port}`,
      linkKey: "local-development-only-link-key-000",
      identify: async (incoming) => ({ email: incoming.headers.get("x-dev-user") ?? "dev@example.com" }),
    });
    return app.fetch(request);
  },
} satisfies ExportedHandler<Pick<Env, "DB" | "FILES" | "ASSETS">>;
