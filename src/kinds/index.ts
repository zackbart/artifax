import type { MainFile } from "../artifacts/main-file.ts";
import type { Kind } from "./kind.ts";
import { page } from "./page.ts";
import { slides } from "./slides/kind.ts";

export const KINDS: Record<MainFile, Kind> = { "index.html": page, "deck.json": slides };

const ALL = Object.values(KINDS);

export const PUT_IN_PAGES = ALL.flatMap(({ assets }) => assets);
export const GUIDES = ALL.map(({ guide }) => guide).join("\n\n");
export const mayBeMade = (path: string) => ALL.some(({ makes }) => makes.includes(path));
