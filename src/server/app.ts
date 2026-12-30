import { Effect, Layer, ManagedRuntime } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { Api } from "../api.ts";
import { ArtifactStore } from "../artifacts/store.ts";
import { Content } from "./content.ts";
import { artifactsLayer, signedInLayer } from "./handlers.ts";
import type { Identify } from "./identity.ts";

export interface AppOptions {
  readonly db: D1Database;
  readonly files: R2Bucket;
  readonly assets: Fetcher;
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

export const createApp = (options: AppOptions) => {
  if (new URL(options.appOrigin).host === new URL(options.contentOrigin).host) {
    throw new Error("Pages must be served from a different domain than the app");
  }
  if (options.linkKey.length < 32) throw new Error("The link key must be at least 32 characters");

  const store = ArtifactStore.layer(options.db, options.files);
  const services = Content.layer(options).pipe(Layer.provideMerge(store));
  const runtime = ManagedRuntime.make(services);
  const api = HttpRouter.toWebHandler(
    HttpApiBuilder.layer(Api).pipe(
      Layer.provide(artifactsLayer),
      Layer.provide(signedInLayer(options)),
      Layer.provide(services),
      Layer.provide(HttpServer.layerServices),
    ),
  );
  const contentHost = new URL(options.contentOrigin).host;
  const appHost = new URL(options.appOrigin).host;

  return {
    fetch: async (request: Request): Promise<Response> => {
      const { host, pathname } = new URL(request.url);
      if (host === contentHost) {
        return runtime.runPromise(Content.pipe(Effect.flatMap((content) => content.respond(request))));
      }
      if (host !== appHost) return new Response("Not found", { status: 404 });
      if (pathname.startsWith("/api/")) return api.handler(request);
      const asset = await options.assets.fetch(request);
      const shell = new Response(asset.body, asset);
      shell.headers.set("content-security-policy", shellPolicy(options.contentOrigin));
      shell.headers.set("referrer-policy", "same-origin");
      shell.headers.set("x-content-type-options", "nosniff");
      return shell;
    },
    sweep: () => runtime.runPromise(ArtifactStore.pipe(Effect.flatMap((service) => service.sweep()))),
  };
};
