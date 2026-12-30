import type { Folder, Rows } from "../../../research/model.ts";

type Value = string | number | null;

interface Wanted {
  readonly folder?: string;
  readonly search?: string;
  readonly after?: string;
}

const [, place = "", proof = ""] = location.pathname.split("/");
const root = `${location.origin === "null" ? new URL(location.href).origin : location.origin}/${place}/${proof}/_research`;

const answer = async <A>(asked: Promise<Response>): Promise<A> => {
  const response = await asked;
  if (response.ok) return response.json();
  throw new Error(await response.text());
};

const research = {
  query: (query: string, params: ReadonlyArray<Value> = []) =>
    answer<Rows>(
      fetch(`${root}/query`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ query, params }),
      }),
    ),
  files: (wanted: Wanted = {}) =>
    answer<Folder>(fetch(`${root}/list?${new URLSearchParams(Object.entries(wanted)).toString()}`)),
  file: (path: string) => `${root}/files/${path.split("/").map(encodeURIComponent).join("/")}`,
};

Object.defineProperty(window, "research", { value: Object.freeze(research), configurable: true, writable: true });
