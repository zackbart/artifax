export const KIND_NAMES = {
  "index.html": "page",
  "deck.json": "slides",
  "brand.json": "brand kit",
  "board.json": "design board",
  "doc.md": "doc",
  "research.json": "research",
} as const;

export type MainFile = keyof typeof KIND_NAMES;

export const MAIN_FILES = Object.keys(KIND_NAMES) as ReadonlyArray<MainFile>;
export const ENTRY_PATH: MainFile = "index.html";
export const BRAND_PATH: MainFile = "brand.json";
export const DOC_PATH: MainFile = "doc.md";
export const RESEARCH_PATH: MainFile = "research.json";

export const isMainFile = (path: string): path is MainFile => path in KIND_NAMES;

export const mayHold = (main: MainFile, path: string) =>
  !isMainFile(path) || path === main || (main === RESEARCH_PATH && path === ENTRY_PATH);
