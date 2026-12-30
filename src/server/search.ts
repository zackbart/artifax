import { Context, Effect, Layer } from "effect";
import type { Artifact, ArtifactWithFiles, StorageFailure } from "../artifacts/model.ts";
import { ArtifactStore } from "../artifacts/store.ts";
import { textsIn } from "../artifacts/text.ts";
import { KINDS } from "../kinds/index.ts";
import { isHtml } from "../kinds/kind.ts";
import type { Excerpt } from "../search/model.ts";
import { SearchStore } from "../search/store.ts";

const BATCH = 40;
const MOST_BATCHES = 5;
const AT_ONCE = 4;
const MOST_BYTES_EACH = 4_000_000;

interface Found {
  readonly artifact: Artifact;
  readonly excerpt: Excerpt | undefined;
}

export class Search extends Context.Service<
  Search,
  {
    find(
      words: string,
      most: number,
    ): Effect.Effect<{ readonly found: ReadonlyArray<Found>; readonly isComplete: boolean }, StorageFailure>;
    catchUp(): Effect.Effect<void, StorageFailure>;
  }
>()("artifax/server/Search") {
  static readonly layer = Layer.effect(
    Search,
    Effect.suspend(() => make),
  );
}

const worthReading = ({ main, files }: ArtifactWithFiles) => {
  let room = MOST_BYTES_EACH;
  return files
    .filter(({ path }) => path === main || isHtml(path))
    .toSorted((a, b) => a.size - b.size)
    .filter(({ size }) => {
      room -= size;
      return room >= 0;
    })
    .map(({ path }) => path);
};

const make = Effect.gen(function* () {
  const store = yield* ArtifactStore;
  const index = yield* SearchStore;

  const readAgain = Effect.fnUntraced(
    function* (id: string) {
      const { artifact, files } = yield* store.read(id, worthReading);
      const words = KINDS[artifact.main].words({ artifact, texts: textsIn(files) });
      yield* index.put({ id, save: artifact.save, words });
    },
    Effect.catchTag("ArtifactNotFound", () => Effect.void),
    Effect.catchCause((cause) => Effect.logError(cause)),
  );

  const catchUpOnce = Effect.fnUntraced(function* () {
    const ids = yield* index.outOfDate(BATCH + 1);
    yield* Effect.forEach(ids.slice(0, BATCH), readAgain, { concurrency: AT_ONCE, discard: true });
    return ids.length <= BATCH;
  });

  const catchUp = Effect.fn("Search.catchUp")(function* () {
    for (let batch = 0; batch < MOST_BATCHES; batch += 1) if (yield* catchUpOnce()) return;
  });

  const find = Effect.fn("Search.find")(function* (words: string, most: number) {
    const isComplete = yield* catchUpOnce();
    const matches = yield* index.find(words, most);
    const excerpts = new Map(matches.map(({ id, excerpt }) => [id, excerpt]));
    const artifacts = yield* store.those([...excerpts.keys()]);
    return { found: artifacts.map((artifact) => ({ artifact, excerpt: excerpts.get(artifact.id) })), isComplete };
  });

  return Search.of({ find, catchUp });
});
