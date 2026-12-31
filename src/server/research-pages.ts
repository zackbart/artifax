import { Effect, Schema } from "effect";
import type { ArtifactNotFound, FileNotFound, StorageFailure } from "../artifacts/model.ts";
import { ResearchRefused, Value } from "../research/model.ts";
import type { FoundFile, ResearchFiles } from "../research/store.ts";
import { checkPath } from "../research/path.ts";
import type { Reader, Research } from "./research.ts";
import { cachedAs, typeOf, UNKNOWN_TYPE } from "./types.ts";

const LONGEST_QUESTION = 3_000_000;
const BIGGEST_STORED_FILE_MB = 90;
const BIGGEST_STORED_FILE = BIGGEST_STORED_FILE_MB * 1024 * 1024;
export const UP_TO = `${BIGGEST_STORED_FILE_MB} MB`;

const NOT_THAT_VERSION = "This file was replaced or deleted after this link was made. Read it again to get a new link.";

const FOR_PAGES = {
  "access-control-allow-origin": "*",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};

const OPENS_IN_PLACE =
  /^(image\/(avif|bmp|gif|jpeg|jpg|png|webp|x-icon|vnd\.microsoft\.icon)|application\/pdf|text\/plain|(audio|video)\/[\w.+-]+)$/;
const READS_AS_TEXT = /^(text\/.+|image\/svg\+xml|application\/(.+\+)?(json|xml|javascript|x-ndjson|yaml|sql))$/;
const IS_SCRIPT = /(java|ecma|live|j)script/;
const A_TYPE = /^[\w.+-]+\/[\w.+-]+(\s*;\s*charset=[\w-]+)?$/i;
const SAYS_NOTHING = /^application\/(octet-stream|x-www-form-urlencoded)/i;
const TEXT = "text/plain; charset=utf-8";

const baseOf = (type: string) => (type.split(";")[0] ?? "").trim().toLowerCase();

export const keptType = (path: string, given: string | null | undefined) => {
  const fromEnding = typeOf(path);
  if (given == null || !A_TYPE.test(given) || SAYS_NOTHING.test(given)) return fromEnding;
  const isOnlyADefault = baseOf(given) === "text/plain" && fromEnding !== UNKNOWN_TYPE;
  return isOnlyADefault ? fromEnding : given.toLowerCase();
};

const servedType = (type: string, asText: boolean) => {
  const base = baseOf(type);
  if (asText || IS_SCRIPT.test(base)) return TEXT;
  return base === "text/plain" && !type.includes("charset") ? TEXT : type;
};

const policyFor = (type: string) =>
  baseOf(type) === "application/pdf"
    ? "script-src 'none'"
    : "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox";

export type Show = "in-place" | "as-text" | "as-download";

const showFor = (query: URLSearchParams): Show =>
  query.has("text") ? "as-text" : query.has("download") ? "as-download" : "in-place";

const partIn = ({ method, headers }: Request, size: number, version: string) => {
  const [, first = "", last = ""] = /^bytes=(\d*)-(\d*)$/.exec(headers.get("range") ?? "") ?? [];
  const isForThisVersion = (headers.get("if-range") ?? version) === version;
  const isBackwards = first !== "" && last !== "" && Number(last) < Number(first);
  if (method !== "GET" || !isForThisVersion || isBackwards || first + last === "") return undefined;
  const offset = first === "" ? Math.max(0, size - Number(last)) : Number(first);
  const end = first === "" || last === "" ? size : Math.min(size, Number(last) + 1);
  return { offset, length: Math.max(0, end - offset) };
};

type Failure = ArtifactNotFound | FileNotFound | ResearchRefused | StorageFailure;

const plain = (status: number, message: string) =>
  new Response(message, { status, headers: { ...FOR_PAGES, "content-type": TEXT } });

const Asked = Schema.fromJsonString(
  Schema.Struct({ query: Schema.String, params: Schema.optionalKey(Schema.Array(Value)) }),
);

