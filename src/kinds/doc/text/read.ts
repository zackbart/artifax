import type { JSONContent } from "@tiptap/core";
import type { List, ListItem, PhrasingContent, RootContent, TableRow } from "mdast";
import { parse, write } from "./markdown.ts";
import { SCHEMA } from "./schema.ts";

type Mark = NonNullable<JSONContent["marks"]>[number];

const BREAK = /^<br\s*\/?>$/i;

const sourceOf = (node: RootContent) => (node.type === "html" ? node.value : write([node]));

const inline = (nodes: ReadonlyArray<PhrasingContent>, marks: ReadonlyArray<Mark> = []): Array<JSONContent> => {
  const marked = (content: JSONContent) => [{ ...content, marks: [...marks] }];
  const inside = (children: ReadonlyArray<PhrasingContent>, mark: Mark) => inline(children, [...marks, mark]);
  return nodes.flatMap((node): Array<JSONContent> => {
    switch (node.type) {
      case "text": {
        const text = node.value.replaceAll(/[ \t]*(?:\r\n?|\n)[ \t]*/g, " ");
        return text === "" ? [] : marked({ type: "text", text });
      }
      case "emphasis":
        return inside(node.children, { type: "italic" });
      case "strong":
        return inside(node.children, { type: "bold" });
      case "delete":
        return inside(node.children, { type: "strike" });
      case "link":
        return inside(node.children, { type: "link", attrs: { href: node.url, title: node.title ?? null } });
      case "inlineCode":
        return inline([{ type: "text", value: node.value }], [...marks, { type: "code" }]);
      case "image":
        return marked({ type: "image", attrs: { src: node.url, alt: node.alt ?? null, title: node.title ?? null } });
      case "break":
        return [{ type: "hardBreak" }];
      default:
        return node.type === "html" && BREAK.test(node.value)
          ? [{ type: "hardBreak" }]
          : marked({ type: "asWrittenInline", attrs: { source: sourceOf(node) } });
    }
  });
};

const startsWithText = (content: Array<JSONContent>) =>
  content[0]?.type === "paragraph" ? content : [{ type: "paragraph" }, ...content];

const EMPTY_TASK = /^\[([ x])\]$/i;

const asTask = (item: ListItem) => {
  if (typeof item.checked === "boolean") return { checked: item.checked, children: item.children };
  const [first, ...rest] = item.children;
  const [only, another] = first?.type === "paragraph" ? first.children : [];
  const [, mark] = (another === undefined && only?.type === "text" && EMPTY_TASK.exec(only.value)) || [];
  if (first === undefined || mark === undefined) return undefined;
  return { checked: mark !== " ", children: [{ type: "paragraph" as const, children: [] }, ...rest] };
};

const lists = ({ children, ordered, start }: List): Array<JSONContent> => {
  const found: Array<{ readonly tasks: boolean; readonly items: Array<Pick<ListItem, "checked" | "children">> }> = [];
  for (const item of children) {
    const last = found.at(-1);
    const task = asTask(item);
    const tasks = task !== undefined;
    if (last?.tasks === tasks) last.items.push(task ?? item);
    else found.push({ tasks, items: [task ?? item] });
  }
  return found.map(({ tasks, items }) => ({
    type: tasks ? "taskList" : ordered === true ? "orderedList" : "bulletList",
    ...(ordered === true && !tasks && { attrs: { start: start ?? 1 } }),
    content: items.map((item) => ({
      type: tasks ? "taskItem" : "listItem",
      ...(tasks && { attrs: { checked: item.checked === true } }),
      content: startsWithText(item.children.flatMap(block)),
    })),
  }));
};

const row = ({ children }: TableRow, type: string, width: number, align: ReadonlyArray<string | null>) => ({
  type: "tableRow",
  content: Array.from({ length: width }, (_, index) => ({
    type,
    attrs: { align: align[index] ?? null },
    content: [{ type: "paragraph", content: inline(children[index]?.children ?? []) }],
  })),
});

const block = (node: RootContent): Array<JSONContent> => {
  switch (node.type) {
    case "paragraph":
      return [{ type: "paragraph", content: inline(node.children) }];
    case "heading":
      return [{ type: "heading", attrs: { level: node.depth }, content: inline(node.children) }];
    case "blockquote":
      return node.children.length === 0
        ? [{ type: "blockquote", content: [{ type: "paragraph" }] }]
        : [{ type: "blockquote", content: node.children.flatMap(block) }];
    case "list":
      return lists(node);
    case "code":
      return [
        {
          type: "codeBlock",
          attrs: { language: [node.lang, node.meta].filter(Boolean).join(" ") || null },
          ...(node.value !== "" && { content: [{ type: "text", text: node.value }] }),
        },
      ];
    case "thematicBreak":
      return [{ type: "horizontalRule" }];
    case "table": {
      const width = Math.max(...node.children.map(({ children }) => children.length));
      return [
        {
          type: "table",
          content: node.children.map((cells, index) =>
            row(cells, index === 0 ? "tableHeader" : "tableCell", width, node.align ?? []),
          ),
        },
      ];
    }
    default:
      return [{ type: "asWritten", attrs: { source: sourceOf(node) } }];
  }
};

export interface Block {
  readonly start: number;
  readonly end: number;
  readonly content: ReadonlyArray<JSONContent>;
}

const lineStart = (text: string, offset: number) => {
  let start = offset;
  while (start > 0 && text[start - 1] !== "\n" && text[start - 1] !== "\r") start -= 1;
  return start;
};

export const readBlocks = (text: string): ReadonlyArray<Block> =>
  parse(text).children.map((node) => ({
    start: lineStart(text, node.position?.start.offset ?? 0),
    end: node.position?.end.offset ?? 0,
    content: block(node),
  }));

export const readNodes = (content: ReadonlyArray<JSONContent>) => content.map((node) => SCHEMA.nodeFromJSON(node));
