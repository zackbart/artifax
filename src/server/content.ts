import { Clock, Context, Effect, Layer } from "effect";
import { ENTRY_PATH } from "../artifacts/main-file.ts";
import { type Artifact, FileNotFound, MAX_FILE_BYTES } from "../artifacts/model.ts";
import { ArtifactStore } from "../artifacts/store.ts";
import { BRIDGE_PATH } from "../bridge/path.ts";
import { FRAME_SANDBOX } from "../frame.ts";
import { KINDS, mayBeMade } from "../kinds/index.ts";
import { OUTSIDE } from "../outside.ts";

const LINK_LIFETIME_MS = 12 * 60 * 60 * 1000;
const UPLOAD_LINK_LIFETIME_MS = 15 * 60 * 1000;
const UPLOADS = "upload";
const PUBLIC = "p";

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

const policy = (appOrigin: string) =>
  [
    "default-src 'self' data: blob:",
    `script-src 'self' data: blob: 'unsafe-inline' 'unsafe-eval' ${OUTSIDE.script.join(" ")}`,
    `style-src 'self' data: blob: 'unsafe-inline' ${OUTSIDE.style.join(" ")}`,
    `font-src 'self' data: blob: ${OUTSIDE.font.join(" ")}`,
    "form-action 'none'",
    "object-src 'none'",
    `frame-ancestors ${appOrigin}`,
    `sandbox ${FRAME_SANDBOX}`,
  ].join("; ");

const HTML = TYPES["html"];

type Insert = (content: string, options: { readonly html: true }) => unknown;

const BRIDGE = `<script src="${BRIDGE_PATH}"></script>`;

