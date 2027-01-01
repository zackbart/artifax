import type { Artifact, ArtifactWithFiles, WordChange, Words } from "../artifacts/model.ts";
import type { Anchor, Thread } from "../comments/model.ts";
import type { Contents, Folder, Page, Sharing, Value } from "../research/model.ts";
import type { Excerpt } from "../search/model.ts";

export interface BrandLink {
  readonly id: string;
  readonly title: string;
  readonly save: number;
  readonly fonts: string | null;
}

export interface BrandChoice {
  readonly id: string;
  readonly title: string;
  readonly colors: ReadonlyArray<string>;
}

export type OpenArtifact = ArtifactWithFiles & {
  readonly contentUrl: string;
  readonly publicLink: string | null;
  readonly brand: BrandLink | null;
};

export interface Found {
  readonly artifact: Artifact;
  readonly excerpt?: Excerpt;
}

class ApiError extends Error {
  readonly status: number;
  readonly said: string | undefined;
  constructor(status: number, said?: string) {
    super(said ?? `The server answered ${status}`);
    this.status = status;
    this.said = said;
  }
}

export const saidBy = (error: unknown) => (error instanceof ApiError ? error.said : undefined);

const refusalIn = async (response: Response) => {
  if (response.status !== 400) return undefined;
  const body: unknown = await response.json().catch(() => undefined);
  if (typeof body !== "object" || body === null || !("message" in body)) return undefined;
  return typeof body.message === "string" ? body.message : undefined;
};

export const isGone = (error: unknown) => error instanceof ApiError && error.status === 404;

export const isOutOfDate = (error: unknown) => error instanceof ApiError && error.status === 409;

const call = async <A>(path: string, init: RequestInit): Promise<A> => {
  const response = await fetch(`/api${path}`, init);
  if (!response.ok) throw new ApiError(response.status, await refusalIn(response));
  return response.json();
};

const send = <A>(method: "POST" | "PUT", path: string, body: unknown) =>
  call<A>(path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

const artifactPath = (id: string) => `/artifacts/${encodeURIComponent(id)}`;

export const listArtifacts = (signal: AbortSignal) => call<ReadonlyArray<Artifact>>("/artifacts", { signal });

export const listBrands = (signal: AbortSignal) => call<ReadonlyArray<BrandChoice>>("/brands", { signal });

export const searchArtifacts = (words: string, signal: AbortSignal) =>
  call<{ readonly found: ReadonlyArray<Found>; readonly isComplete: boolean }>(
    `/search?${new URLSearchParams({ words }).toString()}`,
    { signal },
  );

export const getMe = (signal: AbortSignal) => call<{ readonly author: string }>("/me", { signal });

export const getArtifact = (id: string, signal: AbortSignal) => call<OpenArtifact>(artifactPath(id), { signal });

export const copyArtifact = (id: string) => send<Artifact>("POST", `${artifactPath(id)}/copy`, {});

export const deleteArtifact = async (id: string) => {
  try {
    await call(artifactPath(id), { method: "DELETE" });
  } catch (error) {
    if (!isGone(error)) throw error;
  }
};

export const renameArtifact = (id: string, title: string) =>
  send<Artifact>("PUT", `${artifactPath(id)}/title`, { title });

export const setPublic = (id: string, isPublic: boolean) =>
  send<{ readonly publicLink: string | null }>("PUT", `${artifactPath(id)}/public`, { isPublic });

export const setPinned = (id: string, isPinned: boolean) =>
  send<Artifact>("PUT", `${artifactPath(id)}/pinned`, { isPinned });

export const setBrand = (id: string, brandId: string | null) =>
  send<Artifact>("PUT", `${artifactPath(id)}/brand`, { brandId });

export const findWords = async (id: string, words: Words) =>
  (await send<{ readonly found: boolean }>("POST", `${artifactPath(id)}/words/find`, words)).found;

export const changeWords = (id: string, change: WordChange) =>
  send<Artifact>("PUT", `${artifactPath(id)}/words`, change);

export const startDoc = () => send<Artifact>("POST", "/docs", {});

export const saveDoc = (id: string, was: string, now: string) =>
  send<{ readonly saved: boolean; readonly latest: Artifact }>("PUT", `${artifactPath(id)}/doc`, { was, now });

export const addPicture = (id: string, name: string, bytes: ArrayBuffer) =>
  call<{ readonly path: string; readonly artifact: Artifact }>(
    `${artifactPath(id)}/pictures/${encodeURIComponent(name)}`,
    { method: "POST", headers: { "content-type": "application/octet-stream" }, body: bytes },
  );

const askResearch = <A>(id: string, path: string, query: Record<string, string>, signal: AbortSignal) =>
  call<A>(`${artifactPath(id)}/research${path}?${new URLSearchParams(query).toString()}`, { signal });

export const getResearch = (id: string, signal: AbortSignal) => askResearch<Contents>(id, "", {}, signal);

export const getResearchPage = (id: string, table: string, from: number, signal: AbortSignal) =>
  askResearch<Page>(id, "/page", { table, from: String(from) }, signal);

export const getResearchRow = (
  id: string,
  { table, at, print }: { readonly table: string; readonly at: number; readonly print: string },
  signal: AbortSignal,
) => askResearch<ReadonlyArray<typeof Value.Type> | null>(id, "/row", { table, at: String(at), print }, signal);

export const getResearchFiles = (
  id: string,
  wanted: { readonly folder: string; readonly search: string; readonly after: string },
  signal: AbortSignal,
) => askResearch<Folder>(id, "/files", wanted, signal);

export const getSharing = (id: string, signal: AbortSignal) => askResearch<Sharing>(id, "/sharing", {}, signal);

export const listThreads = (id: string, signal: AbortSignal) =>
  call<ReadonlyArray<Thread>>(`${artifactPath(id)}/threads`, { signal });

export const startThread = (id: string, body: { readonly anchor: Anchor; readonly text: string }) =>
  send<Thread>("POST", `${artifactPath(id)}/threads`, body);

export const reply = (thread: string, text: string) => send<Thread>("POST", `/threads/${thread}/comments`, { text });

export const setResolved = (thread: string, resolved: boolean) =>
  send<Thread>("PUT", `/threads/${thread}/resolved`, { resolved });
