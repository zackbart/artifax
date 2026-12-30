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
  readonly problems: (opened: Opened) => Promise<ReadonlyArray<string>>;
}

export const pathsOf = ({ artifact }: Opened) => artifact.files.map(({ path }) => path);

export const isHtml = (path: string) => /\.html?$/i.test(path);

export const escapeHtml = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");

export const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};
