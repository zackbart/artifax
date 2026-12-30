import type { Around } from "../comments/model.ts";

const NOT_SHOWN = "script, style, noscript, template";
const REACH = 32;

export interface Letters {
  readonly text: string;
  readonly nodes: ReadonlyArray<Text>;
  readonly offsets: ReadonlyArray<number>;
}

export interface Span {
  readonly start: number;
  readonly end: number;
}

export const withoutSpaces = (text: string) => text.replaceAll(/\s+/g, "");
const tidy = (text: string) => text.replaceAll(/\s+/g, " ").trim();
const cut = (text: string, start: number, end: number) => text.slice(start, end).replaceAll(/^\p{Cs}|\p{Cs}$/gu, "");

export const textNodes = function* (root: Node) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (node instanceof Text && node.parentElement?.closest(NOT_SHOWN) === null) yield node;
  }
};

export const lettersIn = (root: Node): Letters => {
  const nodes: Array<Text> = [];
  const offsets: Array<number> = [];
  let text = "";
  for (const node of textNodes(root)) {
    for (let offset = 0; offset < node.data.length; offset += 1) {
      const letter = node.data.charAt(offset);
      if (letter.trim() === "") continue;
      text += letter;
      nodes.push(node);
      offsets.push(offset);
    }
  }
  return { text, nodes, offsets };
};

const LONGEST_PART = 200;
const LABELS = ["alt", "aria-label", "title", "placeholder"];

const everyWordOf = (element: Element) => {
  let words = "";
  for (const node of textNodes(element)) {
    words += ` ${node.data}`;
    if (words.length > 1_000) break;
  }
  return tidy(words) || tidy(LABELS.map((name) => element.getAttribute(name)).find(Boolean) ?? "");
};

export const wordsOf = (element: Element) => cut(everyWordOf(element), 0, LONGEST_PART);

export const says = (element: Element, text: string) => {
  const now = withoutSpaces(everyWordOf(element));
  const before = withoutSpaces(text);
  return text.length < LONGEST_PART - 1 ? now === before : now.startsWith(before);
};

export const wordsIn = (range: Range, root: Element) => {
  let words = "";
  for (const node of textNodes(root)) {
    if (!range.intersectsNode(node)) continue;
    const start = node === range.startContainer ? range.startOffset : 0;
    const end = node === range.endContainer ? range.endOffset : node.data.length;
    words += node.data.slice(start, end);
  }
  return cut(tidy(words), 0, 1_000);
};

const firstThat = (count: number, isPast: (index: number) => boolean) => {
  let [low, high] = [0, count];
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (isPast(middle)) high = middle;
    else low = middle + 1;
  }
  return low;
};

export const spanOf = ({ nodes, offsets }: Letters, range: Range): Span => {
  const side = (index: number, further: number) => range.comparePoint(nodes[index]!, offsets[index]! + further);
  const start = firstThat(nodes.length, (index) => side(index, 0) !== -1);
  return {
    start,
    end: Math.max(
      start,
      firstThat(nodes.length, (index) => side(index, 1) === 1),
    ),
  };
};

export const aroundOf = ({ text }: Letters, { start, end }: Span): Around => ({
  before: cut(text, Math.max(0, start - REACH), start),
  after: cut(text, end, end + REACH),
});

const PAGE_EDGE = "\n";

const sharedStart = (a: string, b: string) => {
  let length = 0;
  while (length < REACH && a.charAt(length) === b.charAt(length)) length += 1;
  return length;
};

const sharedEnd = (a: string, b: string) => {
  let length = 0;
  while (length < REACH && a.at(-1 - length) === b.at(-1 - length)) length += 1;
  return length;
};

export const likeness = (a: Around, b: Around) =>
  sharedEnd(a.before.padStart(REACH, PAGE_EDGE), b.before.padStart(REACH, PAGE_EDGE)) +
  sharedStart(a.after.padEnd(REACH, PAGE_EDGE), b.after.padEnd(REACH, PAGE_EDGE));

export const EXACT_PLACE = 2 * REACH;
export const SAME_PLACE = EXACT_PLACE - 2;
export const SAME_SIDE = REACH;
export const LIKELY_PLACE = REACH / 2;

const positionsOf = function* (text: string, wanted: string) {
  if (wanted === "") return;
  for (let at = text.indexOf(wanted); at !== -1; at = text.indexOf(wanted, at + 1)) yield at;
};

export const spansOf = ({ text }: Letters, words: string): Array<Span> => {
  const wanted = withoutSpaces(words);
  return [...positionsOf(text, wanted)].map((start) => ({ start, end: start + wanted.length }));
};

export const wereReplaced = ({ text }: Letters, words: string, { before, after }: Around) => {
  const wanted = withoutSpaces(words);
  const isTelling = (side: string) => side.length >= LIKELY_PLACE;
  return (
    (isTelling(before) && [...positionsOf(text, before)].some((at) => !text.startsWith(wanted, at + before.length))) ||
    (isTelling(after) && [...positionsOf(text, after)].some((at) => !text.slice(0, at).endsWith(wanted)))
  );
};

export const rangeOf = ({ nodes, offsets }: Letters, { start, end }: Span) => {
  const range = document.createRange();
  range.setStart(nodes[start]!, offsets[start]!);
  range.setEnd(nodes[end - 1]!, offsets[end - 1]! + 1);
  return range;
};
