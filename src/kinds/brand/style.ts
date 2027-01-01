import { slug } from "../kind.ts";
import type { Brand, ColorRole, Font, FontRole } from "./model.ts";

export const BRAND_STYLE_PATH = "brand.css";
export const colorName = (name: string) => `--color-${slug(name)}`;
export const fontName = (name: string) => `--font-${slug(name)}`;
export const colorRoleName = (role: ColorRole) => `--brand-${role}`;
export const fontRoleName = (role: FontRole) => `--brand-font-${role}`;

const family = ({ name, fallback = "sans-serif" }: Font) =>
  `"${name}", ${fallback === "sans-serif" ? "system-ui, sans-serif" : fallback}`;

const GOOGLE = "https://fonts.googleapis.com/css2";
const cssString = (text: string) => `"${text.replaceAll('"', "%22")}"`;

const fromGoogle = ({ name, weights = [400, 700] }: Font) => {
  const inOrder = [...new Set(weights)].toSorted((a, b) => a - b).join(";");
  return `@import url("${GOOGLE}?family=${encodeURIComponent(name)}:wght@${inOrder}&display=swap");`;
};

const fromFiles = ({ name, files = [] }: Font) =>
  files.map(
    ({ file, weight = 400 }) =>
      `@font-face { font-family: "${name}"; font-weight: ${weight}; font-display: swap; src: url(${cssString(file)}); }`,
  );

export const googleFontHref = ({ fonts = [] }: Brand): string | null => {
  const families = fonts
    .filter(({ files }) => files === undefined)
    .map(({ name, weights = [400, 700] }) => {
      const inOrder = [...new Set(weights)].toSorted((a, b) => a - b).join(";");
      return `family=${encodeURIComponent(name)}:wght@${inOrder}`;
    });
  return families.length === 0 ? null : `${GOOGLE}?${families.join("&")}&display=swap`;
};

export const brandStyle = ({ colors, fonts = [] }: Brand, { includeGoogleImports = true } = {}) => {
  const names = [
    ...colors.flatMap(({ role, value }) => (role === undefined ? [] : [`  ${colorRoleName(role)}: ${value};`])),
    ...fonts.flatMap((font) => (font.role === undefined ? [] : [`  ${fontRoleName(font.role)}: ${family(font)};`])),
    ...colors.map(({ name, value }) => `  ${colorName(name)}: ${value};`),
    ...fonts.map((font) => `  ${fontName(font.name)}: ${family(font)};`),
  ];
  return [
    ...(includeGoogleImports ? fonts.filter(({ files }) => files === undefined).map(fromGoogle) : []),
    ...fonts.flatMap(fromFiles),
    `:root {\n${names.join("\n")}\n}`,
    "",
  ].join("\n");
};
