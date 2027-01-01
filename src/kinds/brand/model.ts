import { Schema } from "effect";
import { FilePath } from "../../artifacts/model.ts";

const COLOR =
  /^(?:#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\([\d\sa-z.,%/+-]+\))$/i;
const FONT_NAME = /^[\p{L}\p{N}][\p{L}\p{N} _-]{0,59}$/u;
const HAS_LETTERS = /[a-z0-9]/i;

const check = (allowed: RegExp, message: string) => Schema.makeFilter((text: string) => allowed.test(text) || message);

const Name = Schema.String.check(
  Schema.isMaxLength(60),
  check(HAS_LETTERS, "Give it a name with letters or numbers, such as Forest"),
);
const Weight = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 1000 }));
const Lines = Schema.Array(Schema.String);

const COLOR_ROLES = ["background", "text", "accent"] as const;
export type ColorRole = (typeof COLOR_ROLES)[number];

const FONT_ROLES = ["heading", "body"] as const;
export type FontRole = (typeof FONT_ROLES)[number];

const Color = Schema.Struct({
  name: Name,
  value: Schema.String.check(check(COLOR, "Write the color like #1d3b2e, rgb(29 59 46) or oklch(0.32 0.05 160)")),
  role: Schema.optionalKey(Schema.Literals(COLOR_ROLES)),
  use: Schema.optionalKey(Schema.String),
});

const Font = Schema.Struct({
  name: Schema.String.check(check(FONT_NAME, "Write only the font's name, such as Archivo")),
  role: Schema.optionalKey(Schema.Literals(FONT_ROLES)),
  use: Schema.optionalKey(Schema.String),
  fallback: Schema.optionalKey(Schema.Literals(["sans-serif", "serif", "monospace"])),
  weights: Schema.optionalKey(Schema.Array(Weight).check(Schema.isMinLength(1))),
  files: Schema.optionalKey(
    Schema.Array(Schema.Struct({ file: FilePath, weight: Schema.optionalKey(Weight) })).check(Schema.isMinLength(1)),
  ),
});
export type Font = typeof Font.Type;

const Logo = Schema.Struct({
  name: Name,
  file: FilePath,
  use: Schema.optionalKey(Schema.String),
  on: Schema.optionalKey(Schema.String),
});

export const Brand = Schema.Struct({
  about: Schema.optionalKey(Schema.String),
  colors: Schema.Array(Color),
  fonts: Schema.optionalKey(Schema.Array(Font)),
  logos: Schema.optionalKey(Schema.Array(Logo)),
  voice: Schema.optionalKey(Lines),
  rules: Schema.optionalKey(Lines),
});
export type Brand = typeof Brand.Type;
