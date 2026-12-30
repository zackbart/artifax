const NOT_SHOWN = "script, style, noscript, template";
const AROUND = 32;

interface Letters {
  readonly text: string;
  readonly nodes: ReadonlyArray<Text>;
  readonly offsets: ReadonlyArray<number>;
}

export const withoutSpaces = (text: string) => text.replaceAll(/\s+/g, "");
export const tidy = (text: string) => text.replaceAll(/\s+/g, " ").trim();

const textNodes = function* (root: Node) {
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

export const wordsOf = (element: Element) => {
  let words = "";
  for (const node of textNodes(element)) {
    words += ` ${node.data}`;
    if (words.length > 1_000) break;
  }
  const label = ["alt", "aria-label", "title", "placeholder"].map((name) => element.getAttribute(name));
  return (tidy(words) || tidy(label.find(Boolean) ?? "")).slice(0, 200);
};

const sharedLength = (a: string, b: string) => {
  let length = 0;
  while (length < a.length && length < b.length && a.charAt(length) === b.charAt(length)) length += 1;
  return length;
};

const reversed = (text: string) => [...text].reverse().join("");

export const surroundings = (letters: Letters, range: Range) => {
  const isInside = (index: number) => {
    const node = letters.nodes[index];
    const offset = letters.offsets[index];
    return node !== undefined && offset !== undefined && range.comparePoint(node, offset) === 0;
  };
  const start = letters.nodes.findIndex((node, index) => range.intersectsNode(node) && isInside(index));
  if (start === -1) return undefined;
  const length = withoutSpaces(range.toString()).length;
  return {
    before: letters.text.slice(Math.max(0, start - AROUND), start),
    after: letters.text.slice(start + length, start + length + AROUND),
  };
};

export const findWords = (
  letters: Letters,
  text: string,
  around: { readonly before: string; readonly after: string },
  home: Element | null,
) => {
  const wanted = withoutSpaces(text);
  if (wanted === "") return undefined;
  let best: { readonly at: number; readonly score: number } | undefined;
  for (let at = letters.text.indexOf(wanted); at !== -1; at = letters.text.indexOf(wanted, at + 1)) {
    const before = letters.text.slice(Math.max(0, at - AROUND), at);
    const after = letters.text.slice(at + wanted.length, at + wanted.length + AROUND);
    const node = letters.nodes[at];
    const isHome = home !== null && node !== undefined && home.contains(node);
    const score =
      sharedLength(reversed(before), reversed(around.before)) + sharedLength(after, around.after) + (isHome ? 16 : 0);
    if (best === undefined || score > best.score) best = { at, score };
  }
  if (best === undefined) return undefined;
  const last = best.at + wanted.length - 1;
  const range = document.createRange();
  range.setStart(letters.nodes[best.at]!, letters.offsets[best.at]!);
  range.setEnd(letters.nodes[last]!, letters.offsets[last]! + 1);
  return range;
};
