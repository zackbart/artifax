import { slug } from "../kind.ts";
import type { Brand, Font } from "./model.ts";

export const colorName = (name: string) => `--color-${slug(name)}`;
export const fontName = (name: string) => `--font-${slug(name)}`;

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

export const brandStyle = ({ colors, fonts = [] }: Brand) => {
  const names = [
    ...colors.map(({ name, value }) => `  ${colorName(name)}: ${value};`),
    ...fonts.map((font) => `  ${fontName(font.name)}: ${family(font)};`),
  ];
  return [
    ...fonts.filter(({ files }) => files === undefined).map(fromGoogle),
    ...fonts.flatMap(fromFiles),
    `:root {\n${names.join("\n")}\n}`,
    "",
  ].join("\n");
};
