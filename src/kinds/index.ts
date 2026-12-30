import type { MainFile } from "../artifacts/main-file.ts";
import { board } from "./board/kind.ts";
import { brand } from "./brand/kind.ts";
import { doc } from "./doc/kind.ts";
import type { Kind } from "./kind.ts";
import { page } from "./page.ts";
import { research } from "./research/kind.ts";
import { slides } from "./slides/kind.ts";

export const KINDS: Record<MainFile, Kind> = {
  "index.html": page,
  "deck.json": slides,
  "brand.json": brand,
  "board.json": board,
  "doc.md": doc,
  "research.json": research,
};

const ALL = Object.values(KINDS);

export const PUT_IN_PAGES = ALL.flatMap(({ assets }) => assets);
export const GUIDES = ALL.map(({ guide }) => guide).join("\n\n");
export const mayBeMade = (path: string) => ALL.some(({ makes }) => makes.includes(path));
