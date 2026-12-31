import { Schema } from "effect";
import { FilePath } from "../artifacts/model.ts";
import { LONGEST_VIEW } from "../limits.ts";

const upTo = (length: number) => Schema.String.check(Schema.isMaxLength(length));

const Around = Schema.Struct({ before: upTo(32), after: upTo(32) });
export type Around = typeof Around.Type;

export const Anchor = Schema.Struct({
  kind: Schema.Literals(["part", "words"]),
  page: FilePath,
  view: Schema.optionalKey(upTo(LONGEST_VIEW).check(Schema.isPattern(/^($|[?#])/))),
  selector: upTo(4_000),
  tag: upTo(100),
  text: upTo(1_000),
  around: Around,
  width: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 10_000 }))),
});
export type Anchor = typeof Anchor.Type;

const LONGEST_COMMENT = 4_000;
export const CommentText = Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(LONGEST_COMMENT));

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

export class InvalidComment extends Schema.TaggedError<InvalidComment>()("InvalidComment", {}, { httpApiStatus: 422 }) {
  override get message() {
    return `A comment's text needs between 1 and ${LONGEST_COMMENT} characters. Nothing was saved, so send it again.`;
  }
}
