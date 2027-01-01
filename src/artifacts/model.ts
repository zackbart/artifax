import { Schema } from "effect";
import { MAIN_FILES } from "./main-file.ts";

export const MAX_FILES_PER_SAVE = 200;

export const DATA_FOLDER = "_research";
export const BRAND_FOLDER = "_brand";

const FORBIDDEN_IN_PATH = /[\p{Cc}\\?#%]/u;

const isFilePath = (path: string) =>
  path.length <= 255 &&
  !FORBIDDEN_IN_PATH.test(path) &&
  path.split("/").every((segment) => segment.trim() !== "" && segment !== "." && segment !== "..");

export const RemovedPath = Schema.String.check(
  Schema.makeFilter(
    (path: string) => isFilePath(path) || "Use a relative path such as css/site.css, without .., \\, ?, # or %",
  ),
  Schema.makeFilter(
    (path: string) => path.split("/")[0] !== DATA_FOLDER || `artifax uses ${DATA_FOLDER} itself. Use another folder.`,
  ),
);

export const FilePath = RemovedPath.check(
  Schema.makeFilter(
    (path: string) => path.split("/")[0] !== BRAND_FOLDER || `artifax uses ${BRAND_FOLDER} itself. Use another folder.`,
  ),
);

export const ID_LETTERS = "abcdefghijkmnpqrstuvwxyz23456789";
export const ID_LENGTH = 16;
export const ArtifactId = Schema.String.check(
  Schema.makeFilter(
    (id: string) =>
      (id.length === ID_LENGTH && [...id].every((letter) => ID_LETTERS.includes(letter))) ||
      `An id is ${ID_LENGTH} characters, each one of ${ID_LETTERS}`,
  ),
);

export const LONGEST_TITLE = 200;
export const Title = Schema.Trim.check(
  Schema.makeFilter(
    (title: string) =>
      (title.length > 0 && title.length <= LONGEST_TITLE) ||
      `The title needs between 1 and ${LONGEST_TITLE} characters`,
  ),
);

export const ArtifactFile = Schema.Struct({ path: Schema.String, size: Schema.Int, changedIn: Schema.Int });
export type ArtifactFile = typeof ArtifactFile.Type;

export const Artifact = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  main: Schema.Literals(MAIN_FILES),
  save: Schema.Int,
  createdAt: Schema.Int,
  createdBy: Schema.String,
  updatedAt: Schema.Int,
  updatedBy: Schema.String,
  publicKey: Schema.NullOr(Schema.String),
  pinnedAt: Schema.NullOr(Schema.Int),
  brandId: Schema.NullOr(Schema.String),
});
export type Artifact = typeof Artifact.Type;

export const ArtifactWithFiles = Schema.Struct({ ...Artifact.fields, files: Schema.Array(ArtifactFile) });
export type ArtifactWithFiles = typeof ArtifactWithFiles.Type;

const Count = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 100_000 }));

export const Words = Schema.Struct({
  page: Schema.String,
  words: Schema.String,
  nth: Count,
  of: Count,
});
export type Words = typeof Words.Type;

export const WordChange = Schema.Struct({ ...Words.fields, to: Schema.String, save: Schema.Int });
export type WordChange = typeof WordChange.Type;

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

export class NotText extends Schema.TaggedError<NotText>()("NotText", { path: Schema.String }) {
  override get message() {
    return `${this.path} isn't text, so it can't be read here. To change it, save a new file at the same path.`;
  }
}

export class Busy extends Schema.TaggedError<Busy>()("Busy", {}, { httpApiStatus: 503 }) {
  override get message() {
    return "Nothing was saved. Others are changing this artifact right now. Wait a moment, then try again.";
  }
}

export class SaveConflict extends Schema.TaggedError<SaveConflict>()("SaveConflict", {
  id: Schema.String,
  basedOn: Schema.Int,
  current: Schema.Int,
  changed: Schema.Array(ChangedFile),
}) {
  override get message() {
    if (this.basedOn > this.current) {
      return `Nothing was saved. This artifact is on save ${this.current}, so there is no save ${this.basedOn}. Read it again and use the save number you get.`;
    }
    const changes = this.changed.map(({ path, removed }) => (removed ? `${path} (removed)` : path)).join(", ");
    return `Nothing was saved. You worked from save ${this.basedOn}, but this artifact is on save ${this.current}. Changed since: ${changes || "the title or brand kit"}. Read it again, keep those changes, then update with basedOn ${this.current}.`;
  }
}

export class InvalidSave extends Schema.TaggedError<InvalidSave>()(
  "InvalidSave",
  { message: Schema.String },
  { httpApiStatus: 400 },
) {}

export class WordsNotFound extends Schema.TaggedError<WordsNotFound>()("WordsNotFound", {}, { httpApiStatus: 409 }) {}

export class EditRefused extends Schema.TaggedError<EditRefused>()("EditRefused", { message: Schema.String }) {}

export class UploadExpired extends Schema.TaggedError<UploadExpired>()("UploadExpired", {}) {
  override get message() {
    return "Nothing was saved. An upload is unknown, already used or more than an hour old. Upload the file again.";
  }
}

export class StorageFailure extends Schema.TaggedError<StorageFailure>()("StorageFailure", {
  cause: Schema.Defect(),
}) {}
