import type { Node } from "@tiptap/pm/model";
import { write } from "./markdown.ts";
import { readBlocks, readNodes } from "./read.ts";
import { isBlank, meaningOf, treeOf } from "./tree.ts";

interface Piece {
  readonly source: string;
  readonly after: string;
  readonly nodes: ReadonlyArray<Node>;
}

export interface Known {
  readonly before: string;
  readonly pieces: ReadonlyArray<Piece>;
}

const isList = (node: Node | undefined) => node?.type.name.endsWith("List") === true;

export const contentOf = (parent: Node) => parent.children.filter((node) => !isBlank(node));

let lastRead: { readonly text: string; readonly known: Known } | undefined;

const read = (text: string) => {
  if (lastRead?.text !== text) lastRead = { text, known: readAll(text) };
  return lastRead.known;
};

const readAll = (text: string): Known => {
  const blocks = readBlocks(text);
  return {
    before: text.slice(0, blocks[0]?.start ?? 0),
    pieces: blocks.map(({ start, end, content }, index) => ({
      source: text.slice(start, end),
      after: text.slice(end, blocks[index + 1]?.start ?? text.length),
      nodes: readNodes(content),
    })),
  };
};

export const nodesIn = (text: string) => read(text).pieces.flatMap(({ nodes }) => nodes);

export const recognize = (text: string, doc: Node): Known => {
  const { before, pieces } = read(text);
  const nodes = contentOf(doc);
  const found: Array<Piece> = [];
  let at = 0;
  for (const piece of pieces) {
    const wanted = piece.nodes.filter((node) => !isBlank(node)).map(meaningOf);
    const isAt = (place: number) =>
      wanted.every(
        (meaning, index) => nodes[place + index] !== undefined && meaningOf(nodes[place + index]!) === meaning,
      );
    const place = nodes.findIndex((_, index) => index >= at && isAt(index));
    if (place === -1) continue;
    at = place + wanted.length;
    found.push({ ...piece, nodes: nodes.slice(place, at) });
  }
  return { before, pieces: found };
};

export const saysTheSame = (text: string, nodes: ReadonlyArray<Node>) => {
  const read = nodesIn(text).filter((node) => !isBlank(node));
  return read.length === nodes.length && read.every((node, index) => meaningOf(node) === meaningOf(nodes[index]!));
};

interface Unit {
  readonly nodes: ReadonlyArray<Node>;
  readonly index: number | undefined;
}

const unitsOf = (nodes: ReadonlyArray<Node>, { pieces }: Known) => {
  const starts = new Map(pieces.map((piece, index) => [piece.nodes[0], index]));
  const units: Array<Unit> = [];
  for (let at = 0; at < nodes.length;) {
    const index = starts.get(nodes[at]);
    const own = index === undefined ? [] : pieces[index]!.nodes;
    const isKept = own.length > 0 && own.every((node, offset) => nodes[at + offset] === node);
    const unit = isKept ? { nodes: own, index } : { nodes: [nodes[at]!], index: undefined };
    units.push(unit);
    at += unit.nodes.length;
  }
  return units;
};

const partsOf = (nodes: ReadonlyArray<Node>, known: Known) => {
  const units = unitsOf(nodes, known);
  const parts: Array<Unit> = [];
  for (let at = 0; at < units.length;) {
    let end = at;
    while (isList(units[end]?.nodes[0])) end += 1;
    const run = units.slice(at, Math.max(end, at + 1));
    const isChangedList = run.length > 1 && run.some(({ index }) => index === undefined);
    if (isChangedList) parts.push({ index: undefined, nodes: run.flatMap((unit) => [...unit.nodes]) });
    else parts.push(...run);
    at += run.length;
  }
  return parts;
};

const MOST_ATTEMPTS = 4;
const NOTHING: Known = { before: "", pieces: [] };

const compose = (nodes: ReadonlyArray<Node>, known: Known) => {
  const parts = partsOf(nodes, known);
  const pieces = parts.map(({ index, nodes: own }, at): Piece => {
    const next = parts[at + 1];
    const old = index === undefined ? undefined : known.pieces[index];
    const keepsGap =
      index !== undefined && (next === undefined ? index === known.pieces.length - 1 : next.index === index + 1);
    return {
      nodes: own,
      source: old?.source ?? write(own.map(treeOf)),
      after: old !== undefined && keepsGap ? old.after : next === undefined ? "\n" : "\n\n",
    };
  });
  const hasDefinitions = nodes.some(({ type }) => type.name === "asWritten");
  const isKeptAfter = (at: number) =>
    parts[at]!.index !== undefined && parts[at]!.index === (parts[at - 1]?.index ?? -1) + 1;
  const changedJoins = parts.flatMap((_, at) => (isKeptAfter(at) ? [] : [at]));
  const wrong = new Set<number>();
  let isRight = true;
  for (let next = 0; next < changedJoins.length; next += 1) {
    const from = Math.max(0, changedJoins[next]! - 1);
    while (changedJoins[next + 1] === changedJoins[next]! + 1) next += 1;
    const until = changedJoins[next]! + 1;
    const around = hasDefinitions ? pieces : pieces.slice(from, until + 1);
    const nodesAround = around.flatMap((piece) => piece.nodes);
    if (saysTheSame(textOf(around), nodesAround)) continue;
    isRight = false;
    const kept = parts.slice(from, until).flatMap(({ index }) => index ?? []);
    for (const index of kept.length > 0 ? kept : [parts[until]?.index ?? []].flat()) wrong.add(index);
  }
  return { isRight, wrong, known: { before: parts[0]?.index === 0 ? known.before : "", pieces } };
};

const textOf = (pieces: ReadonlyArray<Piece>) => pieces.map(({ source, after }) => source + after).join("");

export interface Written {
  readonly text: string;
  readonly known: Known;
}

const without = ({ before, pieces }: Known, wrong: ReadonlySet<number>): Known => ({
  before,
  pieces: pieces.map((piece, index) => (wrong.has(index) ? { ...piece, nodes: [] } : piece)),
});

export const writeDoc = (doc: Node, from: Known = NOTHING): Written => {
  const nodes = contentOf(doc);
  let keeping = from;
  let made = compose(nodes, keeping);
  for (let attempt = 0; !made.isRight && attempt < MOST_ATTEMPTS && made.wrong.size > 0; attempt += 1) {
    keeping = without(keeping, made.wrong);
    made = compose(nodes, keeping);
  }
  const { known } = made.isRight ? made : compose(nodes, NOTHING);
  return { text: known.before + textOf(known.pieces), known };
};
