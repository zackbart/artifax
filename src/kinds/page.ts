import { ENTRY_PATH } from "../artifacts/main-file.ts";
import { type Kind, PAGE_WIDTH, pathsOf, viewOfPage } from "./kind.ts";
import { problemsIn } from "./problems.ts";

export const page: Kind = {
  guide: `For a page, ${ENTRY_PATH} is a whole HTML page.`,
  assets: [],
  makes: [],
  make: () => "",
  sources: () => [ENTRY_PATH],
  isFragment: () => false,
  isHidden: () => false,
  view: (_, { path = ENTRY_PATH, width = PAGE_WIDTH }) => viewOfPage(path, width),
  problems: async (opened) => {
    const saved = new Set(pathsOf(opened));
    const found = [...opened.texts].map(([path, html]) => problemsIn(path, new Response(html), saved));
    return (await Promise.all(found)).flat();
  },
};
