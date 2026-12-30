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
) {}

export class FileNotFound extends Schema.TaggedError<FileNotFound>()("FileNotFound", {
  id: Schema.String,
  path: Schema.String,
}) {}

export class SaveConflict extends Schema.TaggedError<SaveConflict>()(
  "SaveConflict",
  { id: Schema.String, basedOn: Schema.Int, current: Schema.Int, changed: Schema.Array(ChangedFile) },
  { httpApiStatus: 409 },
) {}

export class InvalidSave extends Schema.TaggedError<InvalidSave>()(
  "InvalidSave",
  { message: Schema.String },
  { httpApiStatus: 422 },
) {}

export class UploadExpired extends Schema.TaggedError<UploadExpired>()("UploadExpired", {}, { httpApiStatus: 410 }) {}

export class StorageFailure extends Schema.TaggedError<StorageFailure>()("StorageFailure", {
  cause: Schema.Defect(),
}) {}
