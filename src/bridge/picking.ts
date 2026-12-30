import { describePart, describeWords } from "./anchor.ts";
import type { FromPage } from "./messages.ts";
import { visiblePart } from "./visible.ts";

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
iframe { pointer-events: none !important; }`;

export const startPicking = (page: string, send: (message: FromPage) => void) => {
  const look = new CSSStyleSheet();
  look.replaceSync(LOOK);
  let picking = false;

  const pickSelection = () => {
    const selection = getSelection();
    if (selection === null || selection.isCollapsed || selection.rangeCount === 0) return false;
    const anchor = describeWords(page, selection.getRangeAt(0));
    if (anchor === undefined) return false;
    selection.removeAllRanges();
    send({ artifax: "picked", anchor });
    return true;
  };

  const whilePicking = <Name extends keyof WindowEventMap>(name: Name, act: (event: WindowEventMap[Name]) => void) =>
    window.addEventListener(
      name,
      (event) => {
        if (!picking) return;
        event.stopImmediatePropagation();
        act(event);
      },
      { capture: true },
    );

  const isOn = (event: Event, selector: string) =>
    event.target instanceof Element && event.target.closest(selector) !== null;

  const pickPart = ({ target }: Event) => {
    if (target instanceof Element) send({ artifax: "picked", anchor: describePart(page, target) });
  };

  for (const name of KEPT_FROM_THE_PAGE) {
    whilePicking(name as "pointerdown", (event) => {
      if (event.cancelable && (event.type === "dragstart" || isOn(event, CONTROLS))) event.preventDefault();
    });
  }
  whilePicking("pointerup", (event) => {
    if (isOn(event, ":disabled")) pickPart(event);
  });
  whilePicking("click", (event) => {
    event.preventDefault();
    if (!pickSelection()) pickPart(event);
  });
  whilePicking("pointerover", ({ target }) => {
    send({ artifax: "hover", rect: target instanceof Element ? visiblePart(target) : null });
  });
  whilePicking("pointerout", ({ relatedTarget }) => {
    if (relatedTarget === null) send({ artifax: "hover", rect: null });
  });
  whilePicking("keydown", ({ key }) => {
    if (key === "Escape") send({ artifax: "cancelled" });
  });

  return (on: boolean) => {
    picking = on && !pickSelection();
    const others = document.adoptedStyleSheets.filter((sheet) => sheet !== look);
    document.adoptedStyleSheets = picking ? [...others, look] : others;
  };
};
