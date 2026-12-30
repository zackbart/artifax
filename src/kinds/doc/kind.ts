import type { JSONContent } from "@tiptap/core";
import { DOC_PATH, ENTRY_PATH } from "../../artifacts/main-file.ts";
import { LONGEST_DOC } from "../../limits.ts";
import { type Kind, pathsOf, viewOfPage } from "../kind.ts";
import { problemsIn } from "../problems.ts";
import { textAsHtml } from "./html.ts";
import { docPage } from "./page.ts";
import { readBlocks } from "./text/read.ts";

const SCRIPT = "/doc.js";
const LOOK = "/doc.css";
const PAGE_WIDTH = 1000;
const MOST_NAMED = 5;
const LONGEST_NAMED = 60;

const contentOf = (texts: ReadonlyMap<string, string>) =>
  readBlocks(texts.get(DOC_PATH) ?? "").flatMap(({ content }) => content);

const shownAsCode = (content: ReadonlyArray<JSONContent>): ReadonlyArray<string> =>
  content.flatMap(({ type, attrs, content: inside = [] }) => [
    ...(type === "asWritten" || type === "asWrittenInline" ? [String(attrs?.["source"])] : []),
    ...shownAsCode(inside),
  ]);

const HOLDS_WORDS = ["paragraph", "heading", "codeBlock"];

const wordsOf = ({ type = "", text, attrs, content = [] }: JSONContent): string => {
  if (text !== undefined) return text;
  if (type === "image") return ` ${String(attrs?.["alt"] ?? "")} `;
  if (type === "asWritten" || type === "asWrittenInline") return String(attrs?.["source"]);
  return type === "hardBreak" ? " " : content.map(wordsOf).join(HOLDS_WORDS.includes(type) ? "" : " ");
};

const short = (source: string) => {
  const line = source.replaceAll(/\s+/g, " ");
  return line.length > LONGEST_NAMED ? `${line.slice(0, LONGEST_NAMED)}…` : line;
};

export const doc: Kind = {
  guide: `For a doc, ${DOC_PATH} is Markdown: headings, lists, checklists like "- [ ] Call them", tables, links, quotes, code and pictures saved as files. artifax shows it as a clean page with the title on top, so start with the first words, not the title. People write in it too, right on the page. HTML and footnotes don't work and show as code. Pick this when it's mostly words that people will read, comment on and keep changing.`,
  assets: [SCRIPT, LOOK],
  editor: SCRIPT,
  makes: [ENTRY_PATH],
  make: ({ artifact, texts }) =>
    docPage({ title: artifact.title, look: LOOK, path: DOC_PATH, html: textAsHtml(contentOf(texts)) }),
  sources: () => [DOC_PATH],
  isFragment: () => false,
  isHidden: (path) => path === DOC_PATH,
  view: (_, { width = PAGE_WIDTH }) => viewOfPage(ENTRY_PATH, width),
  words: ({ texts }) => contentOf(texts).map(wordsOf).join(" "),
  problems: async (opened) => {
    if ((opened.texts.get(DOC_PATH) ?? "").length > LONGEST_DOC) {
      return [`${DOC_PATH} is too long for people to write in. Split it into more than one doc.`];
    }
    const content = contentOf(opened.texts);
    const [first] = content;
    const inPage = await problemsIn(DOC_PATH, new Response(textAsHtml(content)), new Set(pathsOf(opened)));
    return [
      ...(first?.type === "heading" && first.attrs?.["level"] === 1
        ? [`${DOC_PATH} starts with a big heading, but the title is already shown on top. Take the heading out.`]
        : []),
      ...shownAsCode(content)
        .slice(0, MOST_NAMED)
        .map((source) => `${DOC_PATH} has something people see as code: ${short(source)} Write it in plain Markdown.`),
      ...inPage,
    ];
  },
};
