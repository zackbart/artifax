import { fileOf, partOf } from "./anchor.ts";
import type { FromPage, Rect } from "./messages.ts";
import { visiblePart } from "./visible.ts";
import { textNodes } from "./words.ts";

const KEEPS_SPACES = /^(?:pre|break)/;

const isBlank = ({ data }: Text) => data.trim() === "";

const rangeAround = (node: Text) => {
  const range = document.createRange();
  range.selectNodeContents(node);
  return range;
};

const linesOf = (node: Text) => [...rangeAround(node).getClientRects()];

const isUnder = (node: Text, { clientX, clientY }: MouseEvent) =>
  linesOf(node).some(
    ({ left, right, top, bottom }) => clientX >= left && clientX <= right && clientY >= top && clientY <= bottom,
  );

const isLevelWith = (node: Text, { clientY }: MouseEvent) =>
  linesOf(node).some(({ top, bottom }) => clientY >= top && clientY <= bottom);

const onlyTextIn = (element: Element) => {
  let only: Text | undefined;
  for (const node of textNodes(element)) {
    if (isBlank(node)) continue;
    if (only !== undefined) return undefined;
    only = node;
  }
  return only;
};

const textAt = (event: MouseEvent) => {
  const { target } = event;
  if (!(target instanceof Element) || target === document.documentElement) return undefined;
  const own = [...textNodes(target)].filter((node) => node.parentNode === target && !isBlank(node));
  return own.find((node) => isUnder(node, event)) ?? own.find((node) => isLevelWith(node, event)) ?? onlyTextIn(target);
};

const shownBy = (node: Text, element: Element) =>
  KEEPS_SPACES.test(getComputedStyle(element).whiteSpace) ? node.data.trim() : node.data.replaceAll(/\s+/g, " ").trim();

export const startWriting = (page: string, send: (message: FromPage) => void) => {
  let held: { readonly node: Text; readonly was: string } | undefined;
  let lastRect = "";

  const outline = (node: Text | undefined) => {
    const rect: Rect | null = node === undefined ? null : visiblePart(rangeAround(node));
    const text = JSON.stringify(rect);
    if (text === lastRect) return;
    lastRect = text;
    send({ artifax: "hover", rect });
  };

  return {
    isHolding: () => held !== undefined,
    follow: () => {
      if (held !== undefined) outline(held.node);
    },
    point: (event: MouseEvent) => outline(textAt(event)),
    choose: (event: MouseEvent) => {
      const node = textAt(event);
      const element = node?.parentElement;
      if (node === undefined || element == null) return;
      held = { node, was: node.data };
      const same = [...textNodes(partOf(element) ?? document.body)].filter(({ data }) => data === node.data);
      const words = { page: fileOf(page, element), words: node.data, nth: same.indexOf(node), of: same.length };
      send({ artifax: "chosen", words, shown: shownBy(node, element) });
      lastRect = "";
      outline(node);
    },
    attempt: (text: string) => {
      if (held === undefined) return;
      const [before = "", after = ""] = [/^\s*/.exec(held.was)?.[0], /\s*$/.exec(held.was)?.[0]];
      held.node.data = before + text.trim() + after;
      outline(held.node);
    },
    letGo: (keep: boolean) => {
      if (held !== undefined && !keep) held.node.data = held.was;
      held = undefined;
      outline(undefined);
    },
  };
};

export type Writing = ReturnType<typeof startWriting>;
