import { Clock, Context, Effect, Layer } from "effect";
import { ENTRY_PATH } from "../artifacts/model.ts";
import { ArtifactStore } from "../artifacts/store.ts";
import { FRAME_SANDBOX } from "../frame.ts";

const LINK_LIFETIME_MS = 12 * 60 * 60 * 1000;

const TYPES: Record<string, string> = {
  avif: "image/avif",
  css: "text/css; charset=utf-8",
  csv: "text/csv; charset=utf-8",
  gif: "image/gif",
  htm: "text/html; charset=utf-8",
  html: "text/html; charset=utf-8",
  ico: "image/x-icon",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  js: "text/javascript; charset=utf-8",
  json: "application/json; charset=utf-8",
  md: "text/markdown; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  mp3: "audio/mpeg",
  mp4: "video/mp4",
  otf: "font/otf",
  pdf: "application/pdf",
  png: "image/png",
  svg: "image/svg+xml",
  ttf: "font/ttf",
  txt: "text/plain; charset=utf-8",
  wasm: "application/wasm",
  webm: "video/webm",
  webp: "image/webp",
  woff: "font/woff",
  woff2: "font/woff2",
  xml: "application/xml; charset=utf-8",
};

const typeOf = (path: string) =>
  TYPES[path.slice(path.lastIndexOf(".") + 1).toLowerCase()] ?? "application/octet-stream";

const LIBRARY_HOSTS = ["https://cdnjs.cloudflare.com", "https://cdn.jsdelivr.net/npm/", "https://unpkg.com"].join(" ");
const SCRIPT_HOSTS = [
  "https://cdn.jsdelivr.net/pyodide/",
  "https://cdn.tailwindcss.com",
  "https://code.jquery.com",
  "https://cdn.plot.ly",
].join(" ");

const policy = (appOrigin: string) =>
  [
    "default-src 'self' data: blob:",
    `script-src 'self' data: blob: 'unsafe-inline' 'unsafe-eval' ${LIBRARY_HOSTS} ${SCRIPT_HOSTS}`,
    `style-src 'self' data: blob: 'unsafe-inline' ${LIBRARY_HOSTS} https://fonts.googleapis.com`,
    `font-src 'self' data: blob: ${LIBRARY_HOSTS} https://fonts.gstatic.com`,
    "form-action 'none'",
    "object-src 'none'",
    `frame-ancestors ${appOrigin}`,
    `sandbox ${FRAME_SANDBOX}`,
  ].join("; ");

const plain = (status: number, message: string) =>
  new Response(message, { status, headers: { "cache-control": "no-store", "content-type": "text/plain" } });

export interface ContentOptions {
  readonly appOrigin: string;
  readonly contentOrigin: string;
  readonly linkKey: string;
}

export class Content extends Context.Service<
  Content,
  {
    link(artifactId: string): Effect.Effect<string>;
    respond(request: Request): Effect.Effect<Response>;
  }
>()("artifax/server/Content") {
  static readonly layer = (options: ContentOptions) => Layer.effect(Content, make(options));
}

const make = Effect.fnUntraced(function* (options: ContentOptions) {
  const store = yield* ArtifactStore;
  const key = yield* Effect.promise(() =>
    crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(options.linkKey),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign", "verify"],
    ),
  );
  const grantBytes = (artifactId: string, expires: string) => new TextEncoder().encode(`${artifactId}:${expires}`);

  const link = Effect.fn("Content.link")(function* (artifactId: string) {
    const expires = String((yield* Clock.currentTimeMillis) + LINK_LIFETIME_MS);
    const signature = yield* Effect.promise(() => crypto.subtle.sign("HMAC", key, grantBytes(artifactId, expires)));
    const grant = `${expires}.${new Uint8Array(signature).toHex()}`;
    return `${options.contentOrigin}/${artifactId}/${grant}/`;
  });

  const isGranted = Effect.fnUntraced(function* (artifactId: string, grant: string) {
    const [, expires, signature] = /^(\d{1,16})\.([0-9a-f]{64})$/.exec(grant) ?? [];
    if (expires === undefined || signature === undefined) return false;
    if (Number(expires) <= (yield* Clock.currentTimeMillis)) return false;
    return yield* Effect.promise(() =>
      crypto.subtle.verify("HMAC", key, Uint8Array.fromHex(signature), grantBytes(artifactId, expires)),
    );
  });

  const respond = Effect.fn("Content.respond")(function* (request: Request) {
    if (request.method !== "GET" && request.method !== "HEAD") return plain(405, "Only GET is supported");
    const [, artifactId = "", grant = "", ...segments] = new URL(request.url).pathname.split("/");
    if (!(yield* isGranted(artifactId, grant))) return plain(403, "This link has expired. Reload the page.");

    const path = yield* Effect.try({
      try: () => decodeURIComponent(segments.join("/")) || ENTRY_PATH,
      catch: () => "malformed",
    }).pipe(Effect.option);
    if (path._tag === "None") return plain(400, "The address is malformed");

    return yield* store.open(artifactId, path.value).pipe(
      Effect.map(({ object }) => {
        const headers = new Headers({
          "access-control-allow-origin": "*",
          "cache-control": "private, no-cache",
          "content-security-policy": policy(options.appOrigin),
          "content-type": typeOf(path.value),
          "etag": object.httpEtag,
          "referrer-policy": "no-referrer",
          "x-content-type-options": "nosniff",
        });
        if (request.headers.get("if-none-match") === object.httpEtag) {
          return new Response(null, { status: 304, headers });
        }
        return new Response(request.method === "HEAD" ? null : object.body, { headers });
      }),
      Effect.catchTag("FileNotFound", () => Effect.succeed(plain(404, `There is no ${path.value} in this artifact`))),
      Effect.orDie,
    );
  });

  return Content.of({ link, respond });
});
