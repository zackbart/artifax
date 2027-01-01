import { ENTRY_PATH } from "../../artifacts/main-file.ts";
import { escapeHtml, type Kind, type Opened, parseJson, pathsOf, savedIn, type Seen, type View } from "../kind.ts";
import { problemsIn } from "../problems.ts";
import { wordsShownIn } from "../shown-text.ts";

const DECK_PATH = "deck.json";
const SCRIPT = "/slides.js";
const LOOK = "/slides.css";
const STYLE_PATH = "deck.css";
const MOST_SLIDES = 100;
const SHAPE = `Write it as {"slides":["cover","plan"]}, where each name is a file such as slides/cover.html.`;
const SLIDE_NAME = /^[a-z][a-z0-9-]{0,63}$/;
const SLIDE_FILE = /^slides\/([^/]+)\.html$/;

const fileOf = (slide: string) => `slides/${slide}.html`;

const readOrder = (text: string) => {
  const deck = parseJson(text);
  const listed = typeof deck === "object" && deck !== null && "slides" in deck ? deck.slides : undefined;
  if (!Array.isArray(listed) || listed.length === 0) {
    return { slides: [], problems: [`${DECK_PATH} lists no slides, so the deck is empty. ${SHAPE}`] };
  }
  const isName = (name: unknown): name is string => typeof name === "string" && SLIDE_NAME.test(name);
  const slides = [...new Set(listed.filter(isName))].slice(0, MOST_SLIDES);
  const problems = [
    ...listed
      .filter((name) => !isName(name))
      .map(
        (name) =>
          `${DECK_PATH} lists ${JSON.stringify(name)}, which can't be a slide's name. Use lowercase letters, numbers and dashes, starting with a letter.`,
      ),
    ...(listed.length > MOST_SLIDES
      ? [`${DECK_PATH} lists more than ${MOST_SLIDES} slides. The rest aren't shown.`]
      : []),
  ];
  return { slides, problems };
};

const FILE_MARK = "data-artifax-file";

const composed = (title: string, hasStyle: boolean, slides: ReadonlyArray<readonly [name: string, html: string]>) => {
  const sections = slides.map(
    ([name, html], index) =>
      `<section class="slide" id="${name}" ${FILE_MARK}="${fileOf(name)}" aria-label="Slide ${index + 1}">${html}</section>`,
  );
  const body =
    sections.length === 0 ? '<p class="artifax-empty">This deck has no slides yet.</p>' : sections.join("\n");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>${escapeHtml(title)}</title>
<link rel="stylesheet" href="${LOOK}">${hasStyle ? `\n<link rel="stylesheet" href="${STYLE_PATH}">` : ""}
</head>
<body>
<main>
${body}
</main>
<script src="${SCRIPT}"></script>
</body>
</html>
`;
};

const read = (opened: Opened) => {
  const { artifact, texts } = opened;
  const { slides, problems } = readOrder(texts.get(DECK_PATH) ?? "");
  const written = slides.flatMap((name) => {
    const html = texts.get(fileOf(name));
    return html === undefined ? [] : [[name, html] as const];
  });
  const hasStyle = pathsOf(opened).includes(STYLE_PATH);
  return { slides, problems, written, page: composed(artifact.title, hasStyle, written) };
};

const isWhole = (html: string) => !/<\/?(?:html|head|body|main)[\s>]/i.test(html);

const leftOpen = async (page: string, expected: ReadonlyArray<string>) => {
  const seen: Array<string | null> = [];
  await new HTMLRewriter()
    .on("main > *", {
      element: (element) => {
        seen.push(element.getAttribute(FILE_MARK));
      },
    })
    .transform(new Response(page))
    .arrayBuffer();
  const wrong = expected.findIndex((name, index) => seen[index] !== fileOf(name));
  if (wrong !== -1) return expected[Math.max(0, wrong - 1)];
  return seen.length > expected.length ? expected.at(-1) : undefined;
};

const problems = async (opened: Opened) => {
  const { texts } = opened;
  const { slides, problems: inOrder, written, page } = read(opened);
  const available = savedIn(opened);
  const missing = slides.filter((name) => !texts.has(fileOf(name)));
  const unlisted = [...texts.keys()].filter(
    (path) => SLIDE_FILE.test(path) && !slides.some((name) => fileOf(name) === path),
  );
  const unclosed = await leftOpen(
    page,
    written.map(([name]) => name),
  );
  const inSlides = await Promise.all(
    written.map(([name, html]) => problemsIn(fileOf(name), new Response(html), available, "")),
  );
  return [
    ...inOrder,
    ...missing.map((name) => `${DECK_PATH} lists ${name}, but ${fileOf(name)} isn't saved. Save it or take it out.`),
    ...unlisted.map((path) => `${path} isn't listed in ${DECK_PATH}, so nobody sees it. List it or remove it.`),
    ...written
      .filter(([, html]) => !isWhole(html))
      .map(([name]) => `${fileOf(name)} has html, head, body or main tags. Keep only what goes on the slide.`),
    ...(unclosed === undefined
      ? []
      : [`${fileOf(unclosed)} opens or closes a tag too many, which breaks the slides after it.`]),
    ...inSlides.flat(),
  ];
};

const cutOff = ({ boxes }: Seen) =>
  boxes
    .filter(({ width, height, needsWidth, needsHeight }) => needsWidth > width + 1 || needsHeight > height + 1)
    .map(
      ({ id, needsWidth, needsHeight }) =>
        `${fileOf(id)} is cut off: what's on it needs ${needsWidth} by ${needsHeight}, and a slide is 1920 by 1080. Leave it only if it's decoration.`,
    );

const ALL_SLIDES: View = {
  page: ENTRY_PATH,
  width: 1000,
  height: 1119,
  perPicture: 1119,
  scale: 1,
  hide: "artifax-controls",
  boxes: ".slide",
  remarks: cutOff,
};

const ONE_SLIDE = { width: 1968, height: 1128, perPicture: 1080, scale: 0.75 };

const isPart = (path: string) => path === DECK_PATH || SLIDE_FILE.test(path);

export const slides: Kind = {
  guide: `For slides, ${DECK_PATH} is {"slides":["cover","plan"]}, in order. Each name is a file, slides/cover.html, with only the HTML that goes on that slide. An optional ${STYLE_PATH} styles all of them; #cover styles one, and .slide is the slide itself. artifax shows, presents and prints them, so don't build any of that. A slide is 1920 by 1080 pixels and cuts off what doesn't fit: keep text at 32px or more and leave room at the edges. look_at_artifact says when something is cut off. Write addresses in a slide from the top folder, such as assets/logo.png.`,
  assets: [SCRIPT, LOOK],
  makes: [ENTRY_PATH],
  make: (opened) => read(opened).page,
  sources: (paths) => paths.filter(isPart),
  isFragment: (path) => SLIDE_FILE.test(path),
  isHidden: isPart,
  view: (_, { path }) => {
    const [, name] = SLIDE_FILE.exec(path ?? "") ?? [];
    return name === undefined
      ? ALL_SLIDES
      : { ...ALL_SLIDES, ...ONE_SLIDE, page: `${ENTRY_PATH}#${name}`, only: `#${name}` };
  },
  words: (opened) =>
    read(opened)
      .written.map(([, html]) => wordsShownIn(html, true))
      .join(" "),
  problems,
};
