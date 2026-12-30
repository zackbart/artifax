import type { Editor } from "@tiptap/core";
import { element } from "./dom.ts";

const KINDS = ["avif", "gif", "jpeg", "png", "svg+xml", "webp"].map((kind) => `image/${kind}`);

export const picturesIn = (files: FileList | undefined | null) =>
  [...(files ?? [])].filter(({ type }) => KINDS.includes(type));

export interface Pictures {
  readonly add: (files: ReadonlyArray<File>) => Promise<void>;
  readonly choose: () => void;
}

export const pictures = (
  editor: () => Editor,
  upload: (name: string, bytes: ArrayBuffer) => Promise<string | null>,
  say: (words: string) => void,
): Pictures => {
  const add = async (files: ReadonlyArray<File>) => {
    for (const file of files) {
      say("Adding the picture…");
      const extension = file.type.slice("image/".length).replace("+xml", "");
      const name = /\.\w+$/.test(file.name) ? file.name : `picture.${extension}`;
      const path = await upload(name, await file.arrayBuffer());
      if (path === null) return say("The picture wasn't added. Try again.");
      editor()
        .chain()
        .focus()
        .setImage({ src: path, alt: name.replace(/\.\w+$/, "") })
        .run();
      say("");
    }
  };
  return {
    add,
    choose: () => {
      const input = element("input", { type: "file", accept: KINDS.join(","), multiple: true });
      input.addEventListener("change", () => void add(picturesIn(input.files)));
      input.click();
    },
  };
};
