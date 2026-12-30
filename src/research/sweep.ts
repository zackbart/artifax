import { type Cause, Effect } from "effect";
import { attempt } from "../artifacts/attempt.ts";
import type { ResearchDatabase } from "./database.ts";

const AT_ONCE = 6;

export type Databases = DurableObjectNamespace<ResearchDatabase>;

const keepGoing = Effect.catchCause((cause: Cause.Cause<unknown>) => Effect.logError(cause));

export const eraseDeletedDatabases = Effect.fn("eraseDeletedDatabases")(function* (
  db: D1Database,
  databases: Databases,
) {
  const waiting = yield* attempt(() =>
    db.prepare("SELECT artifact_id AS id FROM databases_to_erase").all<{ id: string }>(),
  );
  yield* Effect.forEach(
    waiting.results,
    ({ id }) =>
      Effect.gen(function* () {
        yield* attempt(() => databases.getByName(id).erase());
        yield* attempt(() => db.prepare("DELETE FROM databases_to_erase WHERE artifact_id = ?").bind(id).run());
      }).pipe(keepGoing),
    { concurrency: AT_ONCE, discard: true },
  );
}, keepGoing);
