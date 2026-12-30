import { Effect } from "effect";
import { FileNotFound } from "../artifacts/model.ts";
import type { ArtifactStore } from "../artifacts/store.ts";
import { textsIn } from "../artifacts/text.ts";
import { KINDS, mayBeMade } from "../kinds/index.ts";

export const openWhole = (store: ArtifactStore["Service"]) =>
  Effect.fnUntraced(function* (id: string, also: ReadonlyArray<string> = []) {
    const { artifact, files } = yield* store.read(id, ({ main, files: all }) => [
      ...KINDS[main].sources(all.map(({ path }) => path)),
      ...also,
    ]);
    return { artifact, files, texts: textsIn(files), kind: KINDS[artifact.main] };
  });

export const openFile = (store: ArtifactStore["Service"]) => {
  const open = openWhole(store);

  const openMade = Effect.fnUntraced(function* (id: string, path: string) {
    const { main, save } = yield* store.get(id);
    if (!KINDS[main].makes.includes(path)) return yield* new FileNotFound({ id, path });
    const body = open(id).pipe(Effect.map(({ kind, ...opened }): BodyInit => kind.make(opened, path)));
    return { etag: `"made-${save}"`, body, main };
  });

  return (id: string, path: string) => {
    const file = store.open(id, path).pipe(
      Effect.map(({ object, main }) => ({
        etag: object.httpEtag,
        body: Effect.succeed<BodyInit>(object.body),
        main,
      })),
    );
    return mayBeMade(path) ? file.pipe(Effect.catchTag("FileNotFound", () => openMade(id, path))) : file;
  };
};
