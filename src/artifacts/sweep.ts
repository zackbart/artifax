import { Clock, Effect } from "effect";
import { attempt } from "./attempt.ts";

const GRACE_FOR_OPEN_DOWNLOADS_MS = 5 * 60 * 1000;
const BATCH = 500;

export const sweepExpiredFiles = Effect.fn("sweepExpiredFiles")(function* (db: D1Database, bucket: R2Bucket) {
  const now = yield* Clock.currentTimeMillis;
  const expired = yield* attempt(() =>
    db
      .prepare("SELECT key FROM blobs WHERE expires_at <= ? ORDER BY expires_at LIMIT ?")
      .bind(now - GRACE_FOR_OPEN_DOWNLOADS_MS, BATCH)
      .all<{ key: string }>(),
  );
  const keys = expired.results.map((blob) => blob.key);
  if (keys.length === 0) return 0;
  yield* attempt(() => bucket.delete(keys));
  yield* attempt(() =>
    db.prepare("DELETE FROM blobs WHERE key IN (SELECT value FROM json_each(?))").bind(JSON.stringify(keys)).run(),
  );
  return keys.length;
});
