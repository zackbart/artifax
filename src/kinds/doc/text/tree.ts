import type { Mark, Node } from "@tiptap/pm/model";
import type {
  AlignType,
  BlockContent,
  Heading,
  List,
  ListItem,
  PhrasingContent,
  RootContent,
  TableCell,
  TableRow,
} from "mdast";
import { keyOf, withLinks } from "./markdown.ts";

interface Leaf {
  readonly node: Node;
  readonly text: string | undefined;
  readonly marks: ReadonlyArray<Mark>;
}

const HUGGED = ["bold", "italic", "strike"];

const isCode = ({ marks }: Leaf) => marks.some(({ type }) => type.name === "code");

const spacesOutside = (leaves: ReadonlyArray<Leaf>, name: string): Array<Leaf> => {
  const has = (leaf: Leaf | undefined) => leaf?.marks.some(({ type }) => type.name === name) === true;
  const without = (leaf: Leaf, text: string) =>
    text === "" ? [] : [{ ...leaf, text, marks: leaf.marks.filter(({ type }) => type.name !== name) }];
  return leaves.flatMap((leaf, index) => {
    const { text } = leaf;
    if (text === undefined || isCode(leaf) || !has(leaf)) return [leaf];
    const opens = !has(leaves[index - 1]);
    const closes = !has(leaves[index + 1]);
    const start = opens ? text.length - text.trimStart().length : 0;
    const end = closes ? Math.max(start, text.trimEnd().length) : text.length;
    const middle = text.slice(start, end);
    return [
      ...without(leaf, text.slice(0, start)),
      ...(middle === "" ? [] : [{ ...leaf, text: middle }]),
      ...without(leaf, text.slice(end)),
    ];
  });
};

const settled = (leaves: ReadonlyArray<Leaf>) => {
  let current = leaves;
  for (let round = 0; round <= HUGGED.length; round += 1) current = HUGGED.reduce(spacesOutside, current);
  return current;
};

const trimStart = (text: string) => text.replace(/^[ \t\r\n]+/, "");
const trimEnd = (text: string) => text.replace(/[ \t\r\n]+$/, "");

const isGap = (leaf: Leaf) =>
  leaf.node.type.name === "hardBreak" || (leaf.text !== undefined && trimStart(leaf.text) === "" && !isCode(leaf));

const trimmed = (leaves: ReadonlyArray<Leaf>): ReadonlyArray<Leaf> => {
  const start = leaves.findIndex((leaf) => !isGap(leaf));
  if (start === -1) return [];
  const kept = leaves.slice(start, leaves.findLastIndex((leaf) => !isGap(leaf)) + 1);
  const tidied = kept.map((leaf, index) => {
    if (leaf.text === undefined || isCode(leaf)) return leaf;
    const isAfterBreak = kept[index - 1]?.node.type.name === "hardBreak";
    const isBeforeBreak = kept[index + 1]?.node.type.name === "hardBreak";
    const startless = index === 0 || isAfterBreak ? trimStart(leaf.text) : leaf.text;
    return { ...leaf, text: index === kept.length - 1 || isBeforeBreak ? trimEnd(startless) : startless };
  });
  return tidied.filter(({ text }) => text !== "");
};

const attr = (holder: Node | Mark, name: string) => {
  const value: unknown = holder.attrs[name];
  return value === null || value === undefined ? undefined : String(value);
};

const leafOf = ({ node, text }: Leaf, lineBreak: PhrasingContent): PhrasingContent => {
  if (text !== undefined) {
    return isCode({ node, text, marks: node.marks })
      ? { type: "inlineCode", value: text }
      : { type: "text", value: text };
  }
  if (node.type.name === "hardBreak") return lineBreak;
  if (node.type.name === "image") {
    return { type: "image", url: attr(node, "src") ?? "", alt: attr(node, "alt"), title: attr(node, "title") };
  }
  return { type: "html", value: attr(node, "source") ?? "" };
};

const wrap = (mark: Mark, children: Array<PhrasingContent>): PhrasingContent => {
  if (mark.type.name === "bold") return { type: "strong", children };
  if (mark.type.name === "italic") return { type: "emphasis", children };
  if (mark.type.name === "strike") return { type: "delete", children };
  return {
    type: "link",
    url: attr(mark, "href") ?? "",
    title: attr(mark, "title"),
    children: children as Extract<PhrasingContent, { type: "link" }>["children"],
  };
};

const isLink = ({ type }: Mark) => type.name === "link";

const joined = (nodes: ReadonlyArray<PhrasingContent>) =>
  nodes.reduce<Array<PhrasingContent>>((all, node) => {
    const last = all.at(-1);
    if (last?.type === "text" && node.type === "text") {
      all[all.length - 1] = { type: "text", value: last.value + node.value };
    } else all.push(node);
    return all;
  }, []);

