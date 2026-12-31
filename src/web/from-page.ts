import { BIGGEST_FILE, LONGEST_DOC, LONGEST_VIEW } from "../limits.ts";
import type { Words } from "../artifacts/model.ts";
import type { DocState, FromPage, Place, Rect } from "../bridge/messages.ts";
import type { Anchor } from "../comments/model.ts";

type Fields = Record<string, unknown>;

const MOST_PLACES = 1_000;
const LONGEST_WORDS = 100_000;
const DOC_STATES: ReadonlyArray<unknown> = ["saved", "saving", "failed"] satisfies ReadonlyArray<DocState>;

const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null;

const isText = (value: unknown, longest: number): value is string =>
  typeof value === "string" && value.length <= longest;

const isRect = (value: unknown): value is Rect =>
  isFields(value) && [value["x"], value["y"], value["width"], value["height"]].every(Number.isFinite);

const isRectOrNull = (value: unknown): value is Rect | null => value === null || isRect(value);

const isPlace = (value: unknown): value is Place =>
  isFields(value) &&
  isText(value["id"], 100) &&
  typeof value["changed"] === "boolean" &&
  typeof value["hidden"] === "boolean" &&
  isRectOrNull(value["rect"]);

const isPaths = (value: unknown): value is ReadonlyArray<string> =>
  Array.isArray(value) && value.length <= MOST_PLACES && value.every((path) => isText(path, 255));

const isCount = (value: unknown) => Number.isInteger(value) && (value as number) >= 0;

const isWords = (value: unknown): value is Words =>
  isFields(value) &&
  isText(value["page"], 255) &&
  isText(value["words"], LONGEST_WORDS) &&
  isCount(value["nth"]) &&
  isCount(value["of"]);

const isAround = (value: unknown) => isFields(value) && isText(value["before"], 32) && isText(value["after"], 32);

const viewIn = (value: unknown) => (isText(value, LONGEST_VIEW) && /^($|[?#])/.test(value) ? value : undefined);

const isAnchor = (value: unknown): value is Anchor =>
  isFields(value) &&
  (value["kind"] === "part" || value["kind"] === "words") &&
  isText(value["page"], 255) &&
  value["view"] === undefined &&
  isText(value["selector"], 4_000) &&
  isText(value["tag"], 100) &&
  isText(value["text"], 1_000) &&
  isAround(value["around"]) &&
  (value["width"] === undefined || (isCount(value["width"]) && value["width"] !== 0));

const isDocState = (value: unknown): value is DocState => DOC_STATES.includes(value);

const readFromDoc = (data: Fields): FromPage | undefined => {
  const { artifax, was, now, title, name, bytes, state } = data;
  if (artifax === "saveDoc" && isText(was, LONGEST_DOC) && isText(now, LONGEST_DOC)) return { artifax, was, now };
  if (artifax === "renameDoc" && isText(title, 200)) return { artifax, title };
  if (artifax === "docState" && isDocState(state)) return { artifax, state };
  if (artifax === "addPicture" && isText(name, 255) && bytes instanceof ArrayBuffer) {
    return bytes.byteLength <= BIGGEST_FILE ? { artifax, name, bytes } : undefined;
  }
  return undefined;
};

export const readFromPage = (data: unknown): FromPage | undefined => {
  if (!isFields(data)) return undefined;
  const { artifax, page, parts, view, places, inFrames, rect, anchor, words, shown } = data;
  if (artifax === "ready" && isText(page, 255) && isPaths(parts))
    return { artifax, page, parts, view: viewIn(view) ?? "" };
  if (artifax === "at") return { artifax, view: viewIn(view) ?? "" };
  if (artifax === "hover" && isRectOrNull(rect)) return { artifax, rect };
  if (artifax === "picked" && isAnchor(anchor)) return { artifax, anchor, view: viewIn(view) };
  if (artifax === "chosen" && isWords(words) && isText(shown, LONGEST_WORDS)) return { artifax, words, shown };
  if (artifax === "cancelled" || artifax === "here" || artifax === "leave") return { artifax };
  if (artifax === "places" && Array.isArray(places) && places.length <= MOST_PLACES && places.every(isPlace)) {
    return { artifax, places, inFrames: inFrames === true };
  }
  return readFromDoc(data);
};
