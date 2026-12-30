import { Data, Effect } from "effect";
import { DOC_PATH } from "../artifacts/main-file.ts";
import { InvalidSave } from "../artifacts/model.ts";
import type { ArtifactStore } from "../artifacts/store.ts";
import { slug } from "../kinds/kind.ts";
import { rewriteIn } from "./rewrite.ts";

class TextChanged extends Data.TaggedError("TextChanged") {}

const TITLE = "Untitled";
const PICTURE = /^(.*)\.(avif|gif|jpe?g|png|svg|webp)$/i;
const LONGEST_NAME = 60;

export const docs = (store: ArtifactStore["Service"]) => {
  const rewrite = rewriteIn(store);

  const addOnce = Effect.fnUntraced(function* (id: string, path: string, bytes: Uint8Array, by: string) {
    const { save } = yield* store.get(id);
    const { key } = yield* store.upload(bytes);
    return yield* store.save({ id, basedOn: save, files: [{ path, upload: key }], remove: [], by });
  });

  return {
    start: Effect.fnUntraced(function* (by: string) {
      const { key } = yield* store.upload(new Uint8Array());
      return yield* store.create({ title: TITLE, files: [{ path: DOC_PATH, upload: key }], by });
    }),
    save: Effect.fnUntraced(function* (id: string, was: string, now: string, by: string) {
      return yield* rewrite({
        id,
        path: DOC_PATH,
        by,
        change: (text) => (text === was ? Effect.succeed(now) : new TextChanged()),
      }).pipe(
        Effect.map((latest) => ({ saved: true, latest })),
        Effect.catchTags({ SaveConflict: () => new TextChanged(), FileNotFound: () => new TextChanged() }),
        Effect.catchTag("TextChanged", () => store.get(id).pipe(Effect.map((latest) => ({ saved: false, latest })))),
      );
    }),
    addPicture: Effect.fnUntraced(function* (id: string, name: string, bytes: Uint8Array, by: string) {
      const [, words = "", type] = PICTURE.exec(name) ?? [];
      if (type === undefined) return yield* new InvalidSave({ message: "Add a picture, such as a PNG or a JPEG" });
      const label = slug(words).slice(0, LONGEST_NAME) || "picture";
      const path = `images/${label}-${crypto.randomUUID().slice(0, 8)}.${type.toLowerCase()}`;
      const artifact = yield* addOnce(id, path, bytes, by).pipe(
        Effect.retry({ times: 5, while: ({ _tag }) => _tag === "SaveConflict" }),
        Effect.catchTag("SaveConflict", Effect.die),
      );
      return { path, artifact };
    }),
  };
};
