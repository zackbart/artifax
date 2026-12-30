import type { Anchor } from "../comments/model.ts";
import { findWords, lettersIn, surroundings, tidy, withoutSpaces, wordsOf } from "./words.ts";

export interface Found {
  readonly target: Element | Range;
  readonly changed: boolean;
}

const isOnly = (selector: string, element: Element) => {
  const matches = document.querySelectorAll(selector);
  return matches.length === 1 && matches[0] === element;
};

const step = (element: Element) => {
  const tag = CSS.escape(element.localName);
  const twins = [...(element.parentElement?.children ?? [])].filter((other) => other.localName === element.localName);
  return twins.length > 1 ? `${tag}:nth-of-type(${twins.indexOf(element) + 1})` : tag;
};

const selectorFor = (element: Element) => {
  const steps: Array<string> = [];
  for (let current: Element | null = element; current !== null; current = current.parentElement) {
    const named = current.id === "" ? "" : `#${CSS.escape(current.id)}`;
    if (named !== "" && isOnly(named, current)) return [named, ...steps].join(" > ");
    steps.unshift(step(current));
  }
  return steps.join(" > ");
};

const WHOLE_PAGE = ["html", "body"];

const hasWords = (element: Element, text: string) => text === "" || wordsOf(element) === text;

export const describeElement = (page: string, element: Element): Anchor =>
  WHOLE_PAGE.includes(element.localName)
    ? { page, selector: "body", tag: "body", text: "" }
    : { page, selector: selectorFor(element), tag: element.localName, text: wordsOf(element) };

export const describeWords = (page: string, range: Range): Anchor | undefined => {
  const around = surroundings(lettersIn(document.body), range);
  const container = range.commonAncestorContainer;
  const element = container instanceof Element ? container : container.parentElement;
  if (around === undefined || element === null) return undefined;
  return { ...describeElement(page, element), text: tidy(range.toString()).slice(0, 1_000), around };
};

const query = (selector: string) => {
  try {
    return document.querySelector(selector);
  } catch {
    return null;
  }
};

export const locate = (anchor: Anchor): Found | undefined => {
  const element = query(anchor.selector);
  const home = element?.localName === anchor.tag ? element : null;
  if (anchor.around !== undefined) {
    const range = findWords(lettersIn(document.body), anchor.text, anchor.around, home);
    if (range !== undefined) return { target: range, changed: false };
    return home === null ? undefined : { target: home, changed: true };
  }
  if (home !== null && hasWords(home, anchor.text)) return { target: home, changed: false };
  const twins = anchor.text === "" ? [] : [...document.getElementsByTagName(anchor.tag)];
  const moved = twins.find((twin) => hasWords(twin, anchor.text));
  if (moved !== undefined) return { target: moved, changed: false };
  return home === null ? undefined : { target: home, changed: true };
};

export const stillThere = ({ target, changed }: Found, anchor: Anchor) => {
  if (changed) return false;
  if (target instanceof Element) return target.isConnected && hasWords(target, anchor.text);
  return target.startContainer.isConnected && withoutSpaces(target.toString()) === withoutSpaces(anchor.text);
};
