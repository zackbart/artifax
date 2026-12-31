import "./style.css";
import { addControls, CONTROLS } from "./controls.ts";
import type { FromPage, ToPage } from "../../../bridge/messages.ts";

const WIDTH = 1920;
const HEIGHT = 1080;
const MARGIN = 24;
const BACK_ZONE = 0.3;
const HAS_ITS_OWN_USE = "a, button, input, select, textarea, summary, video, audio, [contenteditable], " + CONTROLS;

const root = document.documentElement;
const slides = [...document.querySelectorAll<HTMLElement>("main > .slide")];
let presenting = false;
let current = 0;

const send = (message: FromPage) => window.parent.postMessage(message, "*");

const fit = () => {
  const scale = presenting
    ? Math.min(innerWidth / WIDTH, innerHeight / HEIGHT)
    : Math.min((root.clientWidth - 2 * MARGIN) / WIDTH, 1);
  root.style.setProperty("--artifax-scale", String(scale));
};

const show = (index: number) => {
  current = Math.max(0, Math.min(index, slides.length - 1));
  for (const [at, slide] of slides.entries()) slide.toggleAttribute("data-artifax-current", at === current);
  const slide = slides[current];
  if (slide !== undefined) send({ artifax: "at", view: `#${slide.id}` });
};

const nearest = () => {
  const middle = innerHeight / 2;
  const distances = slides.map((slide) => {
    const { top, bottom } = slide.getBoundingClientRect();
    return Math.max(top - middle, middle - bottom, 0);
  });
  return distances.indexOf(Math.min(...distances));
};

const present = (on: boolean) => {
  if (on === presenting) return;
  presenting = on;
  root.toggleAttribute("data-artifax-presenting", on);
  fit();
  show(current);
  if (!on) slides[current]?.scrollIntoView({ block: "center" });
};

const KEYS: Record<string, (event: KeyboardEvent) => void> = {
  "ArrowRight": () => show(current + 1),
  "ArrowDown": () => show(current + 1),
  "PageDown": () => show(current + 1),
  "Enter": () => show(current + 1),
  " ": ({ shiftKey }) => show(current + (shiftKey ? -1 : 1)),
  "ArrowLeft": () => show(current - 1),
  "ArrowUp": () => show(current - 1),
  "PageUp": () => show(current - 1),
  "Home": () => show(0),
  "End": () => show(slides.length - 1),
  "Escape": () => (controls === undefined ? send({ artifax: "leave" }) : controls.stop()),
};

const isUsed = ({ target }: Event) => target instanceof Element && target.closest(HAS_ITS_OWN_USE) !== null;

window.addEventListener("keydown", (event) => {
  const act = KEYS[event.key];
  if (!presenting || act === undefined || event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.key !== "Escape" && isUsed(event)) return;
  event.preventDefault();
  act(event);
});

window.addEventListener("click", (event) => {
  if (!presenting || isUsed(event) || getSelection()?.isCollapsed === false) return;
  show(current + (event.clientX < innerWidth * BACK_ZONE ? -1 : 1));
});

window.addEventListener("resize", fit);
window.addEventListener("scroll", () => presenting || show(nearest()), { passive: true });
window.addEventListener("message", ({ source, data }: MessageEvent<ToPage>) => {
  if (source !== window.parent) return;
  if (data.artifax === "present") present(data.on);
  if (data.artifax === "print") window.print();
});

const controls = window.parent === window ? addControls({ present }) : undefined;

fit();
const opened = slides.findIndex(({ id }) => `#${id}` === location.hash);
show(opened);
if (opened > 0) slides[opened]?.scrollIntoView({ block: "center", behavior: "instant" });
