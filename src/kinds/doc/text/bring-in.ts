import type { Node } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";
import { contentOf } from "./doc.ts";
import { changesBetween } from "./merge.ts";
import { isBlank, meaningOf } from "./tree.ts";

type Edit = (tr: Transaction) => unknown;

interface Placed {
  readonly node: Node;
  readonly at: number;
}

const placedIn = (parent: Node, start: number) => {
  const placed: Array<Placed> = [];
  parent.forEach((node, offset) => {
    if (!isBlank(node)) placed.push({ node, at: start + offset });
  });
  return placed;
};

const endOf = ({ node, at }: Placed) => at + node.nodeSize;

const retype = ({ node, at }: Placed, wanted: Node): ReadonlyArray<Edit> => {
  const from = node.content.findDiffStart(wanted.content);
  if (from === null) return [];
  const { a, b } = node.content.findDiffEnd(wanted.content)!;
  const overlap = Math.max(0, from - Math.min(a, b));
  return [(tr) => tr.replace(at + 1 + from, at + 1 + a + overlap, wanted.slice(from, b + overlap))];
};

const isLikeEnough = (node: Node, wanted: Node) => {
  if (node.type !== wanted.type || node.isLeaf) return false;
  if (node.isTextblock) return true;
  if (contentOf(node).length === 0 || contentOf(wanted).length === 0) return false;
  if (node.type.name === "table") return node.firstChild!.childCount === wanted.firstChild!.childCount;
  return isBlank(node.firstChild!) === isBlank(wanted.firstChild!);
};

const change = (old: Placed, wanted: Node): ReadonlyArray<Edit> => {
  const { node, at } = old;
  if (!isLikeEnough(node, wanted)) return [(tr) => tr.replaceWith(at, endOf(old), wanted)];
  return [
    ...(node.hasMarkup(wanted.type, wanted.attrs)
      ? []
      : [(tr: Transaction) => tr.setNodeMarkup(at, null, wanted.attrs)]),
    ...(node.isTextblock ? retype(old, wanted) : editsIn(node, at + 1, contentOf(wanted))),
  ];
};

const editsIn = (parent: Node, start: number, wanted: ReadonlyArray<Node>): ReadonlyArray<Edit> => {
  const placed = placedIn(parent, start);
  let shift = 0;
  return changesBetween(
    placed.map(({ node }) => meaningOf(node)),
    wanted.map(meaningOf),
  ).flatMap((one) => {
    const old = placed.slice(one.start, one.end);
    const fresh = wanted.slice(one.start + shift, one.start + shift + one.lines.length);
    shift += fresh.length - old.length;
    const both = Math.min(old.length, fresh.length);
    const last = placed[one.start + both - 1];
    const added = fresh.slice(both);
    return [
      ...old.slice(0, both).flatMap((place, index) => change(place, fresh[index]!)),
      ...old.slice(both).map(
        (place): Edit =>
          (tr) =>
            tr.delete(place.at, endOf(place)),
      ),
      ...(added.length === 0 ? [] : [(tr: Transaction) => tr.insert(last === undefined ? start : endOf(last), added)]),
    ];
  });
};

export const bringIn = (tr: Transaction, nodes: ReadonlyArray<Node>) => {
  const { schema } = tr.doc.type;
  const wanted = nodes.filter((node) => !isBlank(node)).map((node) => schema.nodeFromJSON(node.toJSON()));
  if (wanted.length === 0) return tr.replaceWith(0, tr.doc.content.size, schema.nodes["paragraph"]!.create());
  for (const edit of editsIn(tr.doc, 0, wanted).toReversed()) edit(tr);
  return tr;
};
