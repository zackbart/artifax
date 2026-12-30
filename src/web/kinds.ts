import type { MainFile } from "../artifacts/main-file.ts";

export const KIND_LABELS: Record<MainFile, string | undefined> = {
  "index.html": undefined,
  "deck.json": "Slides",
  "brand.json": "Brand kit",
  "board.json": "Design board",
  "doc.md": "Doc",
};
