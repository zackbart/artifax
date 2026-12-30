import { createApp } from "./app.ts";
import { accessIdentity } from "./identity.ts";

export interface Env {
  readonly DB: D1Database;
  readonly FILES: R2Bucket;
  readonly ASSETS: Fetcher;
  readonly APP_ORIGIN: string;
  readonly CONTENT_ORIGIN: string;
  readonly CONTENT_LINK_KEY: string;
  readonly ACCESS_TEAM_DOMAIN: string;
  readonly ACCESS_AUD: string;
}

let app: ReturnType<typeof createApp> | undefined;

const appFor = (env: Env) =>
  (app ??= createApp({
    db: env.DB,
    files: env.FILES,
    assets: env.ASSETS,
    appOrigin: env.APP_ORIGIN,
    contentOrigin: env.CONTENT_ORIGIN,
    linkKey: env.CONTENT_LINK_KEY,
    identify: accessIdentity({ teamDomain: env.ACCESS_TEAM_DOMAIN, audience: env.ACCESS_AUD }),
  }));

export default {
  fetch: (request, env) => appFor(env).fetch(request),
  scheduled: async (_event, env) => {
    await appFor(env).sweep();
  },
} satisfies ExportedHandler<Env>;
