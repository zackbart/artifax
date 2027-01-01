import { Result } from "effect";
import { BRAND_PATH, ENTRY_PATH } from "../../artifacts/main-file.ts";
import { type Kind, type Opened, pathsOf, readerOf, viewOfPage } from "../kind.ts";
import { Brand } from "./model.ts";
import { brandPage, emptyBrandPage } from "./page.ts";
import {
  BRAND_STYLE_PATH,
  brandStyle,
  colorName,
  colorRoleName,
  fontName,
  fontRoleName,
  googleFontHref,
} from "./style.ts";

const STYLE_PATH = BRAND_STYLE_PATH;
const SCRIPT = "/brand-page.js";
const LOOK = "/brand-page.css";

const EXAMPLE = JSON.stringify({
  about: "One or two sentences on who they are",
  colors: [
    { name: "Paper", value: "#f7f4ec", role: "background", use: "Page backgrounds" },
    { name: "Ink", value: "#1d2b24", role: "text", use: "Body copy" },
    { name: "Copper", value: "#b5622d", role: "accent", use: "Buttons and links" },
    { name: "Forest", value: "#1d3b2e", use: "Dark headers" },
  ],
  fonts: [
    { name: "Fraunces", role: "heading", use: "Headings", weights: [400, 700], fallback: "serif" },
    { name: "Acme Sans", role: "body", use: "Text", files: [{ file: "fonts/acme.woff2", weight: 400 }] },
  ],
  logos: [{ name: "Main logo", file: "logos/main.svg", on: "Forest", use: "Anywhere there's room" }],
  voice: ["Say what it costs up front"],
  rules: ["Never put the logo on a photo"],
} satisfies Brand);

const readBrand = readerOf(Brand, BRAND_PATH);

export const brandLook = (
  text: string | undefined,
): { readonly style: string; readonly fonts: string | null; readonly assets: ReadonlySet<string> } => {
  const found = readBrand(text);
  if (Result.isFailure(found)) return { style: "", fonts: null, assets: new Set() };
  const { fonts = [], logos = [] } = found.success;
  const assets = new Set([
    ...fonts.flatMap(({ files = [] }) => files.map(({ file }) => file)),
    ...logos.map(({ file }) => file),
  ]);
  return {
    style: brandStyle(found.success, { includeGoogleImports: false }),
    fonts: googleFontHref(found.success),
    assets,
  };
};

export const brandSwatches = (text: string | undefined): ReadonlyArray<string> => {
  const found = readBrand(text);
  if (Result.isFailure(found)) return [];
  const { colors } = found.success;
  const byRole = (["background", "text", "accent"] as const).flatMap(
    (wanted) => colors.find(({ role }) => role === wanted)?.value ?? [],
  );
  const rest = colors.map(({ value }) => value).filter((value) => !byRole.includes(value));
  return [...byRole, ...rest].slice(0, 4);
};

const repeated = (names: ReadonlyArray<string>) => [
  ...new Set(names.filter((name, index) => names.indexOf(name) !== index)),
];

const problems = async (opened: Opened) => {
  const brand = readBrand(opened.texts.get(BRAND_PATH));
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
  const colorRoles = repeated(colors.flatMap(({ role }) => (role === undefined ? [] : [role])));
  const fontRoles = repeated(fonts.flatMap(({ role }) => (role === undefined ? [] : [role])));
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
    ...colorRoles.map(
      (role) => `${BRAND_PATH} gives more than one color the ${role} role. Give each role to one color.`,
    ),
    ...fontRoles.map((role) => `${BRAND_PATH} gives more than one font the ${role} role. Give each role to one font.`),
    ...(saved.has(STYLE_PATH)
      ? [`${STYLE_PATH} is made from ${BRAND_PATH}. Remove yours so it stays up to date.`]
      : []),
  ];
};

export const brand: Kind = {
  guide: `For a brand kit, ${BRAND_PATH} holds a brand's real colors, fonts, logos and voice, like this: ${EXAMPLE}. Everything but colors is optional, and a font without files comes from Google Fonts. Tag main colors with role ("background", "text", "accent") and fonts with role ("heading", "body") so docs, pages and slides can switch brands automatically. artifax draws the page and makes ${STYLE_PATH} from it, which loads the fonts and defines both role variables (${colorRoleName("background")}, ${colorRoleName("text")}, ${colorRoleName("accent")}, ${fontRoleName("heading")}, ${fontRoleName("body")}) and named ones (${colorName("Forest")}, ${fontName("Fraunces")}). Take values from the brand's own files or website, never a guess.`,
  assets: [SCRIPT, LOOK],
  makes: [ENTRY_PATH, STYLE_PATH],
  make: (opened, path) => {
    const found = readBrand(opened.texts.get(BRAND_PATH));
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
    const found = readBrand(texts.get(BRAND_PATH));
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
