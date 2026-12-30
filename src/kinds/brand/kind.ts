import { Result } from "effect";
import { ENTRY_PATH } from "../../artifacts/main-file.ts";
import { type Kind, type Opened, pathsOf, readerOf, viewOfPage } from "../kind.ts";
import { Brand } from "./model.ts";
import { brandPage, emptyBrandPage } from "./page.ts";
import { brandStyle, colorName, fontName } from "./style.ts";

const BRAND_PATH = "brand.json";
const STYLE_PATH = "brand.css";
const SCRIPT = "/brand-page.js";
const LOOK = "/brand-page.css";

const EXAMPLE = JSON.stringify({
  about: "One or two sentences on who they are",
  colors: [{ name: "Forest", value: "#1d3b2e", use: "Backgrounds and headings" }],
  fonts: [
    { name: "Fraunces", use: "Headings", weights: [400, 700], fallback: "serif" },
    { name: "Acme Sans", use: "Text", files: [{ file: "fonts/acme.woff2", weight: 400 }] },
  ],
  logos: [{ name: "Main logo", file: "logos/main.svg", on: "Forest", use: "Anywhere there's room" }],
  voice: ["Say what it costs up front"],
  rules: ["Never put the logo on a photo"],
} satisfies Brand);

const read = readerOf(Brand, BRAND_PATH);

const repeated = (names: ReadonlyArray<string>) => [
  ...new Set(names.filter((name, index) => names.indexOf(name) !== index)),
];

const problems = async (opened: Opened) => {
  const brand = read(opened.texts.get(BRAND_PATH));
  if (Result.isFailure(brand)) {
    return [`${brand.failure} Until then the brand kit looks empty. Write it like this: ${EXAMPLE}`];
  }
  const { colors, fonts = [], logos = [] } = brand.success;
  const saved = new Set(pathsOf(opened));
  const files = [
    ...fonts.flatMap(({ files: own = [] }) => own.map(({ file }) => file)),
    ...logos.map(({ file }) => file),
  ];
  const names = [...colors.map(({ name }) => colorName(name)), ...fonts.map(({ name }) => fontName(name))];
  return [
    ...files
      .filter((file) => !saved.has(file))
      .map((file) => `${BRAND_PATH} uses ${file}, which isn't saved in this artifact.`),
    ...logos.flatMap(({ name, on }) =>
      on === undefined || colors.some((color) => color.name === on)
        ? []
        : [`${BRAND_PATH} puts the logo ${name} on ${on}, which isn't the name of one of its colors.`],
    ),
    ...repeated(names).map((name) => `${BRAND_PATH} has more than one ${name}. Give each its own name.`),
    ...(saved.has(STYLE_PATH)
      ? [`${STYLE_PATH} is made from ${BRAND_PATH}. Remove yours so it stays up to date.`]
      : []),
  ];
};

export const brand: Kind = {
  guide: `For a brand kit, ${BRAND_PATH} holds a brand's real colors, fonts, logos and voice, like this: ${EXAMPLE}. Everything but colors is optional, and a font without files comes from Google Fonts. artifax draws the page and makes ${STYLE_PATH} from it, which loads the fonts and names each value, such as ${colorName("Forest")} and ${fontName("Fraunces")}. Take values from the brand's own files or website, never a guess.`,
  assets: [SCRIPT, LOOK],
  makes: [ENTRY_PATH, STYLE_PATH],
  make: (opened, path) => {
    const found = read(opened.texts.get(BRAND_PATH));
    const { title } = opened.artifact;
    if (path === STYLE_PATH) return Result.isSuccess(found) ? brandStyle(found.success) : "";
    return Result.isSuccess(found)
      ? brandPage({ title, brand: found.success, look: LOOK, style: STYLE_PATH, script: SCRIPT })
      : emptyBrandPage({ title, look: LOOK });
  },
  sources: () => [BRAND_PATH],
  isFragment: () => false,
  isHidden: () => false,
  view: (_, { width = 1280 }) => viewOfPage(ENTRY_PATH, width),
  words: ({ texts }) => {
    const found = read(texts.get(BRAND_PATH));
    if (Result.isFailure(found)) return "";
    const { about, colors, fonts = [], logos = [], voice = [], rules = [] } = found.success;
    return [
      about,
      ...colors.flatMap(({ name, value, use }) => [name, value, use]),
      ...[...fonts, ...logos].flatMap(({ name, use }) => [name, use]),
      ...voice,
      ...rules,
    ].join(" ");
  },
  problems,
};
