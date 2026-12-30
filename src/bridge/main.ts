import { describeElement, describeWords, type Found, locate, stillThere } from "./anchor.ts";
import type { FromPage, Rect, ToPage, Watched } from "./messages.ts";

const ENTRY_PATH = "index.html";
const PICKING_EVENTS = ["pointerdown", "pointerup", "mousedown", "mouseup", "dblclick", "touchstart", "touchend"];

const page = decodeURIComponent(location.pathname.split("/").slice(3).join("/")) || ENTRY_PATH;
const crosshair = new CSSStyleSheet();
crosshair.replaceSync("* { cursor: crosshair !important; }");

let watched: ReadonlyArray<Watched> = [];
let found = new Map<string, Found>();
let lastPlaces = "";
let waiting = false;

const send = (message: FromPage) => window.parent.postMessage(message, "*");

const rectOf = (target: Element | Range): Rect | null => {
  const { x, y, width, height } = target.getBoundingClientRect();
  return width === 0 && height === 0 ? null : { x, y, width, height };
};

const report = () => {
  waiting = false;
  found = new Map(
    watched.flatMap(({ id, anchor }) => {
      if (anchor.page !== page) return [];
      const before = found.get(id);
      const now = before !== undefined && stillThere(before, anchor) ? before : locate(anchor);
      return now === undefined ? [] : [[id, now] as const];
    }),
  );
  const places = [...found].map(([id, { target, changed }]) => ({ id, rect: rectOf(target), changed }));
  const text = JSON.stringify(places);
  if (text === lastPlaces) return;
  lastPlaces = text;
  send({ artifax: "places", places });
};

const reportSoon = () => {
  if (waiting || watched.length === 0) return;
  waiting = true;
  requestAnimationFrame(report);
};

const reveal = (id: string) => {
  const target = found.get(id)?.target;
  const element = target instanceof Range ? target.startContainer.parentElement : target;
  element?.scrollIntoView({ block: "center", behavior: "smooth" });
};

const swallow = (event: Event) => {
  event.stopImmediatePropagation();
  if (event.target instanceof HTMLSelectElement && event.cancelable) event.preventDefault();
};

const selectedWords = () => {
  const selection = getSelection();
  if (selection === null || selection.isCollapsed || selection.rangeCount === 0) return undefined;
  const anchor = describeWords(page, selection.getRangeAt(0));
  return anchor?.text === "" ? undefined : anchor;
};

const pickSelection = () => {
  const anchor = selectedWords();
  if (anchor === undefined) return false;
  getSelection()?.removeAllRanges();
  send({ artifax: "picked", anchor });
  return true;
};

const pickClicked = (event: Event) => {
  event.preventDefault();
  event.stopImmediatePropagation();
  if (pickSelection()) return;
  if (event.target instanceof Element) send({ artifax: "picked", anchor: describeElement(page, event.target) });
};

const showHovered = (event: Event) => {
  send({ artifax: "hover", rect: event.target instanceof Element ? rectOf(event.target) : null });
};

const cancelOnEscape = (event: KeyboardEvent) => {
  if (event.key !== "Escape") return;
  event.stopImmediatePropagation();
  send({ artifax: "cancelled" });
};

let stopPicking: AbortController | undefined;

const pick = (on: boolean) => {
  stopPicking?.abort();
  stopPicking = undefined;
  document.adoptedStyleSheets = document.adoptedStyleSheets.filter((sheet) => sheet !== crosshair);
  if (!on || pickSelection()) return;
  stopPicking = new AbortController();
  const options = { capture: true, signal: stopPicking.signal };
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, crosshair];
  for (const name of PICKING_EVENTS) window.addEventListener(name, swallow, options);
  window.addEventListener("click", pickClicked, options);
  window.addEventListener("pointerover", showHovered, options);
  window.addEventListener("keydown", cancelOnEscape, options);
};

window.addEventListener("message", ({ source, data }: MessageEvent<ToPage>) => {
  if (source !== window.parent) return;
  if (data.artifax === "watch") {
    watched = data.watched;
    lastPlaces = "";
    report();
  }
  if (data.artifax === "pick") pick(data.on);
  if (data.artifax === "reveal") reveal(data.id);
});

for (const name of ["scroll", "resize", "load", "toggle", "transitionend", "animationend"]) {
  window.addEventListener(name, reportSoon, { capture: true, passive: true });
}
new ResizeObserver(reportSoon).observe(document.body);
new MutationObserver(reportSoon).observe(document.documentElement, {
  subtree: true,
  childList: true,
  characterData: true,
  attributes: true,
});

send({ artifax: "ready", page });
