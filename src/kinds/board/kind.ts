import { Result } from "effect";
import { ENTRY_PATH } from "../../artifacts/main-file.ts";
import {
  type Box,
  isHtml,
  type Kind,
  PAGE_WIDTH,
  pathsOf,
  readerOf,
  savedIn,
  screenHeight,
  viewOfPage,
} from "../kind.ts";
import { problemsIn } from "../problems.ts";
import { wordsShownIn } from "../shown-text.ts";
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
        { file: "story.html", title: "Story", width: 1080, height: 1920 },
      ],
    },
  ],
} satisfies Board);

const SIZES = `Take the size from where the design will be used, and ask if that isn't clear. A website is 1440 wide, and 390 for a phone, with no height: the board shows all of it, however long. Give a height only to things with a fixed shape: iPhone app 402 by 874, Android app 412 by 915, Instagram post 1080 by 1350, story or reel 1080 by 1920, App Store screenshot 1320 by 2868, Google Play banner 1024 by 500, link preview 1200 by 630, Letter page 816 by 1056, A4 page 794 by 1123, slide 1920 by 1080. Anything else gets its real size, and print is 96 pixels to the inch.`;

const read = readerOf(Board, BOARD_PATH);

const filesOn = ({ rows }: Board) => new Set(rows.flatMap(({ items }) => items.map(({ file }) => file)));

const remarksOn = ({ id, width, height, needsWidth, needsHeight }: Box, items: ReadonlyArray<Item>) => {
  const name = `${id} at ${width} wide`;
  const hasHeight = items.some(
    (item) => item.file === id && (item.width ?? PAGE_WIDTH) === width && item.height !== undefined,
  );
  const fix = hasHeight
    ? `make it fit, or leave its height out of ${BOARD_PATH} if it can be any length`
    : "stop sizing things in it with vh, which makes it grow with the screen";
  return [
    ...(needsWidth > width + 1 ? [`${name} needs ${needsWidth}, so people have to scroll sideways.`] : []),
    ...(needsHeight > height + 1
      ? [`${name} shows only the top ${height} of its ${needsHeight} pixels. To show all of it, ${fix}.`]
      : []),
  ];
};

export const board: Kind = {
  guide: `For a design board, ${BOARD_PATH} lays out designs side by side to compare, like this: ${EXAMPLE}. Each item is a whole HTML page, a picture or a video, and artifax places the rows, zooms and opens them, so don't build any of that. Show the same page at more than one width to check it on a phone. ${SIZES} Don't size anything with vh in a design without a height, because then the board can only show its first screen. Use title and note to say what's different about each one. Keep what designs share in one CSS file they all link to, or attach a brand kit with brandId so every design gets its live colors, fonts and logos automatically.`,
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
              `The board shows the top ${tall} of this design's ${seen.height} pixels. To show all of it, make it fit, or leave its height out of ${BOARD_PATH} if it can be any length.`,
            ]
          : []),
      ],
    };
  },
  words: ({ texts }) => {
    const found = read(texts.get(BOARD_PATH));
    if (Result.isFailure(found)) return "";
    const labels = found.success.rows.flatMap(({ title, note, items }) => [
      title,
      note,
      ...items.flatMap((item) => [item.title, item.note]),
    ]);
    const designs = [...filesOn(found.success)].filter(isHtml).map((path) => wordsShownIn(texts.get(path) ?? ""));
    return [...labels, ...designs].join(" ");
  },
  problems: async (opened) => {
    const saved = new Set(pathsOf(opened));
    const available = savedIn(opened);
    const pages = [...opened.texts].filter(([path]) => isHtml(path));
    const inPages = await Promise.all(pages.map(([path, html]) => problemsIn(path, new Response(html), available)));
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
