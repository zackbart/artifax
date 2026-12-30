import "./style.css";
import { Editor, Extension } from "@tiptap/core";
import { Fragment, Slice } from "@tiptap/pm/model";
import { Placeholder } from "@tiptap/extensions";
import type { FromPage, ToPage } from "../../../bridge/messages.ts";
import { readBlocks } from "../text/read.ts";
import { EXTENSIONS } from "../text/schema.ts";
import { formatBar } from "./bar.ts";
import { DIVIDER, LISTS, PICTURE_FACE, STYLES, TABLE } from "./blocks.ts";
import { button, element } from "./dom.ts";
import { pictures, picturesIn } from "./pictures.ts";
import { type Choice, slashMenu } from "./slash.ts";
import { syncDoc } from "./sync.ts";

const NOTICE_FOR_MS = 10_000;
const RENAME_AFTER_MS = 800;
const FROM_OUTSIDE = 'img:not([src]), img[src^="//"], img[src*=":"]';

const send = (message: FromPage) => window.parent.postMessage(message, "*");
const page = document.querySelector<HTMLElement>("article");
const title = document.querySelector<HTMLElement>("h1");

const notices = () => {
  const place = element("output", { className: "notice" });
  let quiet: number | undefined;
  const say = (words: string, ...actions: ReadonlyArray<HTMLElement>) => {
    window.clearTimeout(quiet);
    place.replaceChildren(...(words === "" ? [] : [element("span", {}, words), ...actions]));
  };
  return {
    place,
    say,
    sayBriefly: (words: string, ...actions: ReadonlyArray<HTMLElement>) => {
      say(words, ...actions);
      quiet = window.setTimeout(() => say(""), NOTICE_FOR_MS);
    },
  };
};

const editTitle = (heading: HTMLElement, onDone: () => void) => {
  let sent = heading.textContent ?? "";
  let timer: number | undefined;
  const rename = () => {
    window.clearTimeout(timer);
    const wanted = (heading.textContent ?? "").replaceAll(/\s+/g, " ").trim().slice(0, 200);
    if (wanted === "" || wanted === sent) return;
    sent = wanted;
    send({ artifax: "renameDoc", title: wanted });
  };
  heading.contentEditable = "plaintext-only";
  heading.ariaLabel = "Title";
  heading.role = "textbox";
  heading.addEventListener("input", () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(rename, RENAME_AFTER_MS);
  });
  heading.addEventListener("blur", () => {
    rename();
    if ((heading.textContent ?? "").trim() === "") heading.textContent = sent;
  });
  heading.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.isComposing) return;
    event.preventDefault();
    onDone();
  });
  return (latest: string) => {
    if (document.activeElement === heading || latest === sent) return;
    sent = latest;
    heading.textContent = latest;
  };
};

const withoutOutsidePictures = (html: string) => {
  const pasted = new DOMParser().parseFromString(html, "text/html");
  for (const picture of pasted.querySelectorAll(FROM_OUTSIDE)) picture.remove();
  return pasted.body.innerHTML;
};

