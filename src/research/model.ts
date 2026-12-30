import { Schema } from "effect";

export const Value = Schema.Union([Schema.String, Schema.Finite, Schema.Null]);

export const Rows = Schema.Struct({
  columns: Schema.Array(Schema.String),
  rows: Schema.Array(Schema.Record(Schema.String, Value)),
  stoppedEarly: Schema.optionalKey(Schema.Boolean).annotate({
    description: "There was more than fits. Ask for less: fewer columns, a WHERE, or LIMIT and OFFSET.",
  }),
});
export type Rows = typeof Rows.Type;

const Column = Schema.Struct({ name: Schema.String, type: Schema.String });
export type Column = typeof Column.Type;

export const Table = Schema.Struct({
  name: Schema.String,
  rows: Schema.Int,
  columns: Schema.Array(Column),
  problem: Schema.optionalKey(Schema.String).annotate({ description: "Why it can't be read" }),
});
export type Table = typeof Table.Type;

export const Page = Schema.Struct({
  columns: Schema.Array(Schema.String),
  rows: Schema.Array(Schema.Array(Value)),
  prints: Schema.Array(Schema.String),
  hasMore: Schema.Boolean,
});
export type Page = typeof Page.Type;

export const StoredFile = Schema.Struct({ path: Schema.String, size: Schema.Int, type: Schema.String });
export type StoredFile = typeof StoredFile.Type;

export const Folder = Schema.Struct({
  folders: Schema.Array(Schema.Struct({ path: Schema.String, files: Schema.Int })),
  files: Schema.Array(StoredFile),
  next: Schema.optionalKey(Schema.String).annotate({
    description: "There are more. List again with this as after.",
  }),
});
export type Folder = typeof Folder.Type;

export const Contents = Schema.Struct({ tables: Schema.Array(Table), files: Schema.Int });
export type Contents = typeof Contents.Type;

export const Sharing = Schema.Struct({
  hasPage: Schema.Boolean,
  problems: Schema.Array(Schema.String),
  queries: Schema.Array(Schema.Struct({ name: Schema.String, columns: Schema.Array(Schema.String) })),
  files: Schema.Array(Schema.Struct({ path: Schema.String, files: Schema.Int })),
});
export type Sharing = typeof Sharing.Type;

export class ResearchRefused extends Schema.TaggedError<ResearchRefused>()(
  "ResearchRefused",
  { message: Schema.String },
  { httpApiStatus: 400 },
) {}
