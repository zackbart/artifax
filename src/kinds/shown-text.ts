import { type DefaultTreeAdapterTypes, defaultTreeAdapter, html, parse, parseFragment } from "parse5";

type Node = DefaultTreeAdapterTypes.Node;
type TextNode = DefaultTreeAdapterTypes.TextNode;

const NOT_SHOWN = ["script", "style", "noscript", "template"];
const INSIDE_A_WORD = ["b", "em", "font", "i", "mark", "s", "small", "strong", "sub", "sup", "u", "wbr"];

const childrenOf = (node: Node) => ("childNodes" in node && !NOT_SHOWN.includes(node.nodeName) ? node.childNodes : []);

export const textNodesIn = function* (node: Node): Generator<TextNode> {
  for (const child of childrenOf(node)) {
    if (defaultTreeAdapter.isTextNode(child)) yield child;
    else yield* textNodesIn(child);
  }
};

const bodyOf = (source: string) => {
  const page = parse(source, { sourceCodeLocationInfo: true });
  const root = childrenOf(page).find(({ nodeName }) => nodeName === "html");
  return childrenOf(root ?? page).find(({ nodeName }) => nodeName === "body") ?? page;
};

const fragmentOf = (source: string) =>
  parseFragment(defaultTreeAdapter.createElement("section", html.NS.HTML, []), source, {
    sourceCodeLocationInfo: true,
  });

export const shownIn = (source: string, isFragment: boolean): Node =>
  isFragment ? fragmentOf(source) : bodyOf(source);

const readAloud = (node: Node): string => {
  const inside = childrenOf(node)
    .map((child) => (defaultTreeAdapter.isTextNode(child) ? child.value : readAloud(child)))
    .join("");
  return INSIDE_A_WORD.includes(node.nodeName) ? inside : ` ${inside} `;
};

export const wordsShownIn = (source: string, isFragment = false) => readAloud(shownIn(source, isFragment));
