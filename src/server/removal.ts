import { Context, Effect, Layer } from "effect";
import type { ArtifactNotFound } from "../artifacts/model.ts";
import { ArtifactStore } from "../artifacts/store.ts";

interface Removed {
  readonly deleted: string;
}

export class Removal extends Context.Service<
  Removal,
  { artifact(id: string): Effect.Effect<Removed, ArtifactNotFound> }
>()("artifax/server/Removal") {
  static readonly layer = (eraseDeleted: Effect.Effect<void>) => Layer.effect(Removal, make(eraseDeleted));
}

const make = Effect.fnUntraced(function* (eraseDeleted: Effect.Effect<void>) {
  const store = yield* ArtifactStore;
  return Removal.of({
    artifact: (id) =>
      store
        .remove(id)
        .pipe(Effect.andThen(eraseDeleted), Effect.as({ deleted: id }), Effect.catchTag("StorageFailure", Effect.die)),
  });
});
