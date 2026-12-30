import { Schema } from "effect";
import { FilePath } from "../artifacts/model.ts";

const upTo = (length: number) => Schema.String.check(Schema.isMaxLength(length));

export const Anchor = Schema.Struct({
  page: FilePath,
  selector: upTo(4_000),
  tag: upTo(100),
  text: upTo(1_000),
  around: Schema.optionalKey(Schema.Struct({ before: upTo(32), after: upTo(32) })),
});
export type Anchor = typeof Anchor.Type;

export const CommentText = Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(4_000));

const Comment = Schema.Struct({
  id: Schema.Int,
  text: Schema.String,
  createdAt: Schema.Int,
  createdBy: Schema.String,
  throughAgent: Schema.Boolean,
});
export type Comment = typeof Comment.Type;

export const Thread = Schema.Struct({
  id: Schema.String,
  artifactId: Schema.String,
  anchor: Anchor,
  resolvedAt: Schema.NullOr(Schema.Int),
  resolvedBy: Schema.NullOr(Schema.String),
  comments: Schema.Array(Comment),
});
export type Thread = typeof Thread.Type;

export class ThreadNotFound extends Schema.TaggedError<ThreadNotFound>()(
  "ThreadNotFound",
  { id: Schema.String },
  { httpApiStatus: 404 },
) {
  override get message() {
    return `There is no comment thread ${this.id}. Call list_comments again; its artifact may have been deleted.`;
  }
}

export class InvalidComment extends Schema.TaggedError<InvalidComment>()(
  "InvalidComment",
  { message: Schema.String },
  { httpApiStatus: 422 },
) {}
