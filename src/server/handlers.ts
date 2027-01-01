import { Effect, Layer } from "effect";
import { HttpServerRequest } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { Api, ForeignOrigin, NotSignedIn, SignedIn, SignInUnavailable, Viewer } from "../api.ts";
import { BRAND_PATH } from "../artifacts/main-file.ts";
import { ArtifactStore } from "../artifacts/store.ts";
import { textsIn } from "../artifacts/text.ts";
import { CommentStore } from "../comments/store.ts";
import { brandLook, brandSwatches } from "../kinds/brand/kind.ts";
import { MOST_FOUND } from "../limits.ts";
import { ResearchFiles } from "../research/store.ts";
import { Content } from "./content.ts";
import { docs } from "./docs.ts";
import { handEdits } from "./hand-edits.ts";
import type { Identify } from "./identity.ts";
import { Removal } from "./removal.ts";
import { Research } from "./research.ts";
import { Search } from "./search.ts";

export const signedInLayer = (options: { readonly appOrigin: string; readonly identify: Identify }) =>
  Layer.succeed(
    SignedIn,
    SignedIn.of(
      Effect.fnUntraced(function* (respond) {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const origin = request.headers["origin"];
        if (origin !== undefined && origin !== options.appOrigin) return yield* new ForeignOrigin();
        const web = yield* HttpServerRequest.toWeb(request).pipe(Effect.orDie);
        const signIn = yield* Effect.promise(() => options.identify(web));
        if (!signIn.ok) return yield* signIn.status === 503 ? new SignInUnavailable() : new NotSignedIn();
        return yield* Effect.provideService(respond, Viewer, { author: signIn.author, throughAgent: false });
      }),
    ),
  );

