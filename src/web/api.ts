import type { Artifact, ArtifactWithFiles } from "../artifacts/model.ts";
import type { Anchor, Thread } from "../comments/model.ts";

export type OpenArtifact = ArtifactWithFiles & { readonly contentUrl: string };

class ApiError extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`The server answered ${status}`);
    this.status = status;
  }
}

export const isGone = (error: unknown) => error instanceof ApiError && error.status === 404;

const call = async <A>(path: string, init: RequestInit): Promise<A> => {
  const response = await fetch(`/api${path}`, init);
  if (!response.ok) throw new ApiError(response.status);
  return response.json();
};

const send = <A>(method: "POST" | "PUT", path: string, body: unknown) =>
  call<A>(path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

const artifactPath = (id: string) => `/artifacts/${encodeURIComponent(id)}`;

export const listArtifacts = (signal: AbortSignal) => call<ReadonlyArray<Artifact>>("/artifacts", { signal });

export const getMe = (signal: AbortSignal) => call<{ readonly author: string }>("/me", { signal });

export const getArtifact = (id: string, signal: AbortSignal) => call<OpenArtifact>(artifactPath(id), { signal });

export const listThreads = (id: string, signal: AbortSignal) =>
  call<ReadonlyArray<Thread>>(`${artifactPath(id)}/threads`, { signal });

export const startThread = (id: string, body: { readonly anchor: Anchor; readonly text: string }) =>
  send<Thread>("POST", `${artifactPath(id)}/threads`, body);

export const reply = (thread: string, text: string) => send<Thread>("POST", `/threads/${thread}/comments`, { text });

export const setResolved = (thread: string, resolved: boolean) =>
  send<Thread>("PUT", `/threads/${thread}/resolved`, { resolved });
