import { Effect } from "effect";
import { FileNotFound } from "../artifacts/model.ts";
import type { ArtifactStore } from "../artifacts/store.ts";
import { KINDS, mayBeMade } from "../kinds/index.ts";

export const openFile = (store: ArtifactStore["Service"]) => {
  const openMade = Effect.fnUntraced(function* (id: string, path: string) {
    const artifact = yield* store.get(id);
    const kind = KINDS[artifact.main];
    if (!kind.makes.includes(path)) return yield* new FileNotFound({ id, path });
    const texts = yield* store.texts(id, kind.sources(artifact.files.map((file) => file.path)));
    return {
      etag: `"made-${artifact.save}"`,
      body: kind.make({ artifact, texts }, path) as BodyInit,
      main: artifact.main,
    };
  });

  return (id: string, path: string) => {
    const file = store
      .open(id, path)
      .pipe(Effect.map(({ object, main }) => ({ etag: object.httpEtag, body: object.body as BodyInit, main })));
    return mayBeMade(path) ? file.pipe(Effect.catchTag("FileNotFound", () => openMade(id, path))) : file;
  };
};
