import { WorkerEntrypoint } from "cloudflare:workers";
import { AGENT_PATH } from "./agent.ts";
import { createApp } from "./app.ts";
import { accessIdentity, connectaIdentity, type Identify } from "./identity.ts";

export interface Env {
  readonly DB: D1Database;
  readonly FILES: R2Bucket;
  readonly ASSETS: Fetcher;
  readonly BROWSER: Fetcher;
  readonly APP_ORIGIN: string;
  readonly CONTENT_ORIGIN: string;
  readonly CONTENT_LINK_KEY: string;
  readonly ACCESS_TEAM_DOMAIN: string;
  readonly ACCESS_AUD: string;
  readonly CONNECTA_ACCESS_AUD: string;
}

let app: ReturnType<typeof createApp> | undefined;
let identifyCaller: Identify | undefined;

const appFor = (env: Env) =>
  (app ??= createApp({
    db: env.DB,
    files: env.FILES,
    assets: env.ASSETS,
    browser: env.BROWSER,
    appOrigin: env.APP_ORIGIN,
    contentOrigin: env.CONTENT_ORIGIN,
    linkKey: env.CONTENT_LINK_KEY,
    identify: accessIdentity({ teamDomain: env.ACCESS_TEAM_DOMAIN, audience: env.ACCESS_AUD }),
  }));

export class ConnectaApi extends WorkerEntrypoint<Env> {
  override async fetch(request: Request): Promise<Response> {
    if (new URL(request.url).pathname !== AGENT_PATH) return new Response("Not found", { status: 404 });
    identifyCaller ??= connectaIdentity({
      teamDomain: this.env.ACCESS_TEAM_DOMAIN,
      audience: this.env.CONNECTA_ACCESS_AUD,
    });
    const signIn = await identifyCaller(request);
    return signIn.ok
      ? appFor(this.env).agent(request, signIn.author)
      : new Response("Sign in through Connecta", { status: signIn.status });
  }
}

export default {
  fetch: (request, env) => appFor(env).fetch(request),
  scheduled: async (_event, env) => {
    await appFor(env).sweep();
  },
} satisfies ExportedHandler<Env>;
