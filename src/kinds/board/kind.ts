import { Result } from "effect";
import { ENTRY_PATH } from "../../artifacts/main-file.ts";
import { type Box, isHtml, type Kind, PAGE_WIDTH, pathsOf, readerOf, screenHeight, viewOfPage } from "../kind.ts";
import { problemsIn } from "../problems.ts";
import { Board, type Item } from "./model.ts";
import { boardPage } from "./page.ts";

const BOARD_PATH = "board.json";
const SCRIPT = "/board.js";
const LOOK = "/board.css";
const IN_DESIGNS = "/design.js";

const EXAMPLE = JSON.stringify({
  rows: [
    {
      title: "Home page",
      note: "Two directions",
      items: [
        { file: "home-a.html", title: "A, quiet", note: "Leads with the price" },
        { file: "home-a.html", title: "A on a phone", width: 390 },
        { file: "shots/today.png", title: "Today", width: 600 },
      ],
    },
  ],
} satisfies Board);

const read = readerOf(Board, BOARD_PATH);

const filesOn = ({ rows }: Board) => new Set(rows.flatMap(({ items }) => items.map(({ file }) => file)));

const remarksOn = ({ id, width, height, needsWidth, needsHeight }: Box, items: ReadonlyArray<Item>) => {
  const name = `${id} at ${width} wide`;
  const hasHeight = items.some(
    (item) => item.file === id && (item.width ?? PAGE_WIDTH) === width && item.height !== undefined,
  );
  const fix = hasHeight
    ? `leave its height out of ${BOARD_PATH}`
    : "stop sizing things in it with vh, which makes it grow with the screen";
  return [
    ...(needsWidth > width + 1 ? [`${name} needs ${needsWidth}, so people have to scroll sideways.`] : []),
    ...(needsHeight > height + 1
      ? [`${name} shows only the top ${height} of its ${needsHeight} pixels. To show all of it, ${fix}.`]
      : []),
  ];
};

export const board: Kind = {
  guide: `For a design board, ${BOARD_PATH} lays out designs side by side to compare, like this: ${EXAMPLE}. Each item is a whole HTML page, a picture or a video, and artifax places the rows, zooms and opens them, so don't build any of that. Show the same page at more than one width to check it on a phone. A page is 1440 wide unless you give a width. The board shows all of a design, however long it is; give a height only to show just the top. Don't size anything in a design with vh, because then the board can only show its first screen. Use title and note to say what's different about each one. Keep what designs share, such as brand.css, in one file they all link to.`,
  assets: [SCRIPT, LOOK, IN_DESIGNS],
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
  scriptInFramedPages: IN_DESIGNS,
  view: ({ texts }, { path = ENTRY_PATH, width }) => {
    const found = read(texts.get(BOARD_PATH));
    const items = Result.isSuccess(found) ? found.success.rows.flatMap((row) => row.items) : [];
    if (path === ENTRY_PATH) {
      return {
        ...viewOfPage(path, width ?? 1600),
        hide: ".controls",
        boxes: "iframe[data-artifax-page]",
        drawsPagesInside: true,
        remarks: ({ boxes }) => boxes.flatMap((box) => remarksOn(box, items)),
      };
    }
    const shown = items.find(
      (item) => item.file === path && (item.width ?? PAGE_WIDTH) === (width ?? item.width ?? PAGE_WIDTH),
    );
    const wide = width ?? shown?.width ?? PAGE_WIDTH;
    const tall = shown?.height ?? screenHeight(wide);
    const view = viewOfPage(path, wide, tall);
    return {
      ...view,
      remarks: (seen) => [
        ...view.remarks(seen),
        ...(shown !== undefined && seen.height > tall + 1
          ? [
              `The board shows the top ${tall} of this design's ${seen.height} pixels. To show all of it, leave its height out of ${BOARD_PATH}.`,
            ]
          : []),
      ],
    };
  },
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
