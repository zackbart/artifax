import type { Anchor, Around } from "../comments/model.ts";
import {
  aroundOf,
  EXACT_PLACE,
  type Letters,
  lettersIn,
  likeness,
  LIKELY_PLACE,
  rangeOf,
  SAME_PLACE,
  SAME_SIDE,
  says,
  spanOf,
  spansOf,
  wereReplaced,
  withoutSpaces,
  wordsIn,
  wordsOf,
} from "./words.ts";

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

const INSIDE = " > ";

const selectorFor = (element: Element) => {
  const steps: Array<string> = [];
  for (let current: Element | null = element; current !== null; current = current.parentElement) {
    const named = current.id === "" ? "" : `#${CSS.escape(current.id)}`;
    if (named !== "" && isOnly(named, current)) return [named, ...steps].join(INSIDE);
    steps.unshift(step(current));
  }
  return steps.join(INSIDE);
};

const isPosition = (selector: string) => selector.includes(INSIDE);

const WHOLE_PAGE = ["html", "body"];

const aroundElement = (letters: Letters, element: Element): Around => {
  const range = document.createRange();
  range.selectNode(element);
  return aroundOf(letters, spanOf(letters, range));
};

const FILE_MARK = "data-artifax-file";

export const partsOf = () =>
  [...document.querySelectorAll(`main > [${FILE_MARK}]`)].map((part) => part.getAttribute(FILE_MARK) ?? "");

export const framesOf = () =>
  [...document.querySelectorAll("iframe[data-artifax-page]")].map(
    (frame) => frame.getAttribute("data-artifax-page") ?? "",
  );

export const partOf = (element: Element) => element.closest(`main > [${FILE_MARK}]`);

export const fileOf = (page: string, element: Element) => partOf(element)?.getAttribute(FILE_MARK) ?? page;

export const viewNow = () => location.search + location.hash;

const decoded = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

const isStart = (hash: string) => /^(#!?\/?|#top)?$/i.test(hash);
const isPlaceOnPage = (hash: string) => isStart(hash) || document.getElementById(decoded(hash.slice(1))) !== null;

export const isInView = ({ view }: Anchor) => {
  if (view === undefined || view === viewNow()) return true;
  const [, query, hash = ""] = /^([^#]*)(.*)$/s.exec(view) ?? [];
  return query === location.search && isPlaceOnPage(hash) && isPlaceOnPage(location.hash);
};

export const describePart = (page: string, element: Element): Anchor =>
  WHOLE_PAGE.includes(element.localName)
    ? { kind: "part", page, selector: "body", tag: "body", text: "", around: { before: "", after: "" } }
    : {
        kind: "part",
        page: fileOf(page, element),
        selector: selectorFor(element),
        tag: element.localName,
        text: wordsOf(element),
        around: aroundElement(lettersIn(document.body), element),
      };

export const describeWords = (page: string, range: Range): Anchor | undefined => {
  const container = range.commonAncestorContainer;
  const element = container instanceof Element ? container : container.parentElement;
  if (element === null) return undefined;
  const text = wordsIn(range, element);
  if (text === "") return undefined;
  const letters = lettersIn(document.body);
  return {
    kind: "words",
    page: fileOf(page, element),
    selector: selectorFor(element),
    tag: element.localName,
    text,
    around: aroundOf(letters, spanOf(letters, range)),
  };
};

const query = (selector: string) => {
  try {
    return document.querySelector(selector);
  } catch {
    return null;
  }
};

const isDistinctive = (text: string) => withoutSpaces(text).length >= 16;

const bestOf = <A extends { readonly score: number }>(options: ReadonlyArray<A>) =>
  options.reduce<A | undefined>(
    (best, option) => (best === undefined || option.score > best.score ? option : best),
    undefined,
  );

const locatePart = (letters: Letters, { selector, tag, text, around }: Anchor): Found | undefined => {
  const element = query(selector);
  if (element !== null && !isPosition(selector))
    return { target: element, changed: text !== "" && !says(element, text) };
  const home = element?.localName === tag ? element : undefined;
  const asChanged = home && { target: home, changed: true };
  if (text === "") return home && { target: home, changed: false };

  const score = (part: Element) => likeness(aroundElement(letters, part), around);
  const homeScore = home === undefined ? -1 : score(home);
  if (home !== undefined && homeScore === EXACT_PLACE && says(home, text)) return { target: home, changed: false };
  const saying = [...document.getElementsByTagName(tag)].filter((part) => says(part, text));
  const best = bestOf(saying.map((target) => ({ target, score: score(target) })));
  if (best === undefined) return asChanged;
  const isUnmistakable = saying.length === 1 && isDistinctive(text);
  if (home !== undefined && homeScore >= best.score) {
    if (saying.includes(home)) return { target: home, changed: false };
    if (homeScore >= SAME_SIDE || !isUnmistakable) return asChanged;
  }
  return best.score >= LIKELY_PLACE || isUnmistakable ? { target: best.target, changed: false } : asChanged;
};

const locateWords = (letters: Letters, { selector, tag, text, around }: Anchor): Found | undefined => {
  const element = query(selector);
  const isNamed = element !== null && !isPosition(selector);
  const home = isNamed || element?.localName === tag ? element : null;
  const saying = spansOf(letters, text)
    .map((span) => ({
      span,
      score: likeness(aroundOf(letters, span), around),
      isHome: home?.contains(letters.nodes[span.start]!) ?? false,
    }))
    .filter(({ isHome }) => isHome || !isNamed);
  const best = bestOf(saying.toSorted((a, b) => Number(b.isHome) - Number(a.isHome)));
  const isOnlyOne = saying.length === 1 && (saying[0]?.isHome === true || isDistinctive(text));
  if (
    best !== undefined &&
    (best.score >= SAME_PLACE || (!wereReplaced(letters, text, around) && (best.score >= LIKELY_PLACE || isOnlyOne)))
  ) {
    return { target: rangeOf(letters, best.span), changed: false };
  }
  return home === null ? undefined : { target: home, changed: true };
};

export const readPage = () => {
  const letters = lettersIn(document.body);
  return (anchor: Anchor) => (anchor.kind === "words" ? locateWords : locatePart)(letters, anchor);
};

export const stillThere = ({ target, changed }: Found, { text }: Anchor) => {
  if (changed) return false;
  if (target instanceof Element) return target.isConnected && (text === "" || says(target, text));
  return target.startContainer.isConnected && withoutSpaces(target.toString()) === withoutSpaces(text);
};
