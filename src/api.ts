import { Context, Schema } from "effect";
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiMiddleware } from "effect/http-api";
import { Artifact, ArtifactNotFound, ArtifactWithFiles } from "./artifacts/model.ts";

export class Viewer extends Context.Service<Viewer, { readonly author: string }>()("artifax/api/Viewer") {}

export class NotSignedIn extends Schema.TaggedError<NotSignedIn>()("NotSignedIn", {}, { httpApiStatus: 401 }) {}

export class SignInUnavailable extends Schema.TaggedError<SignInUnavailable>()(
  "SignInUnavailable",
  {},
  { httpApiStatus: 503 },
) {}

export class ForeignOrigin extends Schema.TaggedError<ForeignOrigin>()("ForeignOrigin", {}, { httpApiStatus: 403 }) {}

export class SignedIn extends HttpApiMiddleware.Service<SignedIn, { provides: Viewer }>()("artifax/api/SignedIn", {
  error: [NotSignedIn, SignInUnavailable, ForeignOrigin],
}) {}

class ArtifactsApi extends HttpApiGroup.make("artifacts")
  .add(
    HttpApiEndpoint.get("me", "/me", { success: Schema.Struct({ author: Schema.String }) }),
    HttpApiEndpoint.get("list", "/artifacts", { success: Schema.Array(Artifact) }),
    HttpApiEndpoint.get("get", "/artifacts/:id", {
      params: { id: Schema.String },
      success: Schema.Struct({ ...ArtifactWithFiles.fields, contentUrl: Schema.String }),
      error: ArtifactNotFound,
    }),
  )
  .middleware(SignedIn)
  .prefix("/api") {}

export class Api extends HttpApi.make("artifax").add(ArtifactsApi) {}
