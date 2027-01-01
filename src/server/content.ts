import { Clock, Context, Effect, Layer } from "effect";
import { BRAND_PATH, ENTRY_PATH } from "../artifacts/main-file.ts";
import { type Artifact, BRAND_FOLDER, DATA_FOLDER } from "../artifacts/model.ts";
import { ArtifactStore } from "../artifacts/store.ts";
import { textsIn } from "../artifacts/text.ts";
import { BRIDGE_PATH } from "../bridge/path.ts";
import { FRAME_SANDBOX } from "../frame.ts";
import { brandLook } from "../kinds/brand/kind.ts";
import { BRAND_STYLE_PATH } from "../kinds/brand/style.ts";
import { KINDS } from "../kinds/index.ts";
import { escapeHtml } from "../kinds/kind.ts";
import { BIGGEST_FILE } from "../limits.ts";
import { OUTSIDE } from "../outside.ts";
import { type FoundFile, ResearchFiles } from "../research/store.ts";
import { openFile } from "./open-file.ts";
import { type Reader, Research } from "./research.ts";
import { researchPages } from "./research-pages.ts";
import { cachedAs, typeOf, TYPES } from "./types.ts";

const LINK_LIFETIME_MS = 12 * 60 * 60 * 1000;
const UPLOAD_LINK_LIFETIME_MS = 15 * 60 * 1000;
const UPLOADS = "upload";
const ADDS_TO = "add-";
const DOWNLOADS_FROM = "get-";
const PUBLIC = "p";

const policy = (framedBy: string | undefined) =>
  [
    "default-src 'self' data: blob:",
    `script-src 'self' data: blob: 'unsafe-inline' 'unsafe-eval' ${OUTSIDE.script.join(" ")}`,
    `style-src 'self' data: blob: 'unsafe-inline' ${OUTSIDE.style.join(" ")}`,
    `font-src 'self' data: blob: ${OUTSIDE.font.join(" ")}`,
    "form-action 'none'",
    "object-src 'none'",
    ...(framedBy === undefined ? [] : [`frame-ancestors ${framedBy}`]),
    `sandbox ${FRAME_SANDBOX}`,
  ].join("; ");

const HTML = TYPES["html"];

const scriptAt = (path: string) => `<script src="${path}"></script>`;
const scriptLater = (path: string) => `<script defer src="${path}"></script>`;
const brandStyleAt = (href: string) => `<link rel="stylesheet" data-artifax-brand href="${href}">`;
const brandFontsAt = (href: string) =>
  `<link rel="stylesheet" data-artifax-brand-fonts href="${escapeHtml(href)}" media="print" onload="this.media='all'">`;

const BEFORE_FIRST_ELEMENT = /^(?:\s|<!--[^]*?-->|<(?!!--)[!?/][^>]*>)*/;
const LONGEST_START = 64 * 1024;

const withScripts = async (page: Response, all: ReadonlyArray<string>) => {
  const bytes = await page.bytes();
  const start = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes.subarray(0, LONGEST_START));
  const at = new TextEncoder().encode(BEFORE_FIRST_ELEMENT.exec(start)?.[0]).length;
  return new Response(new Blob([bytes.subarray(0, at), all.join(""), bytes.subarray(at)]), page);
};

const decoded = (segments: ReadonlyArray<string>) => {
  try {
    return decodeURIComponent(segments.join("/"));
  } catch {
    return undefined;
  }
};

const plain = (status: number, message: string) =>
  new Response(message, {
    status,
    headers: { "access-control-allow-origin": "*", "cache-control": "no-store", "content-type": "text/plain" },
  });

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
    researchUploadLink(artifactId: string): Effect.Effect<string>;
    downloadLink(artifactId: string, file: FoundFile): Effect.Effect<string>;
    respond(request: Request): Effect.Effect<Response>;
  }
>()("artifax/server/Content") {
  static readonly layer = (options: ContentOptions) => Layer.effect(Content, make(options));
}

