import { Context, Schema } from "effect";
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiMiddleware, HttpApiSchema } from "effect/http-api";
import {
  Artifact,
  ArtifactNotFound,
  ArtifactWithFiles,
  InvalidSave,
  SaveConflict,
  UploadExpired,
} from "./artifacts/model.ts";

export class Viewer extends Context.Service<Viewer, { readonly email: string }>()("artifax/api/Viewer") {}

export class NotSignedIn extends Schema.TaggedError<NotSignedIn>()("NotSignedIn", {}, { httpApiStatus: 401 }) {}

export class ForeignOrigin extends Schema.TaggedError<ForeignOrigin>()("ForeignOrigin", {}, { httpApiStatus: 403 }) {}

export class SignedIn extends HttpApiMiddleware.Service<SignedIn, { provides: Viewer }>()("artifax/api/SignedIn", {
  error: [NotSignedIn, ForeignOrigin],
}) {}

const TextFile = Schema.Struct({ path: Schema.String, text: Schema.String });
const UploadedFile = Schema.Struct({ path: Schema.String, upload: Schema.String });

export const IncomingFile = Schema.Union([TextFile, UploadedFile]);
export type IncomingFile = typeof IncomingFile.Type;

const artifactId = { id: Schema.String };

class ArtifactsApi extends HttpApiGroup.make("artifacts")
  .add(
    HttpApiEndpoint.get("me", "/me", { success: Schema.Struct({ email: Schema.String }) }),
    HttpApiEndpoint.get("list", "/artifacts", { success: Schema.Array(Artifact) }),
    HttpApiEndpoint.post("create", "/artifacts", {
      payload: Schema.Struct({ title: Schema.String, files: Schema.Array(IncomingFile) }),
      success: Artifact,
      error: [InvalidSave, UploadExpired],
    }),
    HttpApiEndpoint.get("get", "/artifacts/:id", {
      params: artifactId,
      success: Schema.Struct({ ...ArtifactWithFiles.fields, contentUrl: Schema.String }),
      error: ArtifactNotFound,
    }),
    HttpApiEndpoint.post("save", "/artifacts/:id/saves", {
      params: artifactId,
      payload: Schema.Struct({
        basedOn: Schema.Int,
        title: Schema.optional(Schema.String),
        files: Schema.optional(Schema.Array(IncomingFile)),
        remove: Schema.optional(Schema.Array(Schema.String)),
      }),
      success: Artifact,
      error: [ArtifactNotFound, SaveConflict, InvalidSave, UploadExpired],
    }),
    HttpApiEndpoint.delete("remove", "/artifacts/:id", {
      params: artifactId,
      success: HttpApiSchema.NoContent,
      error: ArtifactNotFound,
    }),
    HttpApiEndpoint.post("upload", "/uploads", {
      payload: Schema.Uint8Array.pipe(HttpApiSchema.asUint8Array()),
      success: Schema.Struct({ upload: Schema.String, size: Schema.Int }),
      error: InvalidSave,
    }),
  )
  .middleware(SignedIn)
  .prefix("/api") {}

export class Api extends HttpApi.make("artifax").add(ArtifactsApi) {}
