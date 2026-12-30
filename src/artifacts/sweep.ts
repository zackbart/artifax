import { Clock, Effect } from "effect";
import { attempt } from "./attempt.ts";

const GRACE_FOR_OPEN_DOWNLOADS_MS = 5 * 60 * 1000;
const BATCH = 500;
const MOST_BATCHES = 40;

const sweepBatch = Effect.fnUntraced(function* (db: D1Database, bucket: R2Bucket, expiredBy: number) {
  const claimed = yield* attempt(() =>
    db
      .prepare(
        `UPDATE blobs SET taken = 1
         WHERE key IN (SELECT key FROM blobs WHERE expires_at <= ? ORDER BY expires_at LIMIT ?)
         RETURNING key`,
      )
      .bind(expiredBy, BATCH)
      .all<{ key: string }>(),
  );
  const keys = claimed.results.map(({ key }) => key);
  if (keys.length === 0) return 0;
  yield* attempt(() => bucket.delete(keys));
  yield* attempt(() =>
    db
      .prepare("DELETE FROM blobs WHERE key IN (SELECT value FROM json_each(?)) AND expires_at <= ?")
      .bind(JSON.stringify(keys), expiredBy)
      .run(),
  );
  return keys.length;
});

export const sweepExpiredFiles = Effect.fn("sweepExpiredFiles")(function* (db: D1Database, bucket: R2Bucket) {
  const expiredBy = (yield* Clock.currentTimeMillis) - GRACE_FOR_OPEN_DOWNLOADS_MS;
  let swept = 0;
  for (let batch = 0; batch < MOST_BATCHES; batch += 1) {
    const count = yield* sweepBatch(db, bucket, expiredBy);
    swept += count;
    if (count < BATCH) break;
  }
  return swept;
});
