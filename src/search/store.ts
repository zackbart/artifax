import { Context, Effect, Layer } from "effect";
import { attempt } from "../artifacts/attempt.ts";
import type { StorageFailure } from "../artifacts/model.ts";
import { excerptOf, plain, wordsWanted } from "./excerpt.ts";
import type { Excerpt } from "./model.ts";

interface ArtifactWords {
  readonly id: string;
  readonly save: number;
  readonly words: string;
}

interface Match {
  readonly id: string;
  readonly excerpt: Excerpt | undefined;
}

export class SearchStore extends Context.Service<
  SearchStore,
  {
    outOfDate(most: number): Effect.Effect<ReadonlyArray<string>, StorageFailure>;
    put(artifact: ArtifactWords): Effect.Effect<void, StorageFailure>;
    find(wanted: string, most: number): Effect.Effect<ReadonlyArray<Match>, StorageFailure>;
  }
>()("artifax/search/SearchStore") {
  static readonly layer = (db: D1Database) => Layer.sync(SearchStore, () => make(db));
}

const MOST_BYTES = 1_000_000;
const MOST_WANTED = 20;
const LONGEST_LOOKED_THROUGH = 200_000;

const upToTheLimit = (words: string) =>
  words.slice(0, new TextEncoder().encodeInto(words, new Uint8Array(MOST_BYTES)).read);

const make = (db: D1Database): SearchStore["Service"] => {
  const outOfDate = Effect.fn("SearchStore.outOfDate")(function* (most: number) {
    const found = yield* attempt(() =>
      db
        .prepare(
          `SELECT artifacts.id FROM artifacts LEFT JOIN indexed_artifacts ON indexed_artifacts.artifact_id = artifacts.id
           WHERE indexed_artifacts.save IS NOT artifacts.save ORDER BY artifacts.updated_at DESC LIMIT ?`,
        )
        .bind(most)
        .all<{ id: string }>(),
    );
    return found.results.map(({ id }) => id);
  });

  const put = Effect.fn("SearchStore.put")(function* ({ id, save, words }: ArtifactWords) {
    yield* attempt(() =>
      db.batch([
        db
          .prepare(
            `INSERT INTO indexed_artifacts (artifact_id, save) SELECT id, save FROM artifacts WHERE id = ? AND save = ?
             ON CONFLICT (artifact_id) DO UPDATE SET save = excluded.save`,
          )
          .bind(id, save),
        db
          .prepare(
            `INSERT OR REPLACE INTO artifact_words (rowid, title, words)
             SELECT indexed_artifacts.number, artifacts.title, ?
             FROM artifacts JOIN indexed_artifacts ON indexed_artifacts.artifact_id = artifacts.id
             WHERE artifacts.id = ? AND artifacts.save = ?`,
          )
          .bind(upToTheLimit(plain(words)), id, save),
      ]),
    );
  });

  const find = Effect.fn("SearchStore.find")(function* (wanted: string, most: number) {
    const words = wordsWanted(wanted).slice(0, MOST_WANTED);
    if (words.length === 0) return [];
    const allStartingWith = words.map((word) => `"${word}"*`).join(" ");
    const found = yield* attempt(() =>
      db
        .prepare(
          `WITH best AS MATERIALIZED (
             SELECT artifact_words.rowid AS number, artifacts.id, artifacts.updated_at,
               bm25(artifact_words, 10, 1) AS score
             FROM artifact_words
             JOIN indexed_artifacts ON indexed_artifacts.number = artifact_words.rowid
             JOIN artifacts ON artifacts.id = indexed_artifacts.artifact_id
             WHERE artifact_words MATCH ?
             ORDER BY score, artifacts.updated_at DESC LIMIT ?
           )
           SELECT best.id, substr(artifact_words.words, 1, ${LONGEST_LOOKED_THROUGH}) AS words
           FROM best JOIN artifact_words ON artifact_words.rowid = best.number
           ORDER BY best.score, best.updated_at DESC`,
        )
        .bind(allStartingWith, most)
        .all<{ id: string; words: string }>(),
    );
    return found.results.map(({ id, words: text }) => ({ id, excerpt: excerptOf(text, words) }));
  });

  return SearchStore.of({ outOfDate, put, find });
};