export const researchPages = (research: Research["Service"], files: ResearchFiles["Service"]) => {
  const serveFile = Effect.fnUntraced(function* (request: Request, file: FoundFile, show: Show) {
    const { path, size, type, key } = file;
    const version = `"${key}"`;
    const asText = show === "as-text" && READS_AS_TEXT.test(baseOf(type));
    const opens = show !== "as-download" && (asText || OPENS_IN_PLACE.test(baseOf(type)));
    const name = encodeURIComponent(path.slice(path.lastIndexOf("/") + 1));
    const served = servedType(type, asText);
    const headers = new Headers({
      ...FOR_PAGES,
      "accept-ranges": "bytes",
      "cache-control": cachedAs("private, no-cache", served),
      "content-disposition": `${opens ? "inline" : "attachment"}; filename*=UTF-8''${name}`,
      "content-length": String(size),
      "content-security-policy": policyFor(type),
      "content-type": served,
      "etag": version,
      "referrer-policy": "no-referrer",
      "x-robots-tag": "noindex",
    });
    if (request.headers.get("if-none-match") === version) {
      headers.delete("content-length");
      return new Response(null, { status: 304, headers });
    }
    if (request.method === "HEAD") return new Response(null, { headers });
    const part = partIn(request, size, version);
    if (part?.length === 0) {
      const refusal = plain(416, `The file is only ${size} bytes long.`);
      refusal.headers.set("content-range", `bytes */${size}`);
      return refusal;
    }
    const { body } = yield* files.open(file, part);
    if (part === undefined) return new Response(body, { headers });
    headers.set("content-length", String(part.length));
    headers.set("content-range", `bytes ${part.offset}-${part.offset + part.length - 1}/${size}`);
    return new Response(body, { status: 206, headers });
  });

  const answer = Effect.fnUntraced(function* (request: Request, id: string, reader: Reader) {
    const length = Number(request.headers.get("content-length") ?? 0);
    if (length > LONGEST_QUESTION) return plain(413, "That's too much to send in one query.");
    const { query, params = [] } = yield* Schema.decodeEffect(Asked)(yield* Effect.promise(() => request.text())).pipe(
      Effect.mapError(() => new ResearchRefused({ message: "Send a query and its params as JSON." })),
    );
    return Response.json(yield* research.ask(id, reader, { sql: query, params }), { headers: FOR_PAGES });
  });

  const list = Effect.fnUntraced(function* (request: Request, id: string, reader: Reader) {
    if (reader === "anyone") return plain(403, "Only the team can list files.");
    yield* research.check(id);
    const { folder, search, after } = Object.fromEntries(new URL(request.url).searchParams);
    return Response.json(yield* files.list(id, { folder, search, after }), { headers: FOR_PAGES });
  });

  const explained = (response: Effect.Effect<Response, Failure>) =>
    response.pipe(
      Effect.catchTags({
        ArtifactNotFound: ({ message }) => Effect.succeed(plain(404, message)),
        FileNotFound: ({ message }) => Effect.succeed(plain(404, message)),
        ResearchRefused: ({ message }) => Effect.succeed(plain(400, message)),
        StorageFailure: (failure) =>
          Effect.logError(failure).pipe(Effect.as(plain(500, "The data can't be read right now. Try again."))),
      }),
    );

  return {
    preflight: () =>
      new Response(null, {
        status: 204,
        headers: {
          ...FOR_PAGES,
          "access-control-allow-headers": "content-type",
          "access-control-allow-methods": "GET, POST",
          "access-control-max-age": "86400",
        },
      }),

    respond: (request: Request, id: string, path: string, reader: Reader) =>
      explained(
        Effect.gen(function* () {
          const isRead = request.method === "GET" || request.method === "HEAD";
          if (path === "query") {
            return request.method === "POST"
              ? yield* answer(request, id, reader)
              : plain(405, "Send a query with POST. Nothing here can be changed.");
          }
          if (!isRead) return plain(405, "Pages can only read.");
          if (path === "list") return yield* list(request, id, reader);
          const [, file] = /^files\/(.+)$/s.exec(path) ?? [];
          if (file === undefined || !(yield* research.mayOpen(id, reader, file)))
            return plain(404, "There is no such file.");
          return yield* serveFile(request, yield* files.findOne(id, file), showFor(new URL(request.url).searchParams));
        }),
      ),

    download: (request: Request, id: string, path: string, key: string) =>
      explained(
        Effect.gen(function* () {
          if (request.method !== "GET" && request.method !== "HEAD") return plain(405, "This link only downloads.");
          const file = yield* files.findOne(id, path);
          return file.key === key ? yield* serveFile(request, file, "as-download") : plain(410, NOT_THAT_VERSION);
        }).pipe(Effect.catchTag("FileNotFound", () => Effect.succeed(plain(410, NOT_THAT_VERSION)))),
      ),

    receive: (request: Request, id: string, path: string) =>
      explained(
        Effect.gen(function* () {
          if (request.method !== "PUT") return plain(405, "Send the file with PUT");
          const size = Number(request.headers.get("content-length") ?? Number.NaN);
          if (!Number.isInteger(size)) return plain(411, "Send the file with its Content-Length");
          if (size > BIGGEST_STORED_FILE) return plain(413, `A file can be at most ${UP_TO}`);
          yield* checkPath(path);
          yield* research.check(id);
          const type = keptType(path, request.headers.get("content-type"));
          const body = request.body ?? new Uint8Array();
          const [added] = yield* files.add(id, [{ path, type, size, body }]);
          return Response.json(added, { headers: FOR_PAGES });
        }),
      ),
  };
};
