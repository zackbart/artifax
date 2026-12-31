import { describePart, describeWords, viewNow } from "./anchor.ts";
import type { FromPage } from "./messages.ts";
import { visiblePart } from "./visible.ts";
import type { Writing } from "./writing.ts";

const KEPT_FROM_THE_PAGE = [
  "pointerdown",
  "pointermove",
  "mousedown",
  "mousemove",
  "mouseup",
  "mouseover",
  "dblclick",
  "touchstart",
  "touchmove",
  "touchend",
  "dragstart",
];
const CONTROLS = "input, textarea, select, option, button";
const LOOK = `
* { cursor: crosshair !important; -webkit-user-drag: none !important; }
a { user-select: text !important; }
iframe:not([data-artifax-page]) { pointer-events: none !important; }`;

export const startPicking = (page: string, send: (message: FromPage) => void, writing: Writing) => {
  const look = new CSSStyleSheet();
  look.replaceSync(LOOK);
  let picking = false;
  let choosingWords = false;

  const pickSelection = () => {
    const selection = getSelection();
    if (selection === null || selection.isCollapsed || selection.rangeCount === 0) return false;
    const anchor = describeWords(page, selection.getRangeAt(0));
    if (anchor === undefined) return false;
    selection.removeAllRanges();
    send({ artifax: "picked", anchor, view: viewNow() });
    return true;
  };

  const whilePicking = <Name extends keyof WindowEventMap>(name: Name, act: (event: WindowEventMap[Name]) => void) =>
    window.addEventListener(
      name,
      (event) => {
        if (!picking && !choosingWords) return;
        event.stopImmediatePropagation();
        act(event);
      },
      { capture: true },
    );

  const isOn = (event: Event, selector: string) =>
    event.target instanceof Element && event.target.closest(selector) !== null;

  const pickPart = ({ target }: Event) => {
    if (target instanceof Element) send({ artifax: "picked", anchor: describePart(page, target), view: viewNow() });
  };

  const pickAt = (event: MouseEvent) => {
    if (choosingWords) writing.choose(event);
    else if (!pickSelection()) pickPart(event);
  };

  for (const name of KEPT_FROM_THE_PAGE) {
    whilePicking(name as "pointerdown", (event) => {
      if (event.cancelable && (event.type === "dragstart" || isOn(event, CONTROLS))) event.preventDefault();
      if (choosingWords && event.type === "pointermove") writing.point(event);
    });
  }
  whilePicking("pointerup", (event) => {
    if (isOn(event, ":disabled")) pickAt(event);
  });
  whilePicking("click", (event) => {
    event.preventDefault();
    pickAt(event);
  });
  whilePicking("pointerover", ({ target }) => {
    if (choosingWords) return;
    send({ artifax: "hover", rect: target instanceof Element ? visiblePart(target) : null });
  });
  whilePicking("pointerout", ({ relatedTarget }) => {
    if (relatedTarget === null) send({ artifax: "hover", rect: null });
  });
  whilePicking("keydown", ({ key }) => {
    if (key === "Escape") send({ artifax: "cancelled" });
  });

  const dress = () => {
    const others = document.adoptedStyleSheets.filter((sheet) => sheet !== look);
    document.adoptedStyleSheets = picking || choosingWords ? [...others, look] : others;
  };

  return {
    pick: (on: boolean) => {
      picking = on && !pickSelection();
      dress();
    },
    write: (on: boolean) => {
      choosingWords = on;
      dress();
    },
  };
};
