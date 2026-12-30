import { Effect } from "effect";
import { InvalidSave, type Words, WordsNotFound } from "../artifacts/model.ts";
import type { ArtifactStore } from "../artifacts/store.ts";
import { deckFiles, isDeck } from "./deck.ts";
import { findWords } from "./words.ts";

const LONGEST_WORDS = 10_000;
const TRY_AGAIN = { times: 5, while: ({ _tag }: { readonly _tag: string }) => _tag === "SaveConflict" };

const isPage = (path: string) => /\.html?$/i.test(path);

export const handEdits = (store: ArtifactStore["Service"]) => {
  const look = Effect.fnUntraced(function* (id: string, words: Words) {
    const artifact = yield* store.get(id);
    const texts = isPage(words.page) ? yield* store.texts(id, [words.page]) : new Map<string, string>();
    const source = texts.get(words.page);
    const isSlide = isDeck(artifact) && deckFiles(artifact).includes(words.page);
    return { save: artifact.save, change: source === undefined ? undefined : findWords(source, isSlide, words) };
  });

  const renameOnce = Effect.fnUntraced(function* (id: string, title: string, by: string) {
    const { save } = yield* store.get(id);
    return yield* store.save({ id, basedOn: save, title, files: [], remove: [], by });
  });

  const changeOnce = Effect.fnUntraced(function* (id: string, words: Words, to: string, by: string) {
    const { save, change } = yield* look(id, words);
    if (change === undefined) return yield* new WordsNotFound();
    const { key } = yield* store.upload(new TextEncoder().encode(change(to)));
    return yield* store.save({ id, basedOn: save, files: [{ path: words.page, upload: key }], remove: [], by });
  });

  return {
    canChange: (id: string, words: Words) => look(id, words).pipe(Effect.map(({ change }) => change !== undefined)),
    rename: (id: string, title: string, by: string) =>
      renameOnce(id, title, by).pipe(Effect.retry(TRY_AGAIN), Effect.catchTag("SaveConflict", Effect.die)),
    changeWords: Effect.fnUntraced(function* (id: string, words: Words, to: string, by: string) {
      const wanted = to.trim();
      if (wanted === "") return yield* new InvalidSave({ message: "Write something in place of the words" });
      if (wanted.length > LONGEST_WORDS) {
        return yield* new InvalidSave({ message: `Write at most ${LONGEST_WORDS} letters` });
      }
      return yield* changeOnce(id, words, wanted, by).pipe(
        Effect.retry(TRY_AGAIN),
        Effect.catchTag("SaveConflict", Effect.die),
      );
    }),
  };
};
