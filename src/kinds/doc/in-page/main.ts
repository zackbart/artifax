import "./style.css";
import { Editor, Extension } from "@tiptap/core";
import { Fragment, Slice } from "@tiptap/pm/model";
import { Placeholder } from "@tiptap/extensions";
import type { DocState, FromPage, ToPage } from "../../../bridge/messages.ts";
import { LONGEST_DOC } from "../../../limits.ts";
import { readBlocks } from "../text/read.ts";
import { EXTENSIONS } from "../text/schema.ts";
import { formatBar } from "./bar.ts";
import { DIVIDER, LISTS, PICTURE_FACE, STYLES, TABLE } from "./blocks.ts";
import { button, element } from "./dom.ts";
import { pictures, picturesIn } from "./pictures.ts";
import { type Choice, slashMenu } from "./slash.ts";
import { syncDoc } from "./sync.ts";
import { editTitle } from "./title.ts";

const NOTICE_FOR_MS = 10_000;
const FROM_OUTSIDE = 'img:not([src]), img[src^="//"], img[src*=":"]';

const send = (message: FromPage) => window.parent.postMessage(message, "*");
const page = document.querySelector<HTMLElement>("article");
const title = document.querySelector<HTMLElement>("h1");

const notices = () => {
  const place = element("output", { className: "notice" });
  let question: ReadonlyArray<Node> = [];
  let words: ReadonlyArray<Node> = [];
  let quiet: number | undefined;
  const show = () => place.replaceChildren(...(question.length > 0 ? question : words));
  const say = (text: string, ...actions: ReadonlyArray<HTMLElement>) => {
    window.clearTimeout(quiet);
    words = text === "" ? [] : [element("span", {}, text), ...actions];
    show();
  };
  return {
    place,
    say,
    sayBriefly: (text: string, ...actions: ReadonlyArray<HTMLElement>) => {
      say(text, ...actions);
      quiet = window.setTimeout(() => say(""), NOTICE_FOR_MS);
    },
    ask: (text: string, ...answers: ReadonlyArray<HTMLElement>) => {
      question = [element("span", {}, text), ...answers];
      show();
    },
    answered: () => {
      question = [];
      show();
    },
  };
};

const statesOf = (tell: (state: DocState) => void) => {
  const states = new Map<string, DocState>();
  return (part: string) => (state: DocState) => {
    states.set(part, state);
    const all = [...states.values()];
    tell(all.find((one) => one === "failed") ?? all.find((one) => one === "saving") ?? "saved");
  };
};

