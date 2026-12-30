import type { Editor } from "@tiptap/core";
import type { Transaction } from "@tiptap/pm/state";
import { BIGGEST_FILE } from "../../../limits.ts";
import { element } from "./dom.ts";

const KINDS = ["avif", "gif", "jpeg", "png", "svg+xml", "webp"].map((kind) => `image/${kind}`);

const NOT_ADDED = "The picture wasn't added. Try again.";

export const picturesIn = (files: FileList | undefined | null) =>
  [...(files ?? [])].filter(({ type }) => KINDS.includes(type));

export interface Pictures {
  readonly add: (files: ReadonlyArray<File>) => void;
  readonly choose: () => void;
}

const keepPlace = (editor: Editor) => {
  let at = editor.state.selection.to;
  const follow = ({ transaction }: { readonly transaction: Transaction }) => {
    at = transaction.mapping.map(at);
  };
  editor.on("transaction", follow);
  return {
    put: (src: string, alt: string) =>
      editor.commands.insertContentAt(at, { type: "image", attrs: { src, alt } }, { updateSelection: false }),
    letGo: () => void editor.off("transaction", follow),
  };
};

export const pictures = (
  editor: () => Editor,
  upload: (name: string, bytes: ArrayBuffer) => Promise<string | null>,
  say: (words: string) => void,
): Pictures => {
  let queue = Promise.resolve();

  const addOne = async (file: File, place: ReturnType<typeof keepPlace>) => {
    say("Adding the picture…");
    const extension = file.type.slice("image/".length).replace("+xml", "");
    const name = /\.\w+$/.test(file.name) ? file.name : `picture.${extension}`;
    const path = await upload(name, await file.arrayBuffer());
    if (path !== null) place.put(path, name.replace(/\.\w+$/, ""));
    say(path === null ? NOT_ADDED : "");
  };

  const add = (files: ReadonlyArray<File>) => {
    if (files.some(({ size }) => size > BIGGEST_FILE)) {
      return say(`A picture can be at most ${BIGGEST_FILE / 1024 / 1024} MB, so nothing was added.`);
    }
    editor().commands.deleteSelection();
    const place = keepPlace(editor());
    const addAll = async (before: Promise<void>) => {
      await before;
      for (const file of files) await addOne(file, place).catch(() => say(NOT_ADDED));
      place.letGo();
    };
    queue = addAll(queue);
  };

  return {
    add,
    choose: () => {
      const input = element("input", { type: "file", accept: KINDS.join(","), multiple: true });
      input.addEventListener("change", () => {
        editor().commands.focus();
        add(picturesIn(input.files));
      });
      input.click();
    },
  };
};
