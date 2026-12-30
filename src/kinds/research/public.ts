import { Result, Schema } from "effect";
import { readerOf } from "../kind.ts";

export const PUBLIC_PATH = "public.json";

const NAME = /^[a-z0-9][\w-]{0,63}$/i;

export const isQueryName = (query: string) => NAME.test(query);

const Queries = Schema.Record(Schema.String, Schema.String).check(
  Schema.makeFilter((queries: Readonly<Record<string, string>>) => {
    const wrong = Object.keys(queries).find((name) => !isQueryName(name));
    return wrong === undefined || `${JSON.stringify(wrong)} can't name a query. Use letters, numbers, - and _.`;
  }),
);

const withoutSlash = (path: string) => path.replace(/\/+$/, "");

const FileOrFolder = Schema.String.check(
  Schema.makeFilter(
    (path: string) =>
      withoutSlash(path)
        .split("/")
        .every((part) => part.trim() !== "" && !/^\.+$|\*/.test(part)) ||
      "Name a file or a folder, such as photos/ or report.pdf",
  ),
);

const Public = Schema.Struct({
  queries: Schema.optionalKey(Queries),
  files: Schema.optionalKey(Schema.Array(FileOrFolder)),
});

export interface Allowed {
  readonly queries: ReadonlyMap<string, string>;
  readonly files: ReadonlyArray<string>;
  readonly problem?: string;
}

export const EXAMPLE = JSON.stringify({
  queries: { "by-town": "SELECT name, town, price FROM roofers WHERE town = ? ORDER BY price" },
  files: ["photos/", "report.pdf"],
} satisfies typeof Public.Type);

const read = readerOf(Public, PUBLIC_PATH);

export const allowedIn = (text: string | undefined): Allowed => {
  if (text === undefined) return { queries: new Map(), files: [] };
  const found = read(text);
  if (Result.isFailure(found)) {
    return {
      queries: new Map(),
      files: [],
      problem: `${found.failure} Until then its queries don't work and people outside get no data. Write it like this: ${EXAMPLE}`,
    };
  }
  const { queries = {}, files = [] } = found.success;
  return { queries: new Map(Object.entries(queries)), files: files.map(withoutSlash) };
};

export const mayOpen = ({ files }: Allowed, path: string) =>
  files.some((allowed) => path === allowed || path.startsWith(`${allowed}/`));
