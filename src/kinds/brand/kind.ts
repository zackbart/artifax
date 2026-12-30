import { Exit, Schema } from "effect";
import { ENTRY_PATH } from "../../artifacts/main-file.ts";
import { type Kind, type Opened, parseJson, pathsOf } from "../kind.ts";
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
    { name: "Archivo", use: "Headings", weights: [400, 700] },
    { name: "Acme Sans", use: "Text", files: [{ file: "fonts/acme.woff2", weight: 400 }] },
  ],
  logos: [{ name: "Main logo", file: "logos/main.svg", on: "Forest", use: "Anywhere there's room" }],
  voice: ["Say what it costs up front"],
  rules: ["Never put the logo on a photo"],
} satisfies Brand);

const read = Schema.decodeUnknownExit(Brand, { errors: "all" });

const readBrand = ({ texts }: Opened) => read(parseJson(texts.get(BRAND_PATH) ?? ""));

const repeated = (names: ReadonlyArray<string>) => [
  ...new Set(names.filter((name, index) => names.indexOf(name) !== index)),
];

const problems = async (opened: Opened) => {
  const brand = readBrand(opened);
  if (Exit.isFailure(brand)) {
    const { error } = Exit.findErrorOption(brand).pipe((found) =>
      found._tag === "Some" ? { error: found.value.message } : { error: "" },
    );
    return [`${BRAND_PATH} can't be read, so the brand kit looks empty. ${error} Write it like this: ${EXAMPLE}`];
  }
  const { colors, fonts = [], logos = [] } = brand.value;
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
  guide: `For a brand kit, ${BRAND_PATH} holds a brand's real colors, fonts, logos and voice, like this: ${EXAMPLE}. Everything but colors is optional, and a font without files comes from Google Fonts. artifax draws the page and makes ${STYLE_PATH} from it, which loads the fonts and names each value, such as ${colorName("Forest")} and ${fontName("Archivo")}. Take values from the brand's own files or website, never a guess.`,
  assets: [SCRIPT, LOOK],
  makes: [ENTRY_PATH, STYLE_PATH],
  make: (opened, path) => {
    const found = readBrand(opened);
    const { title } = opened.artifact;
    if (path === STYLE_PATH) return Exit.isSuccess(found) ? brandStyle(found.value) : "";
    return Exit.isSuccess(found)
      ? brandPage({ title, brand: found.value, look: LOOK, style: STYLE_PATH, script: SCRIPT })
      : emptyBrandPage({ title, look: LOOK });
  },
  sources: () => [BRAND_PATH],
  isFragment: () => false,
  isHidden: () => false,
  problems,
};
