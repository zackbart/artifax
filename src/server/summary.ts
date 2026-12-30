import { KIND_NAMES } from "../artifacts/main-file.ts";
import type { Artifact } from "../artifacts/model.ts";
import { agentName } from "../author.ts";
import type { Excerpt } from "../search/model.ts";

export const authorLabel = (author: string) => agentName(author) ?? author;

export const summaryIn = (appOrigin: string) => (artifact: Artifact) => ({
  id: artifact.id,
  title: artifact.title,
  kind: KIND_NAMES[artifact.main],
  link: `${appOrigin}/a/${artifact.id}`,
  createdBy: authorLabel(artifact.createdBy),
  updatedAt: new Date(artifact.updatedAt).toISOString(),
  pinned: artifact.pinnedAt !== null,
});

export const withExcerpt = (excerpt: Excerpt | undefined) =>
  excerpt === undefined ? {} : { excerpt: excerpt.map(({ text }) => text).join("") };
