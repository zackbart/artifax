import type { Artifact, ArtifactWithFiles } from "../artifacts/model.ts";

export type OpenArtifact = ArtifactWithFiles & { readonly contentUrl: string };

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`The server answered ${status}`);
    this.status = status;
  }
}

const read = async <A>(path: string, signal: AbortSignal): Promise<A> => {
  const response = await fetch(`/api${path}`, { signal });
  if (!response.ok) throw new ApiError(response.status);
  return response.json();
};

export const listArtifacts = (signal: AbortSignal) => read<ReadonlyArray<Artifact>>("/artifacts", signal);

export const getMe = (signal: AbortSignal) => read<{ readonly author: string }>("/me", signal);

export const getArtifact = (id: string, signal: AbortSignal) =>
  read<OpenArtifact>(`/artifacts/${encodeURIComponent(id)}`, signal);
