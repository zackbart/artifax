import type { Artifact } from "../artifacts/model.ts";
import { KIND_CARDS } from "./kinds.tsx";
import { personName } from "./person.ts";
import { timeAgo } from "./time.ts";

interface ArtifactProps {
  readonly artifact: Artifact;
}

export const Drawing = ({ artifact }: ArtifactProps) => (
  <svg className="drawing" viewBox="0 0 160 96" aria-hidden="true">
    {KIND_CARDS[artifact.main].drawing}
  </svg>
);

export const AboutArtifact = ({ artifact }: ArtifactProps) => (
  <span className="about-card">
    <span className="kind">{KIND_CARDS[artifact.main].label}</span>
    <span title={artifact.createdBy}>{personName(artifact.createdBy)}</span>
    <time dateTime={new Date(artifact.updatedAt).toISOString()}>{timeAgo(artifact.updatedAt)}</time>
  </span>
);