const make = Effect.fnUntraced(function* (options: ContentOptions) {
  const store = yield* ArtifactStore;
  const research = researchPages(yield* Research, yield* ResearchFiles);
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

  const researchUploadLink = (artifactId: string) => grant(ADDS_TO + artifactId, UPLOAD_LINK_LIFETIME_MS);

  const downloadLink = (artifactId: string, { path, key: version }: FoundFile) =>
    grant(`${DOWNLOADS_FROM}${artifactId}.${version}`, UPLOAD_LINK_LIFETIME_MS).pipe(
      Effect.map((address) => `${address}/${path.split("/").map(encodeURIComponent).join("/")}`),
    );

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
    if (size > BIGGEST_FILE) return plain(413, `A file can be at most ${BIGGEST_FILE} bytes`);
    const bytes = yield* Effect.promise(() => request.arrayBuffer());
    const { key: upload } = yield* store.upload(new Uint8Array(bytes)).pipe(Effect.orDie);
    return Response.json({ upload }, { headers: { "cache-control": "no-store" } });
  });

  const open = openFile(store);

  const isHidden = Effect.fnUntraced(
    function* (artifactId: string, path: string) {
      const { artifact, files } = yield* store.read(artifactId, ({ main }) => (main === ENTRY_PATH ? [] : [main]));
      return KINDS[artifact.main].isHidden(path, textsIn(files).get(artifact.main) ?? "");
    },
    Effect.catchTag("ArtifactNotFound", () => Effect.succeed(false)),
    Effect.orDie,
  );

  const respond = Effect.fn("Content.respond")(function* (request: Request) {
    const { origin, pathname } = new URL(request.url);
    const [, allows = "", proof = "", ...segments] = pathname.split("/");
    if (request.method === "OPTIONS" && segments[0] === DATA_FOLDER) return research.preflight();
    if (allows === PUBLIC) {
      const publicId = yield* store.findPublic(proof).pipe(Effect.orDie);
      if (publicId === undefined) return plain(404, "This link doesn't work. It may have been turned off.");
      if (segments.length === 0) return Response.redirect(`${origin}${pathname}/`, 302);
      return yield* respondWith(request, publicId, segments, "anyone", `/${PUBLIC}/${proof}`);
    }
    if (!(yield* isGranted(allows, proof))) return plain(403, "This link has expired. Get a new one.");
    if (allows === UPLOADS) return yield* receive(request);
    if (allows.startsWith(ADDS_TO) || allows.startsWith(DOWNLOADS_FROM)) {
      const path = decoded(segments);
      if (path === undefined) return plain(400, "The address is malformed");
      if (allows.startsWith(ADDS_TO)) return yield* research.receive(request, allows.slice(ADDS_TO.length), path);
      const [from = "", version = ""] = allows.slice(DOWNLOADS_FROM.length).split(".");
      return yield* research.download(request, from, path, version);
    }
    return yield* respondWith(request, allows, segments, "team", `/${allows}/${proof}`);
  });

  const brandFor = (brandId: string | null) =>
    brandId === null
      ? Effect.succeed(undefined)
      : store
          .read(brandId, () => [BRAND_PATH])
          .pipe(
            Effect.map(({ artifact, files }) => ({
              save: artifact.save,
              ...brandLook(textsIn(files).get(BRAND_PATH)),
            })),
            Effect.catchTag("ArtifactNotFound", () => Effect.succeed(undefined)),
            Effect.orDie,
          );

  const respondBrand = Effect.fnUntraced(function* (request: Request, brandId: string, brandPath: string) {
    if (request.method !== "GET" && request.method !== "HEAD") return plain(405, "Only GET is supported");
    const kit = yield* brandFor(brandId);
    if (kit === undefined) return plain(404, "That brand kit was deleted.");
    if (brandPath === BRAND_STYLE_PATH) {
      const type = typeOf(brandPath);
      const tag = `"brand-${brandId}-made-${kit.save}"`;
      const headers = new Headers({
        "access-control-allow-origin": "*",
        "cache-control": cachedAs("private, no-cache", type),
        "content-security-policy": policy(options.appOrigin),
        "content-type": type,
        "etag": tag,
        "referrer-policy": "no-referrer",
        "x-robots-tag": "noindex",
        "x-content-type-options": "nosniff",
      });
      if (request.headers.get("if-none-match") === tag) return new Response(null, { status: 304, headers });
      if (request.method === "HEAD") return new Response(null, { headers });
      return new Response(kit.style, { headers });
    }
    if (!kit.assets.has(brandPath)) return plain(404, "That file isn't part of the brand's look.");
    return yield* open(brandId, brandPath).pipe(
      Effect.flatMap(({ etag, body }) => {
        const type = typeOf(brandPath);
        const tag = `"brand-${brandId}-${etag.replaceAll('"', "")}"`;
        const headers = new Headers({
          "access-control-allow-origin": "*",
          "cache-control": cachedAs("private, no-cache", type),
          "content-security-policy": policy(options.appOrigin),
          "content-type": type,
          "etag": tag,
          "referrer-policy": "no-referrer",
          "x-robots-tag": "noindex",
          "x-content-type-options": "nosniff",
        });
        if (request.headers.get("if-none-match") === tag) {
          return Effect.succeed(new Response(null, { status: 304, headers }));
        }
        if (request.method === "HEAD") return Effect.succeed(new Response(null, { headers }));
        return body.pipe(Effect.map((made) => new Response(made, { headers })));
      }),
      Effect.catchTags({
        ArtifactNotFound: () => Effect.succeed(plain(404, "That brand kit was deleted.")),
        FileNotFound: ({ message }) => Effect.succeed(plain(404, message)),
      }),
      Effect.orDie,
    );
  });

  const respondWith = Effect.fnUntraced(function* (
    request: Request,
    artifactId: string,
    segments: ReadonlyArray<string>,
    reader: Reader,
    basePath: string,
  ) {
    const asked = decoded(segments);
    if (asked === undefined) return plain(400, "The address is malformed");
    if (asked.startsWith(`${DATA_FOLDER}/`)) {
      return yield* research.respond(request, artifactId, asked.slice(DATA_FOLDER.length + 1), reader);
    }
    if (asked.startsWith(`${BRAND_FOLDER}/`)) {
      const artifact = yield* store.get(artifactId).pipe(
        Effect.catchTag("ArtifactNotFound", () => Effect.succeed(undefined)),
        Effect.orDie,
      );
      if (artifact === undefined) return plain(404, `There is no artifact ${artifactId}. It may have been deleted.`);
      if (artifact.brandId !== null) {
        return yield* respondBrand(request, artifact.brandId, asked.slice(BRAND_FOLDER.length + 1));
      }
    }
    if (request.method !== "GET" && request.method !== "HEAD") return plain(405, "Only GET is supported");
    const path = asked || ENTRY_PATH;

    if (reader === "anyone" && (yield* isHidden(artifactId, path))) {
      return plain(404, "This isn't shared on its own. Open the link you were given.");
    }

    return yield* open(artifactId, path).pipe(
      Effect.flatMap(
        Effect.fnUntraced(function* ({ etag, body, main, brandId }) {
          const { scriptInFramedPages: framed, editor, helper } = KINDS[main];
          const isFramed = framed !== undefined && path !== ENTRY_PATH;
          const type = typeOf(path);
          const brand = type === HTML ? yield* brandFor(brandId) : undefined;
          const tag =
            brandId !== null && brand !== undefined ? `"${etag.replaceAll('"', "")}-b-${brandId}-${brand.save}"` : etag;
          const headers = new Headers({
            "access-control-allow-origin": "*",
            "cache-control": cachedAs("private, no-cache", type),
            "content-security-policy": policy(isFramed ? undefined : options.appOrigin),
            "content-type": type,
            "etag": tag,
            "referrer-policy": "no-referrer",
            "x-robots-tag": "noindex",
            "x-content-type-options": "nosniff",
          });
          if (request.headers.get("if-none-match") === tag) {
            return new Response(null, { status: 304, headers });
          }
          if (request.method === "HEAD") return new Response(null, { headers });
          const isEditable = editor !== undefined && path === ENTRY_PATH;
          const additions = [
            ...(reader === "team" ? [scriptAt(BRIDGE_PATH)] : []),
            ...(brandId !== null && brand !== undefined
              ? [
                  brandStyleAt(`${basePath}/${BRAND_FOLDER}/${BRAND_STYLE_PATH}?v=${brand.save}`),
                  ...(brand.fonts !== null ? [brandFontsAt(brand.fonts)] : []),
                ]
              : []),
            ...(reader === "team" && isEditable ? [scriptLater(editor)] : []),
            ...(isFramed ? [scriptAt(framed)] : []),
            ...(helper !== undefined ? [scriptAt(helper)] : []),
          ];
          const made = yield* body;
          const file = new Response(made, { headers });
          return type === HTML && additions.length > 0
            ? yield* Effect.promise(() => withScripts(file, additions))
            : file;
        }),
      ),
      Effect.catchTags({
        ArtifactNotFound: ({ message }) => Effect.succeed(plain(404, message)),
        FileNotFound: ({ message }) => Effect.succeed(plain(404, message)),
      }),
      Effect.orDie,
    );
  });

  return Content.of({ link, publicLink, uploadLink, researchUploadLink, downloadLink, respond });
});
