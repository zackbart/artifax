import { type Editor, Extension } from "@tiptap/core";
import type { Block } from "./blocks.ts";
import { element, icon } from "./dom.ts";

const TYPED = /(?:^|\s)\/([a-z0-9 ]{0,20})$/i;
const GAP = 6;

export interface Choice extends Pick<Block, "label" | "words" | "face"> {
  readonly run: (editor: Editor) => void;
}

export const slashMenu = (choices: ReadonlyArray<Choice>) => {
  const menu = element("div", { className: "slash", role: "listbox", ariaLabel: "Add something", hidden: true });
  let shown: ReadonlyArray<Choice> = [];
  let chosen = 0;
  let from = 0;
  let dismissedAt: number | undefined;

  const typedIn = ({ state: { selection } }: Editor) => {
    const { $from, empty } = selection;
    if (!empty || $from.parent.type.name !== "paragraph" || $from.node(-1).type.name.startsWith("table"))
      return undefined;
    const [, words] = TYPED.exec($from.parent.textBetween(0, $from.parentOffset, undefined, "\ufffc")) ?? [];
    return words === undefined ? undefined : { words: words.toLowerCase(), at: $from.pos - words.length - 1 };
  };

  const hide = () => {
    menu.hidden = true;
    shown = [];
  };

  const pick = (editor: Editor, choice: Choice | undefined) => {
    if (choice === undefined) return;
    const { from: end } = editor.state.selection;
    hide();
    editor.chain().focus().deleteRange({ from, to: end }).run();
    choice.run(editor);
  };

  const draw = (editor: Editor) => {
    menu.replaceChildren(
      ...shown.map((choice, index) => {
        const option = element(
          "div",
          { role: "option", ariaSelected: String(index === chosen) },
          icon(choice.face),
          choice.label,
        );
        option.addEventListener("mousedown", (event) => {
          event.preventDefault();
          pick(editor, choice);
        });
        return option;
      }),
    );
    menu.children[chosen]?.scrollIntoView({ block: "nearest" });
  };

  const place = (editor: Editor) => {
    const { left, top, bottom } = editor.view.coordsAtPos(from);
    const { offsetWidth, offsetHeight } = menu;
    const fitsBelow = bottom + GAP + offsetHeight <= innerHeight;
    menu.style.left = `${Math.max(GAP, Math.min(left, innerWidth - offsetWidth - GAP))}px`;
    menu.style.top = `${fitsBelow ? bottom + GAP : Math.max(GAP, top - GAP - offsetHeight)}px`;
  };

  const update = (editor: Editor) => {
    const typed = editor.isFocused ? typedIn(editor) : undefined;
    if (typed === undefined || typed.at === dismissedAt) {
      if (typed === undefined) dismissedAt = undefined;
      return hide();
    }
    const matching = choices.filter(({ label, words }) =>
      `${label} ${words}`.toLowerCase().includes(typed.words.trim()),
    );
    if (matching.length === 0) return hide();
    if (matching.length !== shown.length) chosen = 0;
    shown = matching;
    from = typed.at;
    menu.hidden = false;
    draw(editor);
    place(editor);
  };

  const whenOpen =
    (act: (editor: Editor) => void) =>
    ({ editor }: { readonly editor: Editor }) => {
      if (menu.hidden) return false;
      act(editor);
      return true;
    };
  const move = (step: number) =>
    whenOpen((editor) => {
      chosen = (chosen + step + shown.length) % shown.length;
      draw(editor);
    });
  const take = whenOpen((editor) => pick(editor, shown[chosen]));

  return {
    menu,
    extension: Extension.create({
      name: "slashMenu",
      priority: 1_000,
      addKeyboardShortcuts: () => ({
        ArrowDown: move(1),
        ArrowUp: move(-1),
        Enter: take,
        Tab: take,
        Escape: whenOpen(() => {
          dismissedAt = from;
          hide();
        }),
      }),
      onTransaction: ({ editor }) => update(editor),
      onBlur: hide,
    }),
  };
};