const start = async (place: HTMLElement, heading: HTMLElement, isNew: boolean) => {
  const read = async () => {
    const answer = await fetch("doc.md");
    if (!answer.ok) throw new Error(`The doc answered ${answer.status}`);
    return answer.text();
  };
  const text = await read();
  const { place: notice, say, sayBriefly } = notices();

  let answerPicture: ((path: string | null) => void) | undefined;
  const upload = (name: string, bytes: ArrayBuffer) =>
    new Promise<string | null>((resolve) => {
      answerPicture = resolve;
      send({ artifax: "addPicture", name, bytes });
    });
  const added = pictures(() => editor, upload, say);

  const choices: ReadonlyArray<Choice> = [
    ...[...STYLES, ...LISTS, TABLE, DIVIDER].map((block) => ({
      ...block,
      run: (current: Editor) => void block.put(current.chain().focus()).run(),
    })),
    { label: "Picture", words: "image photo", face: PICTURE_FACE, run: added.choose },
  ];
  const { menu, extension: slash } = slashMenu(choices);
  const keys = Extension.create({
    name: "docKeys",
    addKeyboardShortcuts: () => ({
      "Mod-k": () => {
        format.editLink();
        return true;
      },
      "Enter": ({ editor: current }) =>
        current.isActive("table") &&
        (current.commands.goToNextCell() || current.chain().addRowAfter().goToNextCell().run()),
    }),
  });

  place.replaceChildren();
  const editor: Editor = new Editor({
    element: { mount: place },
    extensions: [
      ...EXTENSIONS,
      Placeholder.configure({ placeholder: "Write, or type / to add something" }),
      slash,
      keys,
    ],
    content: { type: "doc", content: readBlocks(text).flatMap(({ content }) => [...content]) },
    editorProps: {
      attributes: { "aria-label": "Doc", "role": "textbox", "aria-multiline": "true" },
      transformPastedHTML: withoutOutsidePictures,
      handlePaste: (view, { clipboardData }) => {
        const files = picturesIn(clipboardData?.files);
        if (files.length > 0) {
          void added.add(files);
          return true;
        }
        const pasted = clipboardData?.getData("text/plain") ?? "";
        if (clipboardData?.types.includes("text/html") === true || view.state.selection.$from.parent.type.spec.code) {
          return false;
        }
        const content = readBlocks(pasted).flatMap((block) => [...block.content]);
        if (content.every(({ type }) => type === "paragraph")) return false;
        const nodes = content.map((node) => view.state.schema.nodeFromJSON(node));
        view.dispatch(view.state.tr.replaceSelection(new Slice(Fragment.from(nodes), 0, 0)).scrollIntoView());
        return true;
      },
      handleDrop: (view, event) => {
        const files = picturesIn(event.dataTransfer?.files);
        if (files.length === 0) return false;
        const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
        if (at !== null) editor.commands.setTextSelection(at.pos);
        void added.add(files);
        return true;
      },
    },
  });

  const format = formatBar(editor, added.choose);
  document.body.append(element("footer", {}, notice, format.linkForm, format.bar), menu);

  const sync = syncDoc(editor, text, {
    read,
    save: (was, now) => send({ artifax: "saveDoc", was, now }),
    state: (state) => send({ artifax: "docState", state }),
    clashed: (by) =>
      say(
        `${by} changed the same part you did.`,
        button("Keep mine", "Keep mine", () => sync.choose("mine")),
        button("Use theirs", "Use theirs", () => sync.choose("theirs")),
      ),
    settled: () => say(""),
    broughtIn: (by, undo) =>
      sayBriefly(
        `${by} changed this doc.`,
        button("Undo their change", "Undo", () => {
          if (undo()) say("");
          else sayBriefly("That part has changed again since, so it can't be undone.");
        }),
      ),
  });
  const showTitle = editTitle(heading, () => editor.commands.focus("start"));
  document.addEventListener("visibilitychange", sync.flush);
  window.addEventListener("blur", sync.flush);

  if (isNew) {
    heading.focus();
    getSelection()?.selectAllChildren(heading);
  }

  return (message: ToPage) => {
    if (message.artifax === "docSaved") sync.saved(message.answer, message.by);
    if (message.artifax === "docChanged") {
      showTitle(message.title);
      sync.changed(message.by);
    }
    if (message.artifax === "pictureAdded") answerPicture?.(message.path);
  };
};

let hear: ReturnType<typeof start> | undefined;

window.addEventListener("message", ({ source, data }: MessageEvent<ToPage>) => {
  if (source !== window.parent || page === null || title === null) return;
  if (data.artifax === "print") window.print();
  if (data.artifax === "editDoc") hear ??= start(page, title, data.isNew);
  void hear?.then((tell) => tell(data));
});
