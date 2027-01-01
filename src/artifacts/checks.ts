import { Effect, Schema } from "effect";
import { ENTRY_PATH, isMainFile, KIND_NAMES, MAIN_FILES, type MainFile, mayHold, RESEARCH_PATH } from "./main-file.ts";
import { FilePath, InvalidSave, MAX_FILES_PER_SAVE, RemovedPath, Title } from "./model.ts";

const checked = <A>(schema: Schema.Codec<A>, value: A) =>
  Schema.decodeEffect(schema)(value).pipe(Effect.mapError((issue) => new InvalidSave({ message: issue.message })));

const checkPaths = Effect.fnUntraced(function* (paths: ReadonlyArray<string>, remove: ReadonlyArray<string> = []) {
  const all = [...paths, ...remove];
  if (all.length > MAX_FILES_PER_SAVE) {
    return yield* new InvalidSave({ message: `A save can change at most ${MAX_FILES_PER_SAVE} files` });
  }
  yield* Effect.forEach(paths, (path) => checked(FilePath, path), { discard: true });
  yield* Effect.forEach(remove, (path) => checked(RemovedPath, path), { discard: true });
  const repeated = all.find((path, index) => all.indexOf(path) !== index);
  if (repeated !== undefined) return yield* new InvalidSave({ message: `${repeated} is listed twice` });
});

interface NewArtifact {
  readonly title: string;
  readonly files: ReadonlyArray<{ readonly path: string }>;
}

interface ArtifactChange {
  readonly title?: string | undefined;
  readonly brandId?: string | null | undefined;
  readonly files: ReadonlyArray<{ readonly path: string }>;
  readonly remove: ReadonlyArray<string>;
}

export const mainFileStays = (main: string) =>
  new InvalidSave({ message: `${main} is the main file and can't be removed` });

export const checkTitle = (title: string) => checked(Title, title);

export const checkNew = Effect.fnUntraced(function* (wanted: NewArtifact) {
  const title = yield* checkTitle(wanted.title);
  const paths = wanted.files.map(({ path }) => path);
  yield* checkPaths(paths);
  const mains: ReadonlyArray<MainFile> = paths.filter(isMainFile);
  const main = mains.includes(RESEARCH_PATH) ? RESEARCH_PATH : mains[0];
  if (main === undefined || mains.some((path) => !mayHold(main, path))) {
    return yield* new InvalidSave({
      message: `Include exactly one main file: ${MAIN_FILES.map((path) => `${path} for ${KIND_NAMES[path]}`).join(", or ")}`,
    });
  }
  return { title, main };
});

export const checkChange = Effect.fnUntraced(function* ({ title, brandId, files, remove }: ArtifactChange) {
  const newTitle = title === undefined ? undefined : yield* checkTitle(title);
  yield* checkPaths(
    files.map(({ path }) => path),
    remove,
  );
  const main = remove.find((path) => path !== ENTRY_PATH && isMainFile(path));
  if (main !== undefined) {
    return yield* mainFileStays(main);
  }
  if (newTitle === undefined && brandId === undefined && files.length + remove.length === 0) {
    return yield* new InvalidSave({ message: "Nothing to save" });
  }
  return { title: newTitle };
});
