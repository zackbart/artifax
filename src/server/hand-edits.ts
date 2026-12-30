import { Effect } from "effect";
import { InvalidSave, type Words, WordsNotFound } from "../artifacts/model.ts";
import type { ArtifactStore } from "../artifacts/store.ts";
import { KINDS } from "../kinds/index.ts";
import { isHtml } from "../kinds/kind.ts";
import { renameIn, rewriteIn } from "./rewrite.ts";
import { findWords } from "./words.ts";

const LONGEST_WORDS = 10_000;

export const handEdits = (store: ArtifactStore["Service"]) => {
  const rename = renameIn(store);
  const rewrite = rewriteIn(store);

  return {
    canChange: Effect.fnUntraced(function* (id: string, words: Words) {
      const { main } = yield* store.get(id);
      if (!isHtml(words.page)) return false;
      const source = (yield* store.texts(id, [words.page])).get(words.page);
      return source !== undefined && findWords(source, KINDS[main].isFragment(words.page), words) !== undefined;
    }),
    rename: (id: string, title: string, by: string) =>
      rename(id, title, by).pipe(Effect.catchTag("SaveConflict", Effect.die)),
    changeWords: Effect.fnUntraced(
      function* (id: string, words: Words, to: string, by: string) {
        const wanted = to.trim();
        if (wanted === "") return yield* new InvalidSave({ message: "Write something in place of the words" });
        if (wanted.length > LONGEST_WORDS) {
          return yield* new InvalidSave({ message: `Write at most ${LONGEST_WORDS} letters` });
        }
        return yield* rewrite({
          id,
          path: words.page,
          by,
          change: (source, { main }) => {
            const change = isHtml(words.page)
              ? findWords(source, KINDS[main].isFragment(words.page), words)
              : undefined;
            return change === undefined ? new WordsNotFound() : Effect.succeed(change(wanted));
          },
        });
      },
      Effect.catchTags({ SaveConflict: Effect.die, FileNotFound: () => new WordsNotFound() }),
    ),
  };
};
