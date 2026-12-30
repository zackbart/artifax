import { Effect, Schedule } from "effect";
import { type ArtifactWithFiles, Busy, FileNotFound, NotText, type SaveConflict } from "../artifacts/model.ts";
import type { ArtifactStore } from "../artifacts/store.ts";
import { textIn } from "../artifacts/text.ts";

const MOST_TRIES = 12;
const SOON = Schedule.exponential("10 millis", 1.6).pipe(Schedule.jittered);

export const untilItLands = <A, E extends { readonly _tag: string }>(save: Effect.Effect<A, E | SaveConflict>) =>
  save.pipe(
    Effect.retry({ times: MOST_TRIES, schedule: SOON, while: ({ _tag }) => _tag === "SaveConflict" }),
    Effect.catchTag("SaveConflict", () => new Busy()),
  );

interface Rewrite<E> {
  readonly id: string;
  readonly path: string;
  readonly by: string;
  readonly change: (text: string, artifact: ArtifactWithFiles) => Effect.Effect<string, E>;
}

export const rewriteIn = (store: ArtifactStore["Service"]) => {
  const once = Effect.fnUntraced(function* <E>({ id, path, by, change }: Rewrite<E>) {
    const { artifact, files } = yield* store.read(id, () => [path]);
    const bytes = files.get(path);
    if (bytes === undefined) return yield* new FileNotFound({ id, path });
    const current = textIn(bytes);
    if (current === undefined) return yield* new NotText({ path });
    const wanted = yield* change(current.text, artifact);
    if (wanted === current.text) return artifact;
    const { key } = yield* store.upload(new TextEncoder().encode(current.mark + wanted));
    return yield* store.save({ id, basedOn: artifact.save, files: [{ path, upload: key }], remove: [], by });
  });
  return <E extends { readonly _tag: string } = never>(rewrite: Rewrite<E>) => untilItLands(once(rewrite));
};

export const renameIn = (store: ArtifactStore["Service"]) => {
  const once = Effect.fnUntraced(function* (id: string, title: string, by: string) {
    const { save } = yield* store.get(id);
    return yield* store.save({ id, basedOn: save, title, files: [], remove: [], by });
  });
  return (id: string, title: string, by: string) => untilItLands(once(id, title, by));
};
