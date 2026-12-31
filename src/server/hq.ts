import { Context, Effect, Layer, Schema } from "effect";
import { type Artifact, ArtifactId } from "../artifacts/model.ts";
import { ArtifactStore } from "../artifacts/store.ts";
import { MOST_FOUND } from "../limits.ts";
import type { Excerpt } from "../search/model.ts";
import { docs } from "./docs.ts";
import { Search } from "./search.ts";
import { summaryIn, withExcerpt } from "./summary.ts";

const USUAL_LIMIT = 20;
const MOST_IDS = 100;

const Wanted = Schema.Struct({
  ids: Schema.NullOr(Schema.Array(Schema.String).check(Schema.isMaxLength(MOST_IDS))),
  q: Schema.String,
  limit: Schema.FiniteFromString.check(Schema.isInt(), Schema.isBetween({ minimum: 1, maximum: MOST_FOUND })),
}).check(Schema.makeFilter(({ ids, q }) => ids === null || q === "" || "Send ids or q, not both"));

const NewDoc = Schema.fromJsonString(Schema.Struct({ title: Schema.String, id: Schema.optionalKey(ArtifactId) }));

const wantedIn = (query: URLSearchParams) => ({
  ids:
    query
      .get("ids")
      ?.split(",")
      .map((id) => id.trim())
      .filter((id) => id !== "") ?? null,
  q: query.get("q")?.trim() ?? "",
  limit: query.get("limit") ?? String(USUAL_LIMIT),
});

const refused = (status: number, message: string) => Response.json({ message }, { status });

export class Hq extends Context.Service<Hq, { respond(request: Request, author: string): Effect.Effect<Response> }>()(
  "artifax/server/Hq",
) {
  static readonly layer = (options: { readonly appOrigin: string }) => Layer.effect(Hq, make(options));
}

const make = Effect.fnUntraced(function* ({ appOrigin }: { readonly appOrigin: string }) {
  const store = yield* ArtifactStore;
  const search = yield* Search;
  const written = docs(store);
  const summary = summaryIn(appOrigin);

  const item = (artifact: Artifact, excerpt?: Excerpt) => ({
    ...summary(artifact),
    public: artifact.publicKey !== null,
    ...withExcerpt(excerpt),
  });

  const list = Effect.fnUntraced(function* (query: URLSearchParams) {
    const { ids, q, limit } = yield* Schema.decodeEffect(Wanted)(wantedIn(query));
    if (ids !== null) return (yield* store.those(ids)).map((artifact) => item(artifact));
    if (q === "") return (yield* store.list(limit)).map((artifact) => item(artifact));
    return (yield* search.find(q, limit)).found.map(({ artifact, excerpt }) => item(artifact, excerpt));
  });

  const startDoc = Effect.fnUntraced(function* (request: Request, author: string) {
    const doc = yield* Schema.decodeEffect(NewDoc)(yield* Effect.promise(() => request.text()));
    return item(yield* written.start(author, doc));
  });

  const respond = Effect.fn("Hq.respond")(
    function* (request: Request, author: string) {
      const { pathname, searchParams } = new URL(request.url);
      switch (`${request.method} ${pathname}`) {
        case "GET /hq/artifacts":
          return Response.json({ artifacts: yield* list(searchParams) });
        case "POST /hq/docs":
          return Response.json({ artifact: yield* startDoc(request, author) });
        default:
          return refused(404, "Not found");
      }
    },
    Effect.catchTags({
      SchemaError: ({ message }) => Effect.succeed(refused(400, message)),
      InvalidSave: ({ message }) => Effect.succeed(refused(400, message)),
    }),
    Effect.catchCause((cause) => Effect.logError(cause).pipe(Effect.as(refused(500, "That didn't work. Try again.")))),
  );

  return Hq.of({ respond });
});
