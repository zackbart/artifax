import type { Excerpt } from "./model.ts";

const LETTER = String.raw`[\p{L}\p{N}\p{M}]`;
const NOT_LETTERS = String.raw`[^\p{L}\p{N}\p{M}]+`;
const MOST_LOOKED_AT = 200;
const LENGTH = 180;
const BEFORE = 50;

export const plain = (words: string) =>
  words
    .normalize("NFC")
    .replaceAll(/[\s\p{Cc}]+/gu, " ")
    .trim();

export const wordsWanted = (wanted: string) =>
  plain(wanted)
    .split(/[\s"]+/)
    .filter((word) => /[\p{L}\p{N}]/u.test(word));

const folded = (text: string) =>
  text
    .replaceAll(/[\u0080-\uffff]/g, (letter) => letter.normalize("NFD").charAt(0).toLowerCase().charAt(0))
    .toLowerCase();

const patternFor = (wanted: ReadonlyArray<string>) => {
  const each = wanted.map(
    (word) =>
      folded(word)
        .match(new RegExp(`${LETTER}+`, "gu"))
        ?.join(NOT_LETTERS) ?? "",
  );
  return new RegExp(`(?<!${LETTER})(${each.join("|")})${LETTER}*`, "gu");
};

export const excerptOf = (text: string, wanted: ReadonlyArray<string>): Excerpt | undefined => {
  const matches = folded(text)
    .matchAll(patternFor(wanted))
    .take(MOST_LOOKED_AT)
    .map(({ index, 0: all, 1: word }) => ({ start: index, end: index + all.length, word }))
    .toArray();
  const shownFrom = (start: number) =>
    new Set(
      matches.filter((match) => match.start >= start && match.end <= start + LENGTH - BEFORE).map(({ word }) => word),
    ).size;
  const [best] = matches
    .map(({ start }) => ({ start, shows: shownFrom(start) }))
    .toSorted((a, b) => b.shows - a.shows || a.start - b.start);
  if (best === undefined) return undefined;

  const early = best.start - BEFORE;
  const gap = early <= 0 ? -1 : text.indexOf(" ", early);
  const from = early <= 0 ? 0 : gap === -1 || gap >= best.start ? early : gap + 1;
  const late = from + LENGTH;
  const lastGap = text.lastIndexOf(" ", late);
  const to = late >= text.length ? text.length : lastGap > best.start ? lastGap : late;

  const shown = matches.filter(({ start }) => start >= from && start < to);
  const parts = shown.flatMap(({ start, end }, index) => [
    { text: text.slice(shown[index - 1]?.end ?? from, start), isMatch: false },
    { text: text.slice(start, Math.min(end, to)), isMatch: true },
  ]);
  return [
    { text: from > 0 ? "…" : "", isMatch: false },
    ...parts,
    { text: text.slice(shown.at(-1)?.end ?? to, to) + (to < text.length ? "…" : ""), isMatch: false },
  ].filter((part) => part.text !== "");
};
