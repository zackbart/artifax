import { Context, Effect, Layer, ManagedRuntime } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { Api, Viewer } from "../api.ts";
import { ArtifactStore } from "../artifacts/store.ts";
import { sweepExpiredFiles } from "../artifacts/sweep.ts";
import { BRIDGE_PATH } from "../bridge/path.ts";
import { CommentStore } from "../comments/store.ts";
import { PUT_IN_PAGES } from "../kinds/index.ts";
import { ResearchFiles } from "../research/store.ts";
import { type Databases, eraseDeletedDatabases } from "../research/sweep.ts";
import { SearchStore } from "../search/store.ts";
import { agentLayer } from "./agent.ts";
import type { Browser } from "./camera.ts";
import { Content } from "./content.ts";
import { artifactsLayer, signedInLayer } from "./handlers.ts";
import { Hq } from "./hq.ts";
import type { Identify } from "./identity.ts";
import { Removal } from "./removal.ts";
import { Research } from "./research.ts";
import { Search } from "./search.ts";
import { cachedAs } from "./types.ts";

export interface AppOptions {
  readonly db: D1Database;
  readonly files: R2Bucket;
  readonly research: Databases;
  readonly assets: Fetcher;
  readonly browser: Browser;
  readonly appOrigin: string;
  readonly contentOrigin: string;
  readonly linkKey: string;
  readonly identify: Identify;
}

const shellPolicy = (contentOrigin: string) =>
  [
    "default-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    `frame-src ${contentOrigin}`,
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "object-src 'none'",
  ].join("; ");

const withHeaders = (response: Response, headers: Record<string, string>) => {
  const guarded = new Response(response.body, response);
  for (const [name, value] of Object.entries(headers)) guarded.headers.set(name, value);
  return guarded;
};

const NEVER_A_PAGE = {
  "cache-control": "no-store",
  "content-security-policy": "default-src 'none'; frame-ancestors 'none'; sandbox",
  "x-content-type-options": "nosniff",
};

export const createApp = (options: AppOptions) => {
  if (new URL(options.appOrigin).host === new URL(options.contentOrigin).host) {
    throw new Error("Pages must be served from a different domain than the app");
  }
  if (options.linkKey.length < 32) throw new Error("The link key must be at least 32 characters");

  const store = Layer.mergeAll(
    ArtifactStore.layer(options.db, options.files),
    CommentStore.layer(options.db),
    SearchStore.layer(options.db),
    ResearchFiles.layer(options.db, options.files),
  );
  const eraseDeleted = eraseDeletedDatabases(options.db, options.research);
  const services = Hq.layer(options).pipe(
    Layer.provideMerge(Layer.merge(Content.layer(options), Search.layer)),
    Layer.provideMerge(Research.layer(options.research)),
    Layer.provideMerge(Removal.layer(eraseDeleted)),
    Layer.provideMerge(store),
  );
  const runtime = ManagedRuntime.make(services);
  const api = HttpRouter.toWebHandler(
    HttpApiBuilder.layer(Api).pipe(
      Layer.provide(artifactsLayer),
      Layer.provide(signedInLayer(options)),
      Layer.provide(services),
      Layer.provide(HttpServer.layerServices),
    ),
  );
  const agent = HttpRouter.toWebHandler(
    agentLayer(options).pipe(Layer.provide(services), Layer.provide(HttpServer.layerServices)),
  );
  const contentHost = new URL(options.contentOrigin).host;
  const appHost = new URL(options.appOrigin).host;

  return {
    fetch: async (request: Request): Promise<Response> => {
      const { host, pathname } = new URL(request.url);
      if (host === contentHost && (pathname === BRIDGE_PATH || PUT_IN_PAGES.includes(pathname))) {
        return withHeaders(await options.assets.fetch(request), {
          "access-control-allow-origin": "*",
          "cache-control": "no-cache",
          "x-content-type-options": "nosniff",
        });
      }
      if (host === contentHost) {
        return runtime.runPromise(Content.pipe(Effect.flatMap((content) => content.respond(request))));
      }
      if (host !== appHost) return new Response("Not found", { status: 404 });
      if (pathname.startsWith("/api/")) return withHeaders(await api.handler(request), NEVER_A_PAGE);
      const asset = await options.assets.fetch(request);
      return withHeaders(asset, {
        "cache-control": cachedAs(asset.headers.get("cache-control") ?? "no-cache", asset.headers.get("content-type")),
        "content-security-policy": shellPolicy(options.contentOrigin),
        "referrer-policy": "same-origin",
        "x-content-type-options": "nosniff",
      });
    },
    agent: (request: Request, author: string) =>
      agent.handler(request, Context.make(Viewer, { author, throughAgent: true })),
    hq: async (request: Request, author: string): Promise<Response> =>
      withHeaders(await runtime.runPromise(Hq.pipe(Effect.flatMap((hq) => hq.respond(request, author)))), NEVER_A_PAGE),
    sweep: async () => {
      await runtime.runPromise(eraseDeleted);
      return runtime.runPromise(sweepExpiredFiles(options.db, options.files));
    },
    catchUpSearch: () => runtime.runPromise(Search.pipe(Effect.flatMap((search) => search.catchUp()))),
  };
};
