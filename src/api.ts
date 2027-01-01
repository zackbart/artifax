import { Context, Schema } from "effect";
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiMiddleware, HttpApiSchema } from "effect/http-api";
import {
  Artifact,
  ArtifactNotFound,
  ArtifactWithFiles,
  Busy,
  InvalidSave,
  WordChange,
  Words,
  WordsNotFound,
} from "./artifacts/model.ts";
import { Anchor, InvalidComment, Thread, ThreadNotFound } from "./comments/model.ts";
import { Contents, Folder, Page, ResearchRefused, Sharing, Value } from "./research/model.ts";
import { Excerpt } from "./search/model.ts";

export class Viewer extends Context.Service<Viewer, { readonly author: string; readonly throughAgent: boolean }>()(
  "artifax/api/Viewer",
) {}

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

const Place = Schema.FiniteFromString.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0));

const BrandLink = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  save: Schema.Int,
  fonts: Schema.NullOr(Schema.String),
});
const BrandChoice = Schema.Struct({ id: Schema.String, title: Schema.String, colors: Schema.Array(Schema.String) });

class ArtifactsApi extends HttpApiGroup.make("artifacts")
  .add(
    HttpApiEndpoint.get("me", "/me", { success: Schema.Struct({ author: Schema.String }) }),
    HttpApiEndpoint.get("list", "/artifacts", { success: Schema.Array(Artifact) }),
    HttpApiEndpoint.get("brands", "/brands", { success: Schema.Array(BrandChoice) }),
    HttpApiEndpoint.get("search", "/search", {
      query: { words: Schema.String },
      success: Schema.Struct({
        found: Schema.Array(Schema.Struct({ artifact: Artifact, excerpt: Schema.optionalKey(Excerpt) })),
        isComplete: Schema.Boolean,
      }),
    }),
    HttpApiEndpoint.get("get", "/artifacts/:id", {
      params: { id: Schema.String },
      success: Schema.Struct({
        ...ArtifactWithFiles.fields,
        contentUrl: Schema.String,
        publicLink: Schema.NullOr(Schema.String),
        brand: Schema.NullOr(BrandLink),
      }),
      error: ArtifactNotFound,
    }),
    HttpApiEndpoint.post("copy", "/artifacts/:id/copy", {
      params: { id: Schema.String },
      success: Artifact,
      error: [ArtifactNotFound, InvalidSave],
    }),
    HttpApiEndpoint.delete("remove", "/artifacts/:id", {
      params: { id: Schema.String },
      success: Schema.Struct({ deleted: Schema.String }),
      error: ArtifactNotFound,
    }),
    HttpApiEndpoint.put("rename", "/artifacts/:id/title", {
      params: { id: Schema.String },
      payload: Schema.Struct({ title: Schema.String }),
      success: Artifact,
      error: [ArtifactNotFound, InvalidSave, Busy],
    }),
    HttpApiEndpoint.put("setPublic", "/artifacts/:id/public", {
      params: { id: Schema.String },
      payload: Schema.Struct({ isPublic: Schema.Boolean }),
      success: Schema.Struct({ publicLink: Schema.NullOr(Schema.String) }),
      error: [ArtifactNotFound, InvalidSave],
    }),
    HttpApiEndpoint.put("setPinned", "/artifacts/:id/pinned", {
      params: { id: Schema.String },
      payload: Schema.Struct({ isPinned: Schema.Boolean }),
      success: Artifact,
      error: ArtifactNotFound,
    }),
    HttpApiEndpoint.put("setBrand", "/artifacts/:id/brand", {
      params: { id: Schema.String },
      payload: Schema.Struct({ brandId: Schema.NullOr(Schema.String) }),
      success: Artifact,
      error: [ArtifactNotFound, InvalidSave],
    }),
    HttpApiEndpoint.post("findWords", "/artifacts/:id/words/find", {
      params: { id: Schema.String },
      payload: Words,
      success: Schema.Struct({ found: Schema.Boolean }),
      error: ArtifactNotFound,
    }),
    HttpApiEndpoint.put("changeWords", "/artifacts/:id/words", {
      params: { id: Schema.String },
      payload: WordChange,
      success: Artifact,
      error: [ArtifactNotFound, InvalidSave, WordsNotFound, Busy],
    }),
    HttpApiEndpoint.post("startDoc", "/docs", { success: Artifact }),
    HttpApiEndpoint.put("saveDoc", "/artifacts/:id/doc", {
      params: { id: Schema.String },
      payload: Schema.Struct({ was: Schema.String, now: Schema.String }),
      success: Schema.Struct({ saved: Schema.Boolean, latest: Artifact }),
      error: [ArtifactNotFound, InvalidSave],
    }),
    HttpApiEndpoint.post("addPicture", "/artifacts/:id/pictures/:name", {
      params: { id: Schema.String, name: Schema.String },
      payload: Schema.Uint8Array.pipe(HttpApiSchema.asUint8Array()),
      success: Schema.Struct({ path: Schema.String, artifact: Artifact }),
      error: [ArtifactNotFound, InvalidSave, Busy],
    }),
    HttpApiEndpoint.get("research", "/artifacts/:id/research", {
      params: { id: Schema.String },
      success: Contents,
      error: [ArtifactNotFound, ResearchRefused],
    }),
    HttpApiEndpoint.get("researchPage", "/artifacts/:id/research/page", {
      params: { id: Schema.String },
      query: { table: Schema.String, from: Place },
      success: Page,
      error: [ArtifactNotFound, ResearchRefused],
    }),
    HttpApiEndpoint.get("researchRow", "/artifacts/:id/research/row", {
      params: { id: Schema.String },
      query: { table: Schema.String, at: Place, print: Schema.String },
      success: Schema.NullOr(Schema.Array(Value)),
      error: [ArtifactNotFound, ResearchRefused],
    }),
    HttpApiEndpoint.get("researchFiles", "/artifacts/:id/research/files", {
      params: { id: Schema.String },
      query: { folder: Schema.String, search: Schema.String, after: Schema.String },
      success: Folder,
      error: [ArtifactNotFound, ResearchRefused],
    }),
    HttpApiEndpoint.get("researchSharing", "/artifacts/:id/research/sharing", {
      params: { id: Schema.String },
      success: Sharing,
      error: [ArtifactNotFound, ResearchRefused],
    }),
    HttpApiEndpoint.get("threads", "/artifacts/:id/threads", {
      params: { id: Schema.String },
      success: Schema.Array(Thread),
      error: ArtifactNotFound,
    }),
    HttpApiEndpoint.post("startThread", "/artifacts/:id/threads", {
      params: { id: Schema.String },
      payload: Schema.Struct({ anchor: Anchor, text: Schema.String }),
      success: Thread,
      error: [ArtifactNotFound, InvalidComment],
    }),
    HttpApiEndpoint.post("reply", "/threads/:id/comments", {
      params: { id: Schema.String },
      payload: Schema.Struct({ text: Schema.String }),
      success: Thread,
      error: [ThreadNotFound, InvalidComment],
    }),
    HttpApiEndpoint.put("resolve", "/threads/:id/resolved", {
      params: { id: Schema.String },
      payload: Schema.Struct({ resolved: Schema.Boolean }),
      success: Thread,
      error: ThreadNotFound,
    }),
  )
  .middleware(SignedIn)
  .prefix("/api") {}

export class Api extends HttpApi.make("artifax").add(ArtifactsApi) {}
