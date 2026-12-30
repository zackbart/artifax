import { Schema } from "effect";

export const Excerpt = Schema.Array(Schema.Struct({ text: Schema.String, isMatch: Schema.Boolean }));
export type Excerpt = typeof Excerpt.Type;
