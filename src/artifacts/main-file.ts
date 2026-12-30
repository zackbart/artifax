export const KIND_NAMES = {
  "index.html": "page",
  "deck.json": "slides",
  "brand.json": "brand kit",
  "board.json": "design board",
} as const;

export type MainFile = keyof typeof KIND_NAMES;

export const MAIN_FILES = Object.keys(KIND_NAMES) as ReadonlyArray<MainFile>;
export const ENTRY_PATH: MainFile = "index.html";

export const isMainFile = (path: string): path is MainFile => path in KIND_NAMES;
