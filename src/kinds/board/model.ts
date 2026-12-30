import { Schema } from "effect";
import { FilePath } from "../../artifacts/model.ts";
import { isHtml } from "../kind.ts";

const PICTURE = /\.(?:avif|gif|jpe?g|png|svg|webp)$/i;
const VIDEO = /\.(?:mp4|webm)$/i;

export const isVideo = (path: string) => VIDEO.test(path);

const Size = Schema.Int.check(Schema.isBetween({ minimum: 20, maximum: 10_000 }));

const Item = Schema.Struct({
  file: FilePath.check(
    Schema.makeFilter(
      (path: string) =>
        isHtml(path) || PICTURE.test(path) || isVideo(path) || "Show an HTML page, a picture, or an mp4 or webm video",
    ),
  ),
  title: Schema.optionalKey(Schema.String),
  note: Schema.optionalKey(Schema.String),
  width: Schema.optionalKey(Size),
  height: Schema.optionalKey(Size),
});
export type Item = typeof Item.Type;

const Row = Schema.Struct({
  title: Schema.optionalKey(Schema.String),
  note: Schema.optionalKey(Schema.String),
  items: Schema.Array(Item).check(Schema.isMinLength(1)),
});

const MOST_ITEMS = 100;

export const Board = Schema.Struct({
  rows: Schema.Array(Row).check(
    Schema.isMinLength(1),
    Schema.makeFilter(
      (rows: ReadonlyArray<typeof Row.Type>) =>
        rows.reduce((count, { items }) => count + items.length, 0) <= MOST_ITEMS ||
        `A board holds at most ${MOST_ITEMS} items. Start another one for the rest.`,
    ),
  ),
});
export type Board = typeof Board.Type;
