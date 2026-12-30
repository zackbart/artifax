import { defaultTreeAdapter, parseFragment } from "parse5";
import type { Words } from "../artifacts/model.ts";
import { shownIn, textNodesIn } from "../kinds/shown-text.ts";

const TAG_START = /<[a-z/!?]/i;
const SPACE = String.raw`(?:\s|&(?:nbsp|#0*(?:9|10|13|32|160)|#x0*(?:9|a|d|20|a0));)+`;
const SPACE_BEFORE = new RegExp(`^${SPACE}`, "i");
const SPACE_AFTER = new RegExp(`${SPACE}$`, "i");

const saysExactly = (source: string, words: string) => {
  const { childNodes } = parseFragment(source);
  const [only] = childNodes;
  return childNodes.length === 1 && only !== undefined && defaultTreeAdapter.isTextNode(only) && only.value === words;
};

const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");

export const findWords = (source: string, isFragment: boolean, { words, nth, of }: Words) => {
  const same = [...textNodesIn(shownIn(source, isFragment))].filter(({ value }) => value === words);
  const place = same.length === of ? same[nth]?.sourceCodeLocation : undefined;
  if (place == null || words.trim() === "") return undefined;
  const [written = ""] = source.slice(place.startOffset, place.endOffset).split(TAG_START, 1);
  const start = place.startOffset + (SPACE_BEFORE.exec(written)?.[0].length ?? 0);
  const end = place.startOffset + written.length - (SPACE_AFTER.exec(written)?.[0].length ?? 0);
  if (!saysExactly(source.slice(start, end), words.trim())) return undefined;
  return (to: string) => source.slice(0, start) + escape(to) + source.slice(end);
};