export const artifactsLayer = HttpApiBuilder.group(
  Api,
  "artifacts",
  Effect.fnUntraced(function* (handlers) {
    const store = yield* ArtifactStore;
    const content = yield* Content;
    const comments = yield* CommentStore;
    const removal = yield* Removal;
    const search = yield* Search;
    const research = yield* Research;
    const stored = yield* ResearchFiles;
    const edits = handEdits(store);
    const written = docs(store);

    return handlers.handleAll({
      me: () => Viewer.pipe(Effect.map(({ author }) => ({ author }))),
      list: () => store.list().pipe(Effect.orDie),
      brands: Effect.fnUntraced(function* () {
        const all = yield* store.list();
        const kits = all.filter(({ main }) => main === BRAND_PATH);
        return yield* Effect.forEach(
          kits,
          Effect.fnUntraced(function* ({ id, title }) {
            const read = yield* store
              .read(id, () => [BRAND_PATH])
              .pipe(Effect.catchTag("ArtifactNotFound", () => Effect.succeed(undefined)));
            return read === undefined
              ? []
              : [{ id, title, colors: brandSwatches(textsIn(read.files).get(BRAND_PATH)) }];
          }),
          { concurrency: 6 },
        ).pipe(Effect.map((found) => found.flat()));
      }, Effect.orDie),
      search: ({ query }) =>
        search.find(query.words, MOST_FOUND).pipe(
          Effect.map(({ found, isComplete }) => ({
            found: found.map(({ artifact, excerpt }) => ({ artifact, ...(excerpt !== undefined && { excerpt }) })),
            isComplete,
          })),
          Effect.orDie,
        ),
      get: Effect.fnUntraced(
        function* ({ params }) {
          const artifact = yield* store.get(params.id);
          const brand =
            artifact.brandId === null
              ? null
              : yield* store
                  .read(artifact.brandId, () => [BRAND_PATH])
                  .pipe(
                    Effect.map(({ artifact: kit, files }) => ({
                      id: kit.id,
                      title: kit.title,
                      save: kit.save,
                      fonts: brandLook(textsIn(files).get(BRAND_PATH)).fonts,
                    })),
                    Effect.catchTag("ArtifactNotFound", () => Effect.succeed(null)),
                  );
          return {
            ...artifact,
            contentUrl: yield* content.link(params.id),
            publicLink: content.publicLink(artifact),
            brand,
          };
        },
        Effect.catchTag("StorageFailure", Effect.die),
      ),
      copy: Effect.fnUntraced(
        function* ({ params }) {
          const { author } = yield* Viewer;
          return yield* store.copy({ id: params.id, by: author });
        },
        Effect.catchTag("StorageFailure", Effect.die),
      ),
      remove: ({ params }) => removal.artifact(params.id),
      rename: Effect.fnUntraced(
        function* ({ params, payload }) {
          const { author } = yield* Viewer;
          return yield* edits.rename(params.id, payload.title, author);
        },
        Effect.catchTags({ StorageFailure: Effect.die, UploadExpired: Effect.die }),
      ),
      setPublic: ({ params, payload }) =>
        store.setPublic(params.id, payload.isPublic).pipe(
          Effect.map((artifact) => ({ publicLink: content.publicLink(artifact) })),
          Effect.catchTag("StorageFailure", Effect.die),
        ),
      setPinned: ({ params, payload }) =>
        store.setPinned(params.id, payload.isPinned).pipe(Effect.catchTag("StorageFailure", Effect.die)),
      setBrand: Effect.fnUntraced(
        function* ({ params, payload }) {
          const { author } = yield* Viewer;
          return yield* store.setBrand(params.id, payload.brandId, author);
        },
        Effect.catchTag("StorageFailure", Effect.die),
      ),
      findWords: ({ params, payload }) =>
        edits.canChange(params.id, payload).pipe(
          Effect.map((found) => ({ found })),
          Effect.catchTag("StorageFailure", Effect.die),
        ),
      changeWords: Effect.fnUntraced(
        function* ({ params, payload }) {
          const { author } = yield* Viewer;
          return yield* edits.changeWords(params.id, payload, author);
        },
        Effect.catchTags({ StorageFailure: Effect.die, UploadExpired: Effect.die }),
      ),
      startDoc: Effect.fnUntraced(function* () {
        const { author } = yield* Viewer;
        return yield* written.start(author);
      }, Effect.orDie),
      saveDoc: Effect.fnUntraced(
        function* ({ params, payload: { was, now } }) {
          const { author } = yield* Viewer;
          return yield* written.save(params.id, was, now, author);
        },
        Effect.catchTags({ StorageFailure: Effect.die, UploadExpired: Effect.die }),
      ),
      addPicture: Effect.fnUntraced(
        function* ({ params, payload }) {
          const { author } = yield* Viewer;
          return yield* written.addPicture(params.id, params.name, payload, author);
        },
        Effect.catchTags({ StorageFailure: Effect.die, UploadExpired: Effect.die }),
      ),
      research: ({ params }) => research.contents(params.id).pipe(Effect.catchTag("StorageFailure", Effect.die)),
      researchPage: ({ params, query }) =>
        research.page(params.id, query.table, query.from).pipe(Effect.catchTag("StorageFailure", Effect.die)),
      researchRow: ({ params, query }) =>
        research.row(params.id, query).pipe(Effect.catchTag("StorageFailure", Effect.die)),
      researchFiles: ({ params, query }) =>
        research
          .check(params.id)
          .pipe(Effect.andThen(stored.list(params.id, query)), Effect.catchTag("StorageFailure", Effect.die)),
      researchSharing: ({ params }) => research.sharing(params.id).pipe(Effect.catchTag("StorageFailure", Effect.die)),
      threads: ({ params }) => comments.list(params.id).pipe(Effect.catchTag("StorageFailure", Effect.die)),
      startThread: Effect.fnUntraced(
        function* ({ params, payload }) {
          return yield* comments.start({ artifactId: params.id, ...payload, by: yield* Viewer });
        },
        Effect.catchTag("StorageFailure", Effect.die),
      ),
      reply: Effect.fnUntraced(
        function* ({ params, payload }) {
          return yield* comments.reply({ thread: params.id, text: payload.text, resolved: false, by: yield* Viewer });
        },
        Effect.catchTag("StorageFailure", Effect.die),
      ),
      resolve: Effect.fnUntraced(
        function* ({ params, payload }) {
          return yield* comments.resolve({ thread: params.id, resolved: payload.resolved, by: yield* Viewer });
        },
        Effect.catchTag("StorageFailure", Effect.die),
      ),
    });
  }),
);
