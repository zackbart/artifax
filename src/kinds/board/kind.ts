import { Result } from "effect";
import { ENTRY_PATH } from "../../artifacts/main-file.ts";
import { isHtml, type Kind, pathsOf, readerOf } from "../kind.ts";
import { problemsIn } from "../problems.ts";
import { Board } from "./model.ts";
import { boardPage } from "./page.ts";

const BOARD_PATH = "board.json";
const SCRIPT = "/board.js";
const LOOK = "/board.css";

const EXAMPLE = JSON.stringify({
  rows: [
    {
      title: "Home page",
      note: "Two directions",
      items: [
        { file: "home-a.html", title: "A, quiet", height: 2400 },
        { file: "home-a.html", title: "A on a phone", width: 390 },
        { file: "shots/today.png", title: "Today", width: 600 },
      ],
    },
  ],
} satisfies Board);

const read = readerOf(Board, BOARD_PATH);

const filesOn = ({ rows }: Board) => new Set(rows.flatMap(({ items }) => items.map(({ file }) => file)));

export const board: Kind = {
  guide: `For a design board, ${BOARD_PATH} lays out designs side by side to compare, like this: ${EXAMPLE}. Each item is a whole HTML page, a picture or a video, and artifax places the rows, zooms and opens them, so don't build any of that. Show the same page at more than one width to check it on a phone. A page is 1440 wide unless you give a width. Give the height of the whole design to show all of it, and then don't size anything in it with vh. Keep what designs share, such as brand.css, in one file they all link to.`,
  assets: [SCRIPT, LOOK],
  makes: [ENTRY_PATH],
  make: ({ artifact, texts }) => {
    const found = read(texts.get(BOARD_PATH));
    const board = Result.isSuccess(found) ? found.success : undefined;
    return boardPage({ title: artifact.title, look: LOOK, script: SCRIPT, board });
  },
  sources: () => [BOARD_PATH],
  isFragment: () => false,
  isHidden: (path, main) => {
    if (path === BOARD_PATH) return true;
    if (path === ENTRY_PATH || !isHtml(path)) return false;
    const found = read(main);
    return Result.isFailure(found) || !filesOn(found.success).has(path);
  },
  holdsPages: true,
  problems: async (opened) => {
    const saved = new Set(pathsOf(opened));
    const pages = [...opened.texts].filter(([path]) => isHtml(path));
    const inPages = await Promise.all(pages.map(([path, html]) => problemsIn(path, new Response(html), saved)));
    const found = read(opened.texts.get(BOARD_PATH));
    if (Result.isFailure(found)) {
      return [`${found.failure} Until then the board looks empty. Write it like this: ${EXAMPLE}`, ...inPages.flat()];
    }
    const shown = filesOn(found.success);
    return [
      ...[...shown]
        .filter((file) => !saved.has(file))
        .map((file) => `${BOARD_PATH} shows ${file}, which isn't saved. Save it or take it out.`),
      ...[...saved]
        .filter((path) => isHtml(path) && !shown.has(path))
        .map((path) => `${path} isn't on the board, so people with a public link can't open it. Show it or remove it.`),
      ...inPages.flat(),
    ];
  },
};
