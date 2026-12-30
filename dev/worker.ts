import { createApp } from "../src/server/app.ts";
import type { Env } from "../src/server/worker.ts";

let app: ReturnType<typeof createApp> | undefined;

export default {
  fetch: (request, env) => {
    app ??= createApp({
      db: env.DB,
      files: env.FILES,
      assets: env.ASSETS,
      appOrigin: "http://localhost:8790",
      contentOrigin: "http://127.0.0.1:8790",
      linkKey: "local-development-only-link-key-000",
      identify: async () => ({ email: "dev@example.com" }),
    });
    return app.fetch(request);
  },
} satisfies ExportedHandler<Pick<Env, "DB" | "FILES" | "ASSETS">>;
