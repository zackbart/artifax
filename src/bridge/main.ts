import { type Found, framesOf, isInView, partsOf, readPage, stillThere, viewNow } from "./anchor.ts";
import type { FromPage, Place, ToPage, Watched } from "./messages.ts";
import { startPicking } from "./picking.ts";
import { bringIntoView, isHidden, visiblePart } from "./visible.ts";
import { startWriting } from "./writing.ts";

const ENTRY_PATH = "index.html";
const LOOK_AGAIN_AFTER_MS = 250;
const NOTICE_WITHIN_MS = 250;
const SHARE_OF_TIME_LOOKING = 1 / 20;

const page = decodeURIComponent(location.pathname.split("/").slice(3).join("/")) || ENTRY_PATH;

let watched: ReadonlyArray<Watched> = [];
let lastPlaces = "";
let lastView = viewNow();
let waiting = false;
let mayLookAt = 0;
let nextLook: number | undefined;
const found = new Map<string, Found>();

const send = (message: FromPage) => window.parent.postMessage(message, "*");
const writing = startWriting(page, send);
const { pick, write } = startPicking(page, send, writing);

const lookFor = (lost: ReadonlyArray<Watched>) => {
  const start = performance.now();
  const locate = readPage();
  for (const { id, anchor } of lost) {
    const place = locate(anchor);
    if (place === undefined) found.delete(id);
    else found.set(id, place);
  }
  const end = performance.now();
  mayLookAt = end + Math.max(LOOK_AGAIN_AFTER_MS, (end - start) / SHARE_OF_TIME_LOOKING);
};

const lookWhenItCan = (lost: ReadonlyArray<Watched>) => {
  const wait = mayLookAt - performance.now();
  if (wait <= 0) return lookFor(lost);
  nextLook ??= window.setTimeout(() => {
    nextLook = undefined;
    reportSoon();
  }, wait);
};

const report = () => {
  waiting = false;
  if (document.body === null) return;
  writing.follow();
  if (watched.length > 0) reportPlaces();
};

const reportPlaces = () => {
  const inView = watched.filter(({ anchor }) => isInView(anchor));
  const lost = inView.filter(({ id, anchor }) => {
    const place = found.get(id);
    return place === undefined || !stillThere(place, anchor);
  });
  if (lost.length > 0) lookWhenItCan(lost);
  const places = watched.flatMap((each): ReadonlyArray<Place> => {
    const { id } = each;
    if (!inView.includes(each)) return [{ id, rect: null, hidden: false, changed: false, elsewhere: true }];
    const place = found.get(id);
    if (place === undefined) return [];
    const { target, changed } = place;
    return [{ id, rect: visiblePart(target), hidden: isHidden(target), changed }];
  });
  const text = JSON.stringify(places);
  if (text === lastPlaces) return;
  lastPlaces = text;
  send({ artifax: "places", places });
};

const reportSoon = () => {
  if (waiting || (watched.length === 0 && !writing.isHolding())) return;
  waiting = true;
  requestAnimationFrame(report);
};

const noticeView = () => {
  const view = viewNow();
  if (view === lastView) return;
  lastView = view;
  send({ artifax: "at", view });
  reportSoon();
};

const watch = (all: ReadonlyArray<Watched>) => {
  const here = new Set([page, ...partsOf()]);
  watched = all.filter(({ anchor }) => here.has(anchor.page));
  const ids = new Set(watched.map(({ id }) => id));
  for (const id of found.keys()) if (!ids.has(id)) found.delete(id);
  lastPlaces = "";
  mayLookAt = 0;
  if (document.body !== null) reportPlaces();
};

window.addEventListener("message", ({ source, data }: MessageEvent<ToPage>) => {
  if (source !== window.parent) return;
  if (data.artifax === "hello") send({ artifax: "here" });
  if (data.artifax === "watch") watch(data.watched);
  if (data.artifax === "pick") pick(data.on);
  if (data.artifax === "write") write(data.on);
  if (data.artifax === "attempt") writing.attempt(data.text);
  if (data.artifax === "letGo") writing.letGo(data.keep);
  if (data.artifax === "reveal") {
    const place = found.get(data.id);
    if (place !== undefined) bringIntoView(place.target);
  }
});

for (const name of ["scroll", "resize", "load", "toggle", "transitionend", "animationend"]) {
  window.addEventListener(name, reportSoon, { capture: true, passive: true });
}

document.addEventListener("DOMContentLoaded", () => {
  new ResizeObserver(reportSoon).observe(document.body);
  new MutationObserver(reportSoon).observe(document.documentElement, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
  });
  lastView = viewNow();
  send({ artifax: "ready", page, view: lastView, parts: [...partsOf(), ...framesOf()] });
  window.setInterval(noticeView, NOTICE_WITHIN_MS);
});
