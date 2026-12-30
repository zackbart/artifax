import type { JSONContent } from "@tiptap/core";
import { escapeHtml } from "../kind.ts";

type Attributes = Readonly<Record<string, unknown>>;
type Mark = NonNullable<JSONContent["marks"]>[number];

const SAFE_ADDRESS = /^(?:(?:https?|mailto|tel):|[^:]*$|[^:]*[/?#])/i;

const tag = (name: string, attributes: Attributes = {}) => {
  const written = Object.entries(attributes).flatMap(([key, value]) =>
    value === undefined || value === null ? [] : [` ${key}="${escapeHtml(String(value))}"`],
  );
  return `<${name}${written.join("")}>`;
};

const around = (name: string, inside: string, attributes?: Attributes) => `${tag(name, attributes)}${inside}</${name}>`;

const MARKS: Readonly<Record<string, (inside: string, attrs: Attributes) => string>> = {
  bold: (inside) => around("strong", inside),
  italic: (inside) => around("em", inside),
  strike: (inside) => around("s", inside),
  code: (inside) => around("code", inside),
  link: (inside, { href, title }) =>
    around("a", inside, {
      target: "_blank",
      rel: "noopener noreferrer nofollow",
      href: SAFE_ADDRESS.test(String(href)) ? href : "",
      title,
    }),
};

const withMark = (inside: string, { type, attrs = {} }: Mark) => MARKS[type]?.(inside, attrs) ?? inside;

const cell =
  (name: "td" | "th") =>
  (inside: string, { align }: Attributes) =>
    around(name, inside, { style: typeof align === "string" ? `text-align: ${align}` : undefined });

const BLOCKS: Readonly<Record<string, (inside: string, attrs: Attributes) => string>> = {
  paragraph: (inside) => around("p", inside),
  heading: (inside, { level }) => around(`h${Number(level)}`, inside),
  blockquote: (inside) => around("blockquote", inside),
  bulletList: (inside) => around("ul", inside),
  orderedList: (inside, { start }) => around("ol", inside, { start: start === 1 ? undefined : start }),
  taskList: (inside) => around("ul", inside, { "data-type": "taskList" }),
  listItem: (inside) => around("li", inside),
  taskItem: (inside, { checked }) =>
    around(
      "li",
      `<label>${tag("input", { type: "checkbox", checked: checked === true ? "checked" : undefined })}<span></span></label><div>${inside}</div>`,
      { "data-checked": checked === true, "data-type": "taskItem" },
    ),
  codeBlock: (inside, { language }) =>
    around("pre", around("code", inside, { class: typeof language === "string" ? `language-${language}` : undefined })),
  horizontalRule: () => tag("hr"),
  table: (inside) => around("table", around("tbody", inside)),
  tableRow: (inside) => around("tr", inside),
  tableHeader: cell("th"),
  tableCell: cell("td"),
  hardBreak: () => tag("br"),
  image: (_, { src, alt, title }) => tag("img", { src, alt, title }),
  asWritten: (_, { source }) => around("pre", escapeHtml(String(source)), { class: "as-written" }),
  asWrittenInline: (_, { source }) => around("code", escapeHtml(String(source)), { class: "as-written" }),
};

const nodeAsHtml = ({ type = "", attrs = {}, content = [], marks = [], text }: JSONContent): string => {
  const own = text === undefined ? (BLOCKS[type]?.(textAsHtml(content), attrs) ?? "") : escapeHtml(text);
  return marks.toReversed().reduce(withMark, own);
};

export const textAsHtml = (content: ReadonlyArray<JSONContent>): string => content.map(nodeAsHtml).join("");
