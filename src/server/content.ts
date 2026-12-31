import { Clock, Context, Effect, Layer } from "effect";
import { ENTRY_PATH } from "../artifacts/main-file.ts";
import { type Artifact, DATA_FOLDER } from "../artifacts/model.ts";
import { ArtifactStore } from "../artifacts/store.ts";
import { textsIn } from "../artifacts/text.ts";
import { BRIDGE_PATH } from "../bridge/path.ts";
import { FRAME_SANDBOX } from "../frame.ts";
import { KINDS } from "../kinds/index.ts";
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
      return yield* respondWith(request, publicId, segments, "anyone");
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
    return yield* respondWith(request, allows, segments, "team");
  });

  const respondWith = Effect.fnUntraced(function* (
    request: Request,
    artifactId: string,
    segments: ReadonlyArray<string>,
    reader: Reader,
  ) {
    const asked = decoded(segments);
    if (asked === undefined) return plain(400, "The address is malformed");
    if (asked.startsWith(`${DATA_FOLDER}/`)) {
      return yield* research.respond(request, artifactId, asked.slice(DATA_FOLDER.length + 1), reader);
    }
    if (request.method !== "GET" && request.method !== "HEAD") return plain(405, "Only GET is supported");
    const path = asked || ENTRY_PATH;

    if (reader === "anyone" && (yield* isHidden(artifactId, path))) {
      return plain(404, "This isn't shared on its own. Open the link you were given.");
    }

    return yield* open(artifactId, path).pipe(
      Effect.flatMap(({ etag, body, main }) => {
        const { scriptInFramedPages: framed, editor, helper } = KINDS[main];
        const isFramed = framed !== undefined && path !== ENTRY_PATH;
        const type = typeOf(path);
        const headers = new Headers({
          "access-control-allow-origin": "*",
          "cache-control": cachedAs("private, no-cache", type),
          "content-security-policy": policy(isFramed ? undefined : options.appOrigin),
          "content-type": type,
          etag,
          "referrer-policy": "no-referrer",
          "x-robots-tag": "noindex",
          "x-content-type-options": "nosniff",
        });
        if (request.headers.get("if-none-match") === etag) {
          return Effect.succeed(new Response(null, { status: 304, headers }));
        }
        if (request.method === "HEAD") return Effect.succeed(new Response(null, { headers }));
        const isEditable = editor !== undefined && path === ENTRY_PATH;
        const scripts = [
          ...(reader === "team" ? [scriptAt(BRIDGE_PATH)] : []),
          ...(reader === "team" && isEditable ? [scriptLater(editor)] : []),
          ...(isFramed ? [scriptAt(framed)] : []),
          ...(helper !== undefined ? [scriptAt(helper)] : []),
        ];
        return body.pipe(
          Effect.map((made) => new Response(made, { headers })),
          Effect.flatMap((file) =>
            type === HTML && scripts.length > 0
              ? Effect.promise(() => withScripts(file, scripts))
              : Effect.succeed(file),
          ),
        );
      }),
      Effect.catchTags({
        ArtifactNotFound: ({ message }) => Effect.succeed(plain(404, message)),
        FileNotFound: ({ message }) => Effect.succeed(plain(404, message)),
      }),
      Effect.orDie,
    );
  });

  return Content.of({ link, publicLink, uploadLink, researchUploadLink, downloadLink, respond });
});
