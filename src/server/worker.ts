import { WorkerEntrypoint } from "cloudflare:workers";
import type { Databases } from "../research/sweep.ts";
import { AGENT_PATH } from "./agent.ts";
import { createApp } from "./app.ts";
import { accessIdentity, type Identify, personOrAgentIdentity } from "./identity.ts";

export { ResearchDatabase } from "../research/database.ts";

export interface Env {
  readonly DB: D1Database;
  readonly FILES: R2Bucket;
  readonly RESEARCH: Databases;
  readonly ASSETS: Fetcher;
  readonly BROWSER: Fetcher;
  readonly APP_ORIGIN: string;
  readonly CONTENT_ORIGIN: string;
  readonly CONTENT_LINK_KEY: string;
  readonly ACCESS_TEAM_DOMAIN: string;
  readonly ACCESS_AUD: string;
  readonly CONNECTA_ACCESS_AUD: string;
  readonly HQ_ACCESS_AUD?: string;
}

let app: ReturnType<typeof createApp> | undefined;
let identifyConnecta: Identify | undefined;
let identifyHq: Identify | undefined;

const appFor = (env: Env) =>
  (app ??= createApp({
    db: env.DB,
    files: env.FILES,
    research: env.RESEARCH,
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
    identifyConnecta ??= personOrAgentIdentity({
      teamDomain: this.env.ACCESS_TEAM_DOMAIN,
      audience: this.env.CONNECTA_ACCESS_AUD,
    });
    const signIn = await identifyConnecta(request);
    return signIn.ok
      ? appFor(this.env).agent(request, signIn.author)
      : new Response("Sign in through Connecta", { status: signIn.status });
  }
}

export class HqApi extends WorkerEntrypoint<Env> {
  override async fetch(request: Request): Promise<Response> {
    identifyHq ??= personOrAgentIdentity({
      teamDomain: this.env.ACCESS_TEAM_DOMAIN,
      audience: [this.env.HQ_ACCESS_AUD ?? "", this.env.CONNECTA_ACCESS_AUD],
    });
    const signIn = await identifyHq(request);
    return signIn.ok
      ? appFor(this.env).hq(request, signIn.author)
      : new Response("Sign in first", { status: signIn.status });
  }
}

export default {
  fetch: (request, env) => appFor(env).fetch(request),
  scheduled: async (_event, env) => {
    const app = appFor(env);
    await Promise.all([app.sweep(), app.catchUpSearch()]);
  },
} satisfies ExportedHandler<Env>;
