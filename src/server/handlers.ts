import { Effect, Layer } from "effect";
import { HttpServerRequest } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { Api, ForeignOrigin, NotSignedIn, SignedIn, SignInUnavailable, Viewer } from "../api.ts";
import { ArtifactStore } from "../artifacts/store.ts";
import { CommentStore } from "../comments/store.ts";
import { MOST_FOUND } from "../limits.ts";
import { Content } from "./content.ts";
import { docs } from "./docs.ts";
import { handEdits } from "./hand-edits.ts";
import type { Identify } from "./identity.ts";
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
    const search = yield* Search;
    const edits = handEdits(store);
    const written = docs(store);

    return handlers.handleAll({
      me: () => Viewer.pipe(Effect.map(({ author }) => ({ author }))),
      list: () => store.list().pipe(Effect.orDie),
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
          return {
            ...artifact,
            contentUrl: yield* content.link(params.id),
            publicLink: content.publicLink(artifact),
          };
        },
        Effect.catchTag("StorageFailure", Effect.die),
      ),
      copy: Effect.fnUntraced(
        function* ({ params }) {
          const { author } = yield* Viewer;
          return yield* store.copy({ id: params.id, by: author });
        },
        Effect.catchTags({ StorageFailure: Effect.die, InvalidSave: Effect.die }),
      ),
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
