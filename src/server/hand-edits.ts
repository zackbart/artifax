import { Effect } from "effect";
import { InvalidSave, type WordChange, type Words, WordsNotFound } from "../artifacts/model.ts";
import type { ArtifactStore } from "../artifacts/store.ts";
import { textsIn } from "../artifacts/text.ts";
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
      const { artifact, files } = yield* store.read(id, () => (isHtml(words.page) ? [words.page] : []));
      const source = textsIn(files).get(words.page);
      return (
        source !== undefined && findWords(source, KINDS[artifact.main].isFragment(words.page), words) !== undefined
      );
    }),
    rename,
    changeWords: Effect.fnUntraced(
      function* (id: string, { to, save, ...words }: WordChange, by: string) {
        const wanted = to.trim();
        if (wanted === "") return yield* new InvalidSave({ message: "Write something in place of the words" });
        if (wanted.length > LONGEST_WORDS) {
          return yield* new InvalidSave({ message: `Write at most ${LONGEST_WORDS} letters` });
        }
        return yield* rewrite({
          id,
          path: words.page,
          by,
          change: (source, { main, files }) => {
            const isAsSeen = files.some(({ path, changedIn }) => path === words.page && changedIn <= save);
            const change =
              isHtml(words.page) && (isAsSeen || words.of === 1)
                ? findWords(source, KINDS[main].isFragment(words.page), words)
                : undefined;
            return change === undefined ? new WordsNotFound() : Effect.succeed(change(wanted));
          },
        });
      },
      Effect.catchTags({
        FileNotFound: () => new WordsNotFound(),
        NotText: () => new WordsNotFound(),
      }),
    ),
  };
};
