import type { ChainedCommands, Editor } from "@tiptap/core";
import { type Block, DIVIDER, LISTS, PICTURE_FACE, STYLES, TABLE } from "./blocks.ts";
import { button, element, icon } from "./dom.ts";

interface Toggle {
  readonly made: HTMLButtonElement;
  readonly isOn: () => boolean;
}

const LINK_FACE = "M7 9a3 3 0 0 0 4 0l2-2a3 3 0 0 0-4-4L8 4M9 7a3 3 0 0 0-4 0L3 9a3 3 0 0 0 4 4l1-1";

const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:(?!\d)/i;
const OPENS = /^(?:https?|mailto|tel):/i;

const asAddress = (typed: string) => {
  const address = typed.trim();
  if (HAS_SCHEME.test(address)) return OPENS.test(address) ? address : undefined;
  return /^[^\s/:]+\.[a-z]{2,}(?:[/?#]|$)/i.test(address) && !/^[^/]+\.(?:html?|pdf|md)$/i.test(address)
    ? `https://${address}`
    : address;
};

export const formatBar = (editor: Editor, choosePicture: () => void) => {
  const run = (put: (chain: ChainedCommands) => ChainedCommands) => () => void put(editor.chain().focus()).run();
  const toggles: Array<Toggle> = [];
  const toggle = (label: string, face: Node | string, isOn: () => boolean, onClick: () => void) => {
    const made = button(label, face, onClick);
    toggles.push({ made, isOn });
    return made;
  };
  const blockButton = ({ label, face, put, isOn }: Block) =>
    isOn === undefined ? button(label, icon(face), run(put)) : toggle(label, icon(face), () => isOn(editor), run(put));
  const mark = (label: string, name: string, tag: "b" | "i" | "s" | "code", letter: string) =>
    toggle(
      label,
      element(tag, {}, letter),
      () => editor.isActive(name),
      run((chain) => chain.toggleMark(name)),
    );
  const group = (...children: ReadonlyArray<Node>) =>
    element("div", { className: "group", role: "group" }, ...children);

  const style = element(
    "select",
    { ariaLabel: "Style" },
    ...STYLES.map(({ label }) => element("option", { value: label }, label)),
  );
  style.addEventListener("change", () => {
    const wanted = STYLES.find(({ label }) => label === style.value);
    if (wanted !== undefined) run(wanted.put)();
  });

  const address = element("input", { type: "text", ariaLabel: "Link address", placeholder: "Paste a link" });
  const closeLink = () => {
    linkForm.hidden = true;
    editor.commands.focus();
  };
  const saveLink = () => {
    const href = asAddress(address.value);
    address.setCustomValidity(href === undefined ? "Use a link that starts with https://" : "");
    if (href === undefined) return void address.reportValidity();
    const link = editor.chain().focus().extendMarkRange("link");
    if (href === "") link.unsetLink().run();
    else if (editor.state.selection.empty && !editor.isActive("link")) {
      link.insertContent({ type: "text", text: href, marks: [{ type: "link", attrs: { href } }] }).run();
    } else link.setLink({ href }).run();
    closeLink();
  };
  address.addEventListener("input", () => address.setCustomValidity(""));
  const openIt = element("a", { target: "_blank", rel: "noopener noreferrer" }, "Open");
  const linkForm = element(
    "form",
    { className: "link", hidden: true },
    address,
    element("button", { type: "submit" }, "Save"),
    openIt,
    button("Remove the link", "Remove", () => {
      address.value = "";
      saveLink();
    }),
  );
  linkForm.addEventListener("submit", (event) => {
    event.preventDefault();
    saveLink();
  });
  linkForm.addEventListener("keydown", ({ key }) => {
    if (key === "Escape") closeLink();
  });
  const editLink = () => {
    const href: unknown = editor.getAttributes("link")["href"];
    address.value = typeof href === "string" ? href : "";
    openIt.hidden = typeof href !== "string";
    if (typeof href === "string") openIt.href = href;
    linkForm.hidden = false;
    address.focus();
    address.select();
  };

  const inTable = group(
    button(
      "Add a row",
      "+ Row",
      run((chain) => chain.addRowAfter()),
    ),
    button(
      "Add a column",
      "+ Column",
      run((chain) => chain.addColumnAfter()),
    ),
    button(
      "Delete the row",
      "− Row",
      run((chain) => chain.deleteRow()),
    ),
    button(
      "Delete the column",
      "− Column",
      run((chain) => chain.deleteColumn()),
    ),
    button(
      "Delete the table",
      "Delete table",
      run((chain) => chain.deleteTable()),
    ),
  );
  const add = group(
    ...LISTS.map(blockButton),
    blockButton(TABLE),
    button("Picture", icon(PICTURE_FACE), choosePicture),
    blockButton(DIVIDER),
  );
  const undo = button(
    "Undo",
    icon("M5 3 2 6l3 3M2 6h7a4 4 0 0 1 0 8H6"),
    run((chain) => chain.undo()),
  );
  const redo = button(
    "Redo",
    icon("M11 3l3 3-3 3M14 6H7a4 4 0 0 0 0 8h3"),
    run((chain) => chain.redo()),
  );
  const bar = element(
    "div",
    { className: "bar", role: "toolbar", ariaLabel: "Format" },
    group(style),
    group(
      mark("Bold", "bold", "b", "B"),
      mark("Italic", "italic", "i", "I"),
      mark("Strikethrough", "strike", "s", "S"),
      mark("Code", "code", "code", "<>"),
      toggle("Link", icon(LINK_FACE), () => editor.isActive("link"), editLink),
    ),
    add,
    inTable,
    group(undo, redo),
  );

  const update = () => {
    for (const { made, isOn } of toggles) made.ariaPressed = String(isOn());
    style.value = STYLES.find(({ isOn }) => isOn?.(editor) === true)?.label ?? "Text";
    const isInTable = editor.isActive("table");
    inTable.hidden = !isInTable;
    add.hidden = isInTable;
    undo.disabled = !editor.can().undo();
    redo.disabled = !editor.can().redo();
  };
  editor.on("transaction", update);
  update();
  return { bar, linkForm, editLink };
};
