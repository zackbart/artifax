import { Effect, Layer } from "effect";
import { HttpServerRequest } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { Api, ForeignOrigin, NotSignedIn, SignedIn, SignInUnavailable, Viewer } from "../api.ts";
import { ArtifactStore } from "../artifacts/store.ts";
import { CommentStore } from "../comments/store.ts";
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

    return handlers.handleAll({
      me: () => Viewer.pipe(Effect.map(({ author }) => ({ author }))),
      list: () => store.list().pipe(Effect.orDie),
      get: Effect.fnUntraced(
        function* ({ params }) {
          return { ...(yield* store.get(params.id)), contentUrl: yield* content.link(params.id) };
        },
        Effect.catchTag("StorageFailure", Effect.die),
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
