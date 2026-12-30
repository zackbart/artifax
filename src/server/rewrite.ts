import { Effect } from "effect";
import { type ArtifactWithFiles, FileNotFound } from "../artifacts/model.ts";
import type { ArtifactStore } from "../artifacts/store.ts";

const TRY_AGAIN = { times: 5, while: ({ _tag }: { readonly _tag: string }) => _tag === "SaveConflict" };

interface Rewrite<E> {
  readonly id: string;
  readonly path: string;
  readonly by: string;
  readonly change: (text: string, artifact: ArtifactWithFiles) => Effect.Effect<string, E>;
}

export const rewriteIn = (store: ArtifactStore["Service"]) => {
  const once = Effect.fnUntraced(function* <E>({ id, path, by, change }: Rewrite<E>) {
    const artifact = yield* store.get(id);
    const text = (yield* store.texts(id, [path])).get(path);
    if (text === undefined) return yield* new FileNotFound({ id, path });
    const wanted = yield* change(text, artifact);
    if (wanted === text) return artifact;
    const { key } = yield* store.upload(new TextEncoder().encode(wanted));
    return yield* store.save({ id, basedOn: artifact.save, files: [{ path, upload: key }], remove: [], by });
  });
  return <E extends { readonly _tag: string } = never>(rewrite: Rewrite<E>) =>
    once(rewrite).pipe(Effect.retry(TRY_AGAIN));
};

export const renameIn = (store: ArtifactStore["Service"]) => {
  const once = Effect.fnUntraced(function* (id: string, title: string, by: string) {
    const { save } = yield* store.get(id);
    return yield* store.save({ id, basedOn: save, title, files: [], remove: [], by });
  });
  return (id: string, title: string, by: string) => once(id, title, by).pipe(Effect.retry(TRY_AGAIN));
};