const nest = (leaves: ReadonlyArray<Leaf>, lineBreak: PhrasingContent): Array<PhrasingContent> => {
  const nested: Array<PhrasingContent> = [];
  for (let at = 0; at < leaves.length;) {
    const leaf = leaves[at]!;
    const reach = (mark: Mark) => {
      let end = at;
      while (leaves[end]?.marks.some((other) => other.eq(mark)) === true) end += 1;
      return end;
    };
    const [widest] = leaf.marks
      .filter(({ type }) => type.name !== "code")
      .map((mark) => ({ mark, end: reach(mark) }))
      .toSorted((a, b) => b.end - a.end || Number(isLink(a.mark)) - Number(isLink(b.mark)));
    if (widest === undefined) {
      nested.push(leafOf(leaf, lineBreak));
      at += 1;
      continue;
    }
    const inside = leaves
      .slice(at, widest.end)
      .map((one) => ({ ...one, marks: one.marks.filter((mark) => !mark.eq(widest.mark)) }));
    nested.push(wrap(widest.mark, nest(inside, lineBreak)));
    at = widest.end;
  }
  return joined(nested);
};

const BREAK: PhrasingContent = { type: "break" };
const BREAK_IN_CELL: PhrasingContent = { type: "html", value: "<br>" };
const SPACE: PhrasingContent = { type: "text", value: " " };

const inline = (parent: Node, lineBreak: PhrasingContent = BREAK) => {
  const leaves = parent.children.map((node) => ({
    node,
    text: node.text?.replaceAll(/\s*\n\s*/g, " "),
    marks: node.type.name === "hardBreak" ? [] : node.marks,
  }));
  return nest(trimmed(settled(leaves)), lineBreak);
};

export const isBlank = (node: Node) => node.type.name === "paragraph" && inline(node).length === 0;

const inside = (node: Node) => node.children.filter((child) => !isBlank(child)).map(plainTreeOf) as Array<BlockContent>;

const canFollowText = (node: BlockContent | undefined): boolean => {
  if (node?.type !== "list" || (node.ordered === true && node.start !== 1)) return false;
  const [first] = node.children[0]?.children ?? [];
  return first !== undefined && (first.type !== "list" || canFollowText(first));
};

const emptyTask = (isDone: boolean): BlockContent => ({
  type: "paragraph",
  children: [{ type: "html", value: isDone ? "[x]" : "[ ]" }],
});

const item = (node: Node): ListItem => {
  const children = inside(node);
  const isDone = node.attrs["checked"] === true;
  const isTask = node.type.name === "taskItem";
  const isEmptyTask = isTask && (node.firstChild === null || isBlank(node.firstChild));
  const all = isEmptyTask ? [emptyTask(isDone), ...children] : children;
  return {
    type: "listItem",
    spread: !all.slice(1).every((child) => canFollowText(child as BlockContent)),
    ...(isTask && !isEmptyTask && { checked: isDone }),
    children: all,
  };
};

const list = (node: Node): List => ({
  type: "list",
  ordered: node.type.name === "orderedList",
  ...(node.type.name === "orderedList" && { start: Number(node.attrs["start"] ?? 1) }),
  spread: false,
  children: node.children.map(item),
});

const cell = (node: Node): TableCell => ({
  type: "tableCell",
  children: node.children.flatMap((child) => inline(child, BREAK_IN_CELL)),
});

const row = (node: Node): TableRow => ({ type: "tableRow", children: node.children.map(cell) });

const code = (node: Node): RootContent => {
  const [lang, ...meta] = (attr(node, "language") ?? "").split(" ");
  return { type: "code", lang: lang || null, meta: meta.join(" ") || null, value: node.textContent };
};

const plainTreeOf = (node: Node): RootContent => {
  switch (node.type.name) {
    case "paragraph":
      return { type: "paragraph", children: inline(node) };
    case "heading":
      return {
        type: "heading",
        depth: Number(node.attrs["level"]) as Heading["depth"],
        children: joined(inline(node, SPACE)),
      };
    case "blockquote":
      return { type: "blockquote", children: inside(node) };
    case "bulletList":
    case "orderedList":
    case "taskList":
      return list(node);
    case "listItem":
    case "taskItem":
      return item(node);
    case "codeBlock":
      return code(node);
    case "horizontalRule":
      return { type: "thematicBreak" };
    case "table":
      return {
        type: "table",
        align: (node.firstChild?.children ?? []).map((head) => (attr(head, "align") ?? null) as AlignType),
        children: node.children.map(row),
      };
    case "tableRow":
      return row(node);
    case "tableCell":
    case "tableHeader":
      return cell(node);
    default:
      return { type: "html", value: attr(node, "source") ?? "" };
  }
};

export const treeOf = (node: Node) => withLinks(plainTreeOf(node));

const isRow = ({ type }: Node) => type.name === "tableRow";

const known = new WeakMap<Node, string>();

export const meaningOf = (node: Node) => {
  const found =
    known.get(node) ??
    keyOf([node.type.name, isRow(node) && node.firstChild?.type.name, node.attrs["align"], treeOf(node)]);
  known.set(node, found);
  return found;
};
