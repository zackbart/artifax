import type { ArtifactWithFiles } from "../artifacts/model.ts";
import { DECK_PATH } from "../artifacts/entry.ts";
import { STAGE_PATH, STAGE_STYLE_PATH } from "../stage/path.ts";
import { problemsIn } from "./problems.ts";

const STYLE_PATH = "deck.css";
const MOST_SLIDES = 100;
const SHAPE = `Write it as {"slides":["cover","plan"]}, where each name is a file such as slides/cover.html.`;
const SLIDE_NAME = /^[a-z][a-z0-9-]{0,63}$/;
const SLIDE_FILE = /^slides\/([^/]+)\.html$/;

const fileOf = (slide: string) => `slides/${slide}.html`;

export const isDeck = ({ files }: Pick<ArtifactWithFiles, "files">) => files.some(({ path }) => path === DECK_PATH);

export const deckFiles = ({ files }: Pick<ArtifactWithFiles, "files">) =>
  files.map(({ path }) => path).filter((path) => path === DECK_PATH || SLIDE_FILE.test(path));

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const readOrder = (text: string) => {
  const deck = parse(text);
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

const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");

const FILE_MARK = "data-artifax-file";

const composed = (title: string, hasStyle: boolean, slides: ReadonlyArray<readonly [name: string, html: string]>) => {
  const sections = slides.map(
    ([name, html], index) =>
      `<section class="slide" id="${name}" ${FILE_MARK}="${fileOf(name)}" aria-label="Slide ${index + 1}">\n${html}\n</section>`,
  );
  const body =
    sections.length === 0 ? '<p class="artifax-empty">This deck has no slides yet.</p>' : sections.join("\n");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>${escape(title)}</title>
<link rel="stylesheet" href="${STAGE_STYLE_PATH}">${hasStyle ? `\n<link rel="stylesheet" href="${STYLE_PATH}">` : ""}
</head>
<body>
<main>
${body}
</main>
<script src="${STAGE_PATH}"></script>
</body>
</html>
`;
};

const read = ({ title, files }: ArtifactWithFiles, texts: ReadonlyMap<string, string>) => {
  const { slides, problems } = readOrder(texts.get(DECK_PATH) ?? "");
  const written = slides.flatMap((name) => {
    const html = texts.get(fileOf(name));
    return html === undefined ? [] : [[name, html] as const];
  });
  const hasStyle = files.some(({ path }) => path === STYLE_PATH);
  return { slides, problems, written, page: composed(title, hasStyle, written) };
};

export const deckPage = (deck: ArtifactWithFiles, texts: ReadonlyMap<string, string>) => read(deck, texts).page;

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

export const problemsInDeck = async (deck: ArtifactWithFiles, texts: ReadonlyMap<string, string>) => {
  const { slides, problems, written, page } = read(deck, texts);
  const saved = new Set(deck.files.map(({ path }) => path));
  const missing = slides.filter((name) => !texts.has(fileOf(name)));
  const unlisted = [...texts.keys()].filter(
    (path) => path !== DECK_PATH && !slides.some((name) => fileOf(name) === path),
  );
  const unclosed = await leftOpen(
    page,
    written.map(([name]) => name),
  );
  const inSlides = await Promise.all(
    written.map(([name, html]) => problemsIn(fileOf(name), new Response(html), saved, "")),
  );
  return [
    ...problems,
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
