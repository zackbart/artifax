import type { Root, RootContent } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown, gfmToMarkdown } from "mdast-util-gfm";
import { toMarkdown } from "mdast-util-to-markdown";
import { gfm } from "micromark-extension-gfm";

export const parse = (text: string): Root =>
  fromMarkdown(text, {
    extensions: [gfm({ singleTilde: false })],
    mdastExtensions: [gfmFromMarkdown()],
  });

const print = (children: ReadonlyArray<RootContent>) =>
  toMarkdown(
    { type: "root", children: [...children] },
    {
      bullet: "-",
      rule: "-",
      listItemIndent: "one",
      extensions: [gfmToMarkdown({ tablePipeAlign: false })],
    },
  ).replace(/[ \t\r\n]+$/, "");

export const keyOf = (value: unknown) =>
  JSON.stringify(value, (key, part: unknown) =>
    key === "position" || part === null || part === undefined
      ? undefined
      : typeof part === "object" && !Array.isArray(part)
        ? Object.fromEntries(Object.entries(part).toSorted(([a], [b]) => (a < b ? -1 : 1)))
        : part,
  );

const meaning = (text: string) => keyOf(parse(text));

const ESCAPE = /\\([!-/:-@[-`{-~])/g;

const lightened = (text: string) => {
  const escapes = [...new Set([...text.matchAll(ESCAPE)].map(([escape]) => escape))];
  const addresses = (all: string) => all.replaceAll(/<(https?:\/\/[^<>\s]+)>/g, "$1");
  const everything = (all: string) => addresses(all.replaceAll(ESCAPE, "$1"));
  if (everything(text) === text) return text;
  const wanted = meaning(text);
  const means = (lighter: string) => meaning(lighter) === wanted;
  if (means(everything(text))) return everything(text);
  return [...escapes.map((escape) => (all: string) => all.replaceAll(escape, () => escape.slice(1))), addresses].reduce(
    (current, attempt) => (means(attempt(current)) ? attempt(current) : current),
    text,
  );
};

export const withLinks = <Tree extends RootContent>(tree: Tree): Tree => {
  const root: Root = { type: "root", children: [tree] };
  for (const { transforms } of gfmFromMarkdown()) for (const transform of transforms ?? []) transform(root);
  return tree;
};

export const write = (children: ReadonlyArray<RootContent>) => lightened(print(children));
