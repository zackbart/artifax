import { Result, Schema } from "effect";
import type { ArtifactWithFiles } from "../artifacts/model.ts";

export interface Opened {
  readonly artifact: ArtifactWithFiles;
  readonly texts: ReadonlyMap<string, string>;
  readonly brandFiles?: ReadonlySet<string>;
}

export interface Box {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly needsWidth: number;
  readonly needsHeight: number;
}

export interface Seen {
  readonly width: number;
  readonly height: number;
  readonly boxes: ReadonlyArray<Box>;
}

export interface View {
  readonly page: string;
  readonly width: number;
  readonly height: number;
  readonly perPicture: number;
  readonly scale: number;
  readonly only?: string;
  readonly hide?: string;
  readonly boxes?: string;
  readonly drawsPagesInside?: boolean;
  readonly remarks: (seen: Seen) => ReadonlyArray<string>;
}

interface Wanted {
  readonly path?: string;
  readonly width?: number;
}

export interface Kind {
  readonly guide: string;
  readonly assets: ReadonlyArray<string>;
  readonly makes: ReadonlyArray<string>;
  readonly make: (opened: Opened, path: string) => string;
  readonly sources: (paths: ReadonlyArray<string>) => ReadonlyArray<string>;
  readonly isFragment: (path: string) => boolean;
  readonly isHidden: (path: string, main: string) => boolean;
  readonly scriptInFramedPages?: string;
  readonly editor?: string;
  readonly helper?: string;
  readonly view: (opened: Opened, wanted: Wanted) => View;
  readonly words: (opened: Opened) => string;
  readonly problems: (opened: Opened) => Promise<ReadonlyArray<string>>;
}

const PHONE_WIDTH = 500;
export const PAGE_WIDTH = 1440;

export const screenHeight = (width: number) => (width <= PHONE_WIDTH ? 844 : 900);

const address = (path: string) => path.split("/").map(encodeURIComponent).join("/");

export const viewOfPage = (path: string, width: number, height = screenHeight(width)): View => ({
  page: address(path),
  width,
  height,
  perPicture: width <= PHONE_WIDTH ? 1300 : Math.max(Math.round(width * 1.1), 900),
  scale: width <= PHONE_WIDTH ? 1.2 : 1,
  remarks: (seen) =>
    seen.width > width + 1
      ? [`${path} is ${seen.width} wide on a screen that's ${width}, so people have to scroll sideways.`]
      : [],
});

export const pathsOf = ({ artifact }: Opened) => artifact.files.map(({ path }) => path);

export const savedIn = (opened: Opened) => {
  const own = new Set(pathsOf(opened));
  return { has: (path: string) => own.has(path) || (opened.brandFiles?.has(path) ?? false) };
};

export const isHtml = (path: string) => /\.html?$/i.test(path);

export const escapeHtml = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");

export const slug = (name: string) =>
  name
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-|-$/g, "");

export const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

export const readerOf = <A>(schema: Schema.Codec<A, unknown>, path: string) => {
  const decode = Schema.decodeUnknownResult(schema, { errors: "all" });
  return (text: string | undefined) =>
    decode(parseJson(text ?? "")).pipe(Result.mapError(({ message }) => `${path} can't be read. ${message}`));
};