const withBridge = (page: Response) => {
  let isIn = false;
  const putBefore = (place: { readonly tagName: string; before: Insert; prepend: Insert }) => {
    if (isIn || place.tagName === "html") return;
    isIn = true;
    if (place.tagName === "head") place.prepend(BRIDGE, { html: true });
    else place.before(BRIDGE, { html: true });
  };
  return new HTMLRewriter()
    .on("*", { element: putBefore })
    .onDocument({
      end: (document) => {
        if (!isIn) document.append(BRIDGE, { html: true });
      },
    })
    .transform(page);
};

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
    publicLink(artifact: Pick<Artifact, "publicKey">): string | null;
    uploadLink(): Effect.Effect<string>;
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
  const grantBytes = (allows: string, expires: string) => new TextEncoder().encode(`${allows}:${expires}`);

  const grant = Effect.fnUntraced(function* (allows: string, lifetime: number) {
    const expires = String((yield* Clock.currentTimeMillis) + lifetime);
    const signature = yield* Effect.promise(() => crypto.subtle.sign("HMAC", key, grantBytes(allows, expires)));
    return `${options.contentOrigin}/${allows}/${expires}.${new Uint8Array(signature).toHex()}`;
  });

  const link = (artifactId: string) => grant(artifactId, LINK_LIFETIME_MS).pipe(Effect.map((address) => `${address}/`));

  const publicLink = ({ publicKey }: Pick<Artifact, "publicKey">) =>
    publicKey === null ? null : `${options.contentOrigin}/${PUBLIC}/${publicKey}/`;

  const uploadLink = () => grant(UPLOADS, UPLOAD_LINK_LIFETIME_MS);

  const isGranted = Effect.fnUntraced(function* (allows: string, proof: string) {
    const [, expires, signature] = /^(\d{1,16})\.([0-9a-f]{64})$/.exec(proof) ?? [];
    if (expires === undefined || signature === undefined) return false;
    if (Number(expires) <= (yield* Clock.currentTimeMillis)) return false;
    return yield* Effect.promise(() =>
      crypto.subtle.verify("HMAC", key, Uint8Array.fromHex(signature), grantBytes(allows, expires)),
    );
  });

  const receive = Effect.fn("Content.receive")(function* (request: Request) {
    if (request.method !== "PUT") return plain(405, "Send the file with PUT");
    const size = Number(request.headers.get("content-length") ?? Number.NaN);
    if (!Number.isInteger(size)) return plain(411, "Send the file with its Content-Length");
    if (size > MAX_FILE_BYTES) return plain(413, `A file can be at most ${MAX_FILE_BYTES} bytes`);
    const bytes = yield* Effect.promise(() => request.arrayBuffer());
    const { key: upload } = yield* store.upload(new Uint8Array(bytes)).pipe(Effect.orDie);
    return Response.json({ upload }, { headers: { "cache-control": "no-store" } });
  });

  const openMade = Effect.fnUntraced(function* (artifactId: string, path: string) {
    const artifact = yield* store.get(artifactId);
    const kind = KINDS[artifact.main];
    if (!kind.makes.includes(path)) return yield* new FileNotFound({ id: artifactId, path });
    const texts = yield* store.texts(artifactId, kind.sources(artifact.files.map((file) => file.path)));
    return { etag: `"made-${artifact.save}"`, body: kind.make({ artifact, texts }, path) as BodyInit };
  });

  const isHidden = Effect.fnUntraced(
    function* (artifactId: string, path: string) {
      const { main } = yield* store.get(artifactId);
      const texts = main === ENTRY_PATH ? new Map<string, string>() : yield* store.texts(artifactId, [main]);
      return KINDS[main].isHidden(path, texts.get(main) ?? "");
    },
    Effect.catchTag("ArtifactNotFound", () => Effect.succeed(false)),
    Effect.orDie,
  );

  const respond = Effect.fn("Content.respond")(function* (request: Request) {
    const { origin, pathname } = new URL(request.url);
    const [, allows = "", proof = "", ...segments] = pathname.split("/");
    if (allows === PUBLIC) {
      const publicId = yield* store.findPublic(proof).pipe(Effect.orDie);
      if (publicId === undefined) return plain(404, "This link doesn't work. It may have been turned off.");
      if (segments.length === 0) return Response.redirect(`${origin}${pathname}/`, 302);
      return yield* respondWith(request, publicId, segments, "anyone");
    }
    if (!(yield* isGranted(allows, proof))) return plain(403, "This link has expired. Get a new one.");
    if (allows === UPLOADS) return yield* receive(request);
    return yield* respondWith(request, allows, segments, "team");
  });

  const respondWith = Effect.fnUntraced(function* (
    request: Request,
    artifactId: string,
    segments: ReadonlyArray<string>,
    reader: "team" | "anyone",
  ) {
    if (request.method !== "GET" && request.method !== "HEAD") return plain(405, "Only GET is supported");

    const path = yield* Effect.try({
      try: () => decodeURIComponent(segments.join("/")) || ENTRY_PATH,
      catch: () => "malformed",
    }).pipe(Effect.option);
    if (path._tag === "None") return plain(400, "The address is malformed");

    if (reader === "anyone" && (yield* isHidden(artifactId, path.value))) {
      return plain(404, "This isn't shared on its own. Open the link you were given.");
    }

    const file = store
      .open(artifactId, path.value)
      .pipe(Effect.map(({ object }) => ({ etag: object.httpEtag, body: object.body as BodyInit })));
    const found = mayBeMade(path.value)
      ? file.pipe(Effect.catchTag("FileNotFound", () => openMade(artifactId, path.value)))
      : file;
    return yield* found.pipe(
      Effect.map(({ etag, body }) => {
        const type = typeOf(path.value);
        const headers = new Headers({
          "access-control-allow-origin": "*",
          "cache-control": "private, no-cache",
          "content-security-policy": policy(options.appOrigin),
          "content-type": type,
          etag,
          "referrer-policy": "no-referrer",
          "x-robots-tag": "noindex",
          "x-content-type-options": "nosniff",
        });
        if (request.headers.get("if-none-match") === etag) {
          return new Response(null, { status: 304, headers });
        }
        if (request.method === "HEAD") return new Response(null, { headers });
        const file = new Response(body, { headers });
        return type === HTML && reader === "team" ? withBridge(file) : file;
      }),
      Effect.catchTags({
        ArtifactNotFound: ({ message }) => Effect.succeed(plain(404, message)),
        FileNotFound: ({ message }) => Effect.succeed(plain(404, message)),
      }),
      Effect.orDie,
    );
  });

  return Content.of({ link, publicLink, uploadLink, respond });
});
