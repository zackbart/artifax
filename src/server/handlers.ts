import { Effect, Layer } from "effect";
import { HttpServerRequest } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { Api, ForeignOrigin, type IncomingFile, NotSignedIn, SignedIn, Viewer } from "../api.ts";
import { ArtifactStore } from "../artifacts/store.ts";
import { Content } from "./content.ts";
import type { Identify } from "./identity.ts";

export const signedInLayer = (options: { readonly appOrigin: string; readonly identify: Identify }) =>
  Layer.succeed(
    SignedIn,
    SignedIn.of(
      Effect.fnUntraced(function* (respond) {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const origin = request.headers["origin"];
        if (origin !== undefined && origin !== options.appOrigin) return yield* new ForeignOrigin();
        const web = yield* HttpServerRequest.toWeb(request).pipe(Effect.orDie);
        const viewer = yield* Effect.promise(() => options.identify(web));
        if (viewer === null) return yield* new NotSignedIn();
        return yield* Effect.provideService(respond, Viewer, viewer);
      }),
    ),
  );

export const artifactsLayer = HttpApiBuilder.group(
  Api,
  "artifacts",
  Effect.fnUntraced(function* (handlers) {
    const store = yield* ArtifactStore;
    const content = yield* Content;

    const receive = Effect.fnUntraced(function* (files: ReadonlyArray<IncomingFile>) {
      return yield* Effect.forEach(
        files,
        (file) =>
          "upload" in file
            ? Effect.succeed(file)
            : store
                .upload(new TextEncoder().encode(file.text))
                .pipe(Effect.map((upload) => ({ path: file.path, upload: upload.key }))),
        { concurrency: 6 },
      );
    });

    return handlers.handleAll({
      me: () => Viewer.pipe(Effect.map(({ email }) => ({ email }))),
      list: () => store.list().pipe(Effect.orDie),
      create: Effect.fnUntraced(
        function* ({ payload }) {
          const { email } = yield* Viewer;
          return yield* store.create({ title: payload.title, files: yield* receive(payload.files), by: email });
        },
        Effect.catchTag("StorageFailure", Effect.die),
      ),
      get: Effect.fnUntraced(
        function* ({ params }) {
          return { ...(yield* store.get(params.id)), contentUrl: yield* content.link(params.id) };
        },
        Effect.catchTag("StorageFailure", Effect.die),
      ),
      save: Effect.fnUntraced(
        function* ({ params, payload }) {
          const { email } = yield* Viewer;
          return yield* store.save({
            id: params.id,
            basedOn: payload.basedOn,
            title: payload.title,
            files: yield* receive(payload.files ?? []),
            remove: payload.remove ?? [],
            by: email,
          });
        },
        Effect.catchTag("StorageFailure", Effect.die),
      ),
      remove: ({ params }) => store.remove(params.id).pipe(Effect.catchTag("StorageFailure", Effect.die)),
      upload: ({ payload }) =>
        store.upload(payload).pipe(
          Effect.map(({ key, size }) => ({ upload: key, size })),
          Effect.catchTag("StorageFailure", Effect.die),
        ),
    });
  }),
);
