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

const touchesChangedList = (units: ReadonlyArray<Unit>, at: number, step: 1 | -1): boolean => {
  const next = units[at + step];
  if (next === undefined || !isList(next.nodes[0])) return false;
  return next.index === undefined || touchesChangedList(units, at + step, step);
};

const partsOf = (nodes: ReadonlyArray<Node>, known: Known) => {
  const units = unitsOf(nodes, known).map((unit, at, all) =>
    isList(unit.nodes[0]) && (touchesChangedList(all, at, 1) || touchesChangedList(all, at, -1))
      ? { ...unit, index: undefined }
      : unit,
  );
  const parts: Array<Unit> = [];
  for (const unit of units) {
    const last = parts.at(-1);
    if (last !== undefined && last.index === undefined && isList(last.nodes[0]) && isList(unit.nodes[0])) {
      parts[parts.length - 1] = { index: undefined, nodes: [...last.nodes, ...unit.nodes] };
    } else parts.push(unit);
  }
  return parts;
};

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
  const isRight = parts.every(({ index }, at) => {
    if (index !== undefined || (at > 0 && parts[at - 1]!.index === undefined)) return true;
    const end = parts.findIndex((part, place) => place > at && part.index !== undefined);
    const around = hasDefinitions ? pieces : pieces.slice(Math.max(0, at - 1), end === -1 ? undefined : end + 1);
    return saysTheSame(
      textOf(around),
      around.flatMap((piece) => piece.nodes),
    );
  });
  return { isRight, known: { before: parts[0]?.index === 0 ? known.before : "", pieces } };
};

const textOf = (pieces: ReadonlyArray<Piece>) => pieces.map(({ source, after }) => source + after).join("");

export interface Written {
  readonly text: string;
  readonly known: Known;
}

export const writeDoc = (doc: Node, from: Known = NOTHING): Written => {
  const nodes = contentOf(doc);
  const first = compose(nodes, from);
  const { known } = first.isRight ? first : compose(nodes, NOTHING);
  return { text: known.before + textOf(known.pieces), known };
};
