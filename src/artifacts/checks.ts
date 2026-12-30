import { Effect, Schema } from "effect";
import { isMainFile, KIND_NAMES, MAIN_FILES, type MainFile } from "./main-file.ts";
import { FilePath, InvalidSave, MAX_FILES_PER_SAVE, Title } from "./model.ts";

const checked = <A>(schema: Schema.Codec<A>, value: A) =>
  Schema.decodeEffect(schema)(value).pipe(Effect.mapError((issue) => new InvalidSave({ message: issue.message })));

const checkPaths = Effect.fnUntraced(function* (paths: ReadonlyArray<string>) {
  if (paths.length > MAX_FILES_PER_SAVE) {
    return yield* new InvalidSave({ message: `A save can change at most ${MAX_FILES_PER_SAVE} files` });
  }
  yield* Effect.forEach(paths, (path) => checked(FilePath, path), { discard: true });
  const repeated = paths.find((path, index) => paths.indexOf(path) !== index);
  if (repeated !== undefined) return yield* new InvalidSave({ message: `${repeated} is listed twice` });
});

interface NewArtifact {
  readonly title: string;
  readonly files: ReadonlyArray<{ readonly path: string }>;
}

interface ArtifactChange {
  readonly title?: string | undefined;
  readonly files: ReadonlyArray<{ readonly path: string }>;
  readonly remove: ReadonlyArray<string>;
}

export const checkTitle = (title: string) => checked(Title, title);

export const checkNew = Effect.fnUntraced(function* (wanted: NewArtifact) {
  const title = yield* checkTitle(wanted.title);
  const paths = wanted.files.map(({ path }) => path);
  yield* checkPaths(paths);
  const [main, another]: ReadonlyArray<MainFile> = paths.filter(isMainFile);
  if (main === undefined || another !== undefined) {
    return yield* new InvalidSave({
      message: `Include exactly one main file: ${MAIN_FILES.map((path) => `${path} for ${KIND_NAMES[path]}`).join(", or ")}`,
    });
  }
  return { title, main };
});

export const checkChange = Effect.fnUntraced(function* ({ title, files, remove }: ArtifactChange) {
  const newTitle = title === undefined ? undefined : yield* checkTitle(title);
  yield* checkPaths([...files.map(({ path }) => path), ...remove]);
  const main = remove.find(isMainFile);
  if (main !== undefined) {
    return yield* new InvalidSave({ message: `${main} is the main file and can't be removed` });
  }
  if (newTitle === undefined && files.length + remove.length === 0) {
    return yield* new InvalidSave({ message: "Nothing to save" });
  }
  return { title: newTitle };
});
