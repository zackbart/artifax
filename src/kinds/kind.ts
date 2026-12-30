import { Result, Schema } from "effect";
import type { ArtifactWithFiles } from "../artifacts/model.ts";

export interface Opened {
  readonly artifact: ArtifactWithFiles;
  readonly texts: ReadonlyMap<string, string>;
}

export interface Kind {
  readonly guide: string;
  readonly assets: ReadonlyArray<string>;
  readonly makes: ReadonlyArray<string>;
  readonly make: (opened: Opened, path: string) => string;
  readonly sources: (paths: ReadonlyArray<string>) => ReadonlyArray<string>;
  readonly isFragment: (path: string) => boolean;
  readonly isHidden: (path: string, main: string) => boolean;
  readonly holdsPages: boolean;
  readonly problems: (opened: Opened) => Promise<ReadonlyArray<string>>;
}

export const pathsOf = ({ artifact }: Opened) => artifact.files.map(({ path }) => path);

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