const freshAddress = () => {
  const base = element("base");
  return (address: string) => {
    base.href = address;
    document.head.prepend(base);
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
  const { place: notice, say, sayBriefly, ask, answered } = notices();
  if (text.length > LONGEST_DOC) {
    document.body.append(element("footer", {}, notice));
    say("This doc is too long to write in here. Ask for it to be split up.");
    return () => {};
  }
  const stateOf = statesOf((state) => send({ artifax: "docState", state }));
  const reachAt = freshAddress();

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
          added.add(files);
          return true;
        }
        const pasted = clipboardData?.getData("text/plain") ?? "";
        if (clipboardData?.types.includes("text/html") === true || view.state.selection.$from.parent.type.spec.code) {
          return false;
        }
        if (editor.isActive("table")) {
          view.dispatch(view.state.tr.insertText(pasted.trim().replaceAll(/\s+/g, " ")).scrollIntoView());
          return true;
        }
        const nodes = readBlocks(pasted)
          .flatMap(({ content }) => [...content])
          .map((node) => view.state.schema.nodeFromJSON(node));
        const isWords = nodes.every(({ type }) => type.name === "paragraph");
        const isPlain = nodes.every(({ children }) =>
          children.every(({ isText, marks }) => isText && marks.length === 0),
        );
        if (isWords && isPlain) return false;
        const openSides = isWords ? 1 : 0;
        const slice = new Slice(Fragment.from(nodes), openSides, openSides);
        view.dispatch(view.state.tr.replaceSelection(slice).scrollIntoView());
        return true;
      },
      handleDrop: (view, event) => {
        const files = picturesIn(event.dataTransfer?.files);
        if (files.length === 0) return false;
        const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
        if (at !== null) editor.commands.setTextSelection(at.pos);
        added.add(files);
        return true;
      },
    },
  });

  const format = formatBar(editor, added.choose);
  document.body.append(element("footer", {}, notice, format.linkForm, format.bar), menu);

  const sync = syncDoc(editor, text, {
    read,
    save: (was, now) => send({ artifax: "saveDoc", was, now }),
    state: stateOf("text"),
    tooLong: () => ask("This doc is too long to save. Take something out."),
    clashed: (by) =>
      ask(
        `${by} changed the same part you did.`,
        button("Keep mine", "Keep mine", () => sync.choose("mine")),
        button("Use theirs", "Use theirs", () => sync.choose("theirs")),
      ),
    settled: answered,
    broughtIn: (by, undo) =>
      sayBriefly(
        `${by} changed this doc.`,
        button("Undo their change", "Undo", () => {
          if (undo()) say("");
          else sayBriefly("That part has changed again since, so it can't be undone.");
        }),
      ),
  });
  const name = editTitle(heading, {
    save: (wanted) => send({ artifax: "renameDoc", title: wanted }),
    state: stateOf("title"),
    done: () => editor.commands.focus("start"),
  });
  const flush = () => {
    sync.flush();
    name.flush();
  };
  document.addEventListener("visibilitychange", flush);
  window.addEventListener("blur", flush);

  window.addEventListener("dragover", (event) => event.preventDefault());
  window.addEventListener("drop", (event) => {
    if (event.defaultPrevented) return;
    event.preventDefault();
    const files = picturesIn(event.dataTransfer?.files);
    if (files.length === 0) return;
    if (event.clientY > editor.view.dom.getBoundingClientRect().bottom)
      editor.commands.setTextSelection(editor.state.doc.content.size);
    added.add(files);
  });

  if (isNew) {
    heading.focus();
    getSelection()?.selectAllChildren(heading);
  }

  return (message: ToPage) => {
    if (message.artifax === "docSaved") sync.saved(message.answer, message.by);
    if (message.artifax === "docRenamed") name.saved(message.isSaved);
    if (message.artifax === "docChanged") {
      reachAt(message.address);
      name.show(message.title);
      sync.changed(message.by);
    }
    if (message.artifax === "pictureAdded") {
      reachAt(message.address);
      answerPicture?.(message.path);
    }
  };
};

const syncStylesheet = (attribute: string, href: string | null, nonBlocking = false) => {
  const existing = document.querySelector<HTMLLinkElement>(`link[${attribute}]`);
  if (href === null) {
    existing?.remove();
    return;
  }
  const wanted = new URL(href, window.location.href).href;
  if (existing !== null) {
    if (existing.href !== wanted) existing.href = wanted;
    return;
  }
  const link = element("link", { rel: "stylesheet", href: wanted });
  link.setAttribute(attribute, "");
  if (nonBlocking) {
    link.media = "print";
    link.addEventListener("load", () => {
      link.media = "all";
    });
  }
  document.head.prepend(link);
};

const refreshBrandImages = (place: HTMLElement, address: string, version: string) => {
  for (const picture of place.querySelectorAll<HTMLImageElement>("img")) {
    const raw = picture.dataset["artifaxBrandSrc"] ?? picture.getAttribute("src") ?? "";
    const path = raw.split("?")[0] ?? "";
    if (!path.startsWith("_brand/")) continue;
    picture.dataset["artifaxBrandSrc"] = path;
    const wanted = new URL(version === "" ? path : `${path}?v=${encodeURIComponent(version)}`, address).href;
    if (picture.src !== wanted) picture.src = wanted;
  }
};

let hear: ReturnType<typeof start> | undefined;

window.addEventListener("message", ({ source, data }: MessageEvent<ToPage>) => {
  if (source !== window.parent || page === null || title === null) return;
  if (data.artifax === "print") window.print();
  if (data.artifax === "docBrand") {
    syncStylesheet("data-artifax-brand", data.href);
    syncStylesheet("data-artifax-brand-fonts", data.fonts, true);
    refreshBrandImages(page, data.address, data.version);
  }
  if (data.artifax === "editDoc") hear ??= start(page, title, data.isNew);
  void hear?.then((tell) => tell(data));
});
