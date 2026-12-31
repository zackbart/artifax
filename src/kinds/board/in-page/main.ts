import "./style.css";
import type { Size } from "./design.ts";
import { startRelay } from "./relay.ts";

const MARGIN = 48;
const SMALLEST = 0.05;
const LARGEST = 4;
const STEP = 1.25;
const WHEEL_SPEED = 0.01;
const STARTS_DRAGGING_AFTER = 4;
const TALLEST = 20_000;

const root = document.documentElement;
const board = document.querySelector<HTMLElement>("main")!;
const items = [...document.querySelectorAll<HTMLElement>("figure")];
let zoom = 1;
let live: HTMLElement | undefined;
let showsAll = false;
const firstHeights = new Map([...document.querySelectorAll("iframe")].map((frame) => [frame, frame.offsetHeight]));

let isTouched = false;

const resize = (frame: HTMLIFrameElement, { width, height, followsScreen }: Size) => {
  frame.dataset["artifaxNeeds"] = `${width} ${height}`;
  if (!frame.hasAttribute("data-fit") || !Number.isFinite(height)) return;
  if (followsScreen) {
    frame.removeAttribute("data-fit");
    frame.style.height = `${firstHeights.get(frame)}px`;
  } else frame.style.height = `${Math.min(TALLEST, Math.max(1, height))}px`;
  if (!isTouched) startWhereItWas();
};

const relay = startRelay({
  zoomOf: () => zoom,
  reveal: (frame, rect) => {
    isTouched = true;
    open(frame.closest("figure")!, rect);
  },
  resize,
});

const holder = document.createElement("div");
holder.className = "space";
board.before(holder);
holder.append(board);

const clamp = (wanted: number) => Math.min(LARGEST, Math.max(SMALLEST, wanted));

const setZoom = (wanted: number) => {
  zoom = clamp(wanted);
  root.style.setProperty("--zoom", String(zoom));
  holder.style.width = `${board.offsetWidth * zoom}px`;
  holder.style.height = `${board.offsetHeight * zoom}px`;
  percent.textContent = `${Math.round(zoom * 100)}%`;
};

const zoomAt = (wanted: number, x = innerWidth / 2, y = innerHeight / 2) => {
  const { left, top } = board.getBoundingClientRect();
  const [atX, atY] = [(x - left) / zoom, (y - top) / zoom];
  setZoom(wanted);
  const now = board.getBoundingClientRect();
  scrollBy({ left: now.left + atX * zoom - x, top: now.top + atY * zoom - y, behavior: "instant" });
  release();
};

const release = () => {
  showsAll = false;
  live?.removeAttribute("data-live");
  live = undefined;
  remember();
};

const open = (item: HTMLElement, spot?: { readonly y: number; readonly height: number }) => {
  release();
  const shown = item.querySelector<HTMLElement>(".shown")!;
  setZoom(Math.min(1, (innerWidth - 2 * MARGIN) / shown.offsetWidth));
  const { left, top, width } = shown.getBoundingClientRect();
  const from = spot === undefined ? top - MARGIN : top + (spot.y + spot.height / 2) * zoom - innerHeight / 2;
  scrollBy({ left: left - (innerWidth - width) / 2, top: from, behavior: "instant" });
  live = item;
  item.setAttribute("data-live", "");
  remember();
};

const showAll = () => {
  release();
  setZoom(Math.min(1, root.clientWidth / board.offsetWidth));
  scrollTo({ left: 0, top: 0, behavior: "instant" });
  showsAll = true;
  remember();
};

const remember = () => {
  const spot = live?.id ?? `@${zoom.toFixed(4)},${Math.round(scrollX)},${Math.round(scrollY)}`;
  relay.send({ artifax: "at", view: `#${spot}` });
};

const controls = document.createElement("nav");
controls.className = "controls";
const percent = document.createElement("output");
const control = (label: string, name: string, act: () => void) => {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  button.setAttribute("aria-label", name);
  button.addEventListener("click", act);
  return button;
};
controls.append(
  control("Show all", "Show all", showAll),
  control("−", "Zoom out", () => zoomAt(zoom / STEP)),
  percent,
  control("+", "Zoom in", () => zoomAt(zoom * STEP)),
);
document.body.append(controls);

addEventListener(
  "wheel",
  (event) => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    zoomAt(zoom * Math.exp(-event.deltaY * WHEEL_SPEED), event.clientX, event.clientY);
  },
  { passive: false },
);

for (const name of ["pointerdown", "wheel", "keydown"]) {
  addEventListener(name, () => (isTouched = true), { capture: true, passive: true });
}

const isIn = (event: Event, selector: string) =>
  event.target instanceof Element && event.target.closest(selector) !== null;

let dragging: { readonly x: number; readonly y: number; moved: boolean } | undefined;

addEventListener("pointerdown", (event) => {
  if (event.pointerType !== "mouse" || event.button > 1 || isIn(event, ".controls, [data-live] video")) return;
  dragging = { x: event.screenX, y: event.screenY, moved: false };
});
addEventListener("pointermove", (event) => {
  if (dragging === undefined) return;
  if (event.buttons === 0) return stopDragging();
  const [byX, byY] = [dragging.x - event.screenX, dragging.y - event.screenY];
  if (!dragging.moved && Math.hypot(byX, byY) < STARTS_DRAGGING_AFTER) return;
  root.setAttribute("data-dragging", "");
  scrollBy({ left: byX, top: byY, behavior: "instant" });
  dragging = { x: event.screenX, y: event.screenY, moved: true };
});

let wasDragged = false;
const stopDragging = () => {
  wasDragged = dragging?.moved ?? false;
  dragging = undefined;
  root.removeAttribute("data-dragging");
};
addEventListener("pointerup", stopDragging);
addEventListener("pointercancel", stopDragging);

addEventListener("click", (event) => {
  if (isIn(event, ".controls") || wasDragged) return;
  const item = event.target instanceof Element ? event.target.closest<HTMLElement>("figure") : null;
  if (item === null) release();
  else if (item !== live) open(item);
});

const KEYS: Record<string, () => void> = {
  "+": () => zoomAt(zoom * STEP),
  "=": () => zoomAt(zoom * STEP),
  "-": () => zoomAt(zoom / STEP),
  "0": showAll,
  "Escape": showAll,
};
addEventListener("keydown", (event) => {
  const act = KEYS[event.key];
  if (act === undefined || event.metaKey || event.ctrlKey || event.altKey) return;
  event.preventDefault();
  act();
});

let settling: number | undefined;
addEventListener(
  "scroll",
  () => {
    window.clearTimeout(settling);
    settling = window.setTimeout(remember, 150);
  },
  { passive: true },
);
new ResizeObserver(() => setZoom(zoom)).observe(board);
addEventListener("resize", () => {
  if (showsAll) showAll();
});

const start = decodeURIComponent(location.hash.slice(1));
const [, wasZoom, left, top] = /^@([\d.]+),(\d+),(\d+)$/.exec(start) ?? [];
const wanted = items.find(({ id }) => id === start);
const startWhereItWas = () => {
  if (wanted !== undefined) return open(wanted);
  if (wasZoom === undefined) return showAll();
  setZoom(Number(wasZoom));
  scrollTo({ left: Number(left), top: Number(top), behavior: "instant" });
};
startWhereItWas();
