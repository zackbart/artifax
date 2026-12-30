import { Effect } from "effect";
import { StorageFailure } from "./model.ts";

export const attempt = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({ try: run, catch: (cause) => new StorageFailure({ cause }) });
