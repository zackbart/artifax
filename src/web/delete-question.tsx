import type { OpenArtifact } from "./api.ts";
import { Question } from "./ui/question.tsx";

interface DeleteQuestionProps {
  readonly artifact: Pick<OpenArtifact, "title" | "main" | "publicLink">;
  readonly isOpen: boolean;
  readonly onDelete: () => Promise<void>;
  readonly onCancel: () => void;
}

export function DeleteQuestion({ artifact, isOpen, onDelete, onCancel }: DeleteQuestionProps) {
  const { title, main, publicLink } = artifact;
  return (
    <Question title={`Delete “${title}”?`} action="Delete" isOpen={isOpen} onAct={onDelete} onCancel={onCancel}>
      <p>It will be deleted for the whole team, and this can't be undone.</p>
      {main === "research.json" && <p>Its tables and stored files go too.</p>}
      {publicLink !== null && <p>Its public link will stop working.</p>}
    </Question>
  );
}
