import { Schema } from "effect";

export const ENTRY_PATH = "index.html";
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_FILES_PER_SAVE = 200;

const FORBIDDEN_IN_PATH = /[\p{Cc}\\?#%]/u;

const isFilePath = (path: string) =>
  path.length <= 255 &&
  !FORBIDDEN_IN_PATH.test(path) &&
  path.split("/").every((segment) => segment.trim() !== "" && segment !== "." && segment !== "..");

export const FilePath = Schema.String.check(
  Schema.makeFilter(
    (path: string) => isFilePath(path) || "Use a relative path such as css/site.css, without .., \\, ?, # or %",
  ),
);

export const Title = Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(200));

export const ArtifactFile = Schema.Struct({ path: Schema.String, size: Schema.Int });
export type ArtifactFile = typeof ArtifactFile.Type;

export const Artifact = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  save: Schema.Int,
  createdAt: Schema.Int,
  createdBy: Schema.String,
  updatedAt: Schema.Int,
  updatedBy: Schema.String,
});
export type Artifact = typeof Artifact.Type;

export const ArtifactWithFiles = Schema.Struct({ ...Artifact.fields, files: Schema.Array(ArtifactFile) });
export type ArtifactWithFiles = typeof ArtifactWithFiles.Type;

const ChangedFile = Schema.Struct({ path: Schema.String, removed: Schema.Boolean });

export class ArtifactNotFound extends Schema.TaggedError<ArtifactNotFound>()(
  "ArtifactNotFound",
  { id: Schema.String },
  { httpApiStatus: 404 },
) {
  override get message() {
    return `There is no artifact ${this.id}. It may have been deleted.`;
  }
}

export class FileNotFound extends Schema.TaggedError<FileNotFound>()("FileNotFound", {
  id: Schema.String,
  path: Schema.String,
}) {
  override get message() {
    return `There is no ${this.path} in this artifact`;
  }
}

export class SaveConflict extends Schema.TaggedError<SaveConflict>()("SaveConflict", {
  id: Schema.String,
  basedOn: Schema.Int,
  current: Schema.Int,
  changed: Schema.Array(ChangedFile),
}) {
  override get message() {
    const changes = this.changed.map(({ path, removed }) => (removed ? `${path} (removed)` : path)).join(", ");
    return `Nothing was saved. You worked from save ${this.basedOn}, but this artifact is on save ${this.current}. Changed since: ${changes || "only the title"}. Read it again, keep those changes, then update with basedOn ${this.current}.`;
  }
}

export class InvalidSave extends Schema.TaggedError<InvalidSave>()("InvalidSave", { message: Schema.String }) {}

export class UploadExpired extends Schema.TaggedError<UploadExpired>()("UploadExpired", {}) {
  override get message() {
    return "Nothing was saved. An upload is unknown, already used or more than an hour old. Upload the file again.";
  }
}

export class StorageFailure extends Schema.TaggedError<StorageFailure>()("StorageFailure", {
  cause: Schema.Defect(),
}) {}
