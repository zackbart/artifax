import { Data, Effect } from "effect";
import { DOC_PATH } from "../artifacts/main-file.ts";
import { InvalidSave } from "../artifacts/model.ts";
import type { ArtifactStore } from "../artifacts/store.ts";
import { slug } from "../kinds/kind.ts";
import { rewriteIn, untilItLands } from "./rewrite.ts";

class TextChanged extends Data.TaggedError("TextChanged") {}

const NOT_A_DOC = "That id already belongs to something that isn't a doc, so nothing was made. Start a new one.";
const UNTITLED = "Untitled";
const PICTURE = /^(.*)\.(avif|gif|jpe?g|png|svg|webp)$/i;
const LONGEST_NAME = 60;

interface NewDoc {
  readonly title?: string;
  readonly id?: string | undefined;
}

export const docs = (store: ArtifactStore["Service"]) => {
  const rewrite = rewriteIn(store);

  const addOnce = Effect.fnUntraced(function* (id: string, path: string, bytes: Uint8Array, by: string) {
    const { save } = yield* store.get(id);
    const { key } = yield* store.upload(bytes);
    return yield* store.save({ id, basedOn: save, files: [{ path, upload: key }], remove: [], by });
  });

  const findOrCreate = Effect.fnUntraced(function* (by: string, { title = UNTITLED, id }: NewDoc) {
    const [made] = id === undefined ? [] : yield* store.those([id]);
    if (made !== undefined) return made;
    const { key } = yield* store.upload(new Uint8Array());
    return yield* store.create({ id, title, files: [{ path: DOC_PATH, upload: key }], by });
  });

  return {
    start: Effect.fnUntraced(function* (by: string, doc: NewDoc = {}) {
      const found = yield* findOrCreate(by, doc);
      return found.main === DOC_PATH ? found : yield* new InvalidSave({ message: NOT_A_DOC });
    }),
    save: Effect.fnUntraced(function* (id: string, was: string, now: string, by: string) {
      return yield* rewrite({
        id,
        path: DOC_PATH,
        by,
        change: (text) => (text === was ? Effect.succeed(now) : new TextChanged()),
      }).pipe(
        Effect.map((latest) => ({ saved: true, latest })),
        Effect.catchTags({
          Busy: () => new TextChanged(),
          FileNotFound: () => new TextChanged(),
          NotText: ({ message }) => new InvalidSave({ message }),
        }),
        Effect.catchTag("TextChanged", () => store.get(id).pipe(Effect.map((latest) => ({ saved: false, latest })))),
      );
    }),
    addPicture: Effect.fnUntraced(function* (id: string, name: string, bytes: Uint8Array, by: string) {
      const [, words = "", type] = PICTURE.exec(name) ?? [];
      if (type === undefined) return yield* new InvalidSave({ message: "Add a picture, such as a PNG or a JPEG" });
      const label = slug(words).slice(0, LONGEST_NAME) || "picture";
      const path = `images/${label}-${crypto.randomUUID().slice(0, 8)}.${type.toLowerCase()}`;
      const artifact = yield* untilItLands(addOnce(id, path, bytes, by));
      return { path, artifact };
    }),
  };
};
