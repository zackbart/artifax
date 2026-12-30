import type { Rect } from "./messages.ts";

const elementOf = (target: Element | Range) => {
  if (target instanceof Element) return target;
  const { startContainer } = target;
  return startContainer instanceof Element ? startContainer : startContainer.parentElement;
};

const overlap = (a: DOMRect, b: DOMRect) => {
  const [x, y] = [Math.max(a.left, b.left), Math.max(a.top, b.top)];
  return new DOMRect(x, y, Math.min(a.right, b.right) - x, Math.min(a.bottom, b.bottom) - y);
};

const clippedBy = function* (element: Element) {
  let { position } = getComputedStyle(element);
  for (let outer = element.parentElement; outer !== null && outer !== document.body; outer = outer.parentElement) {
    if (position === "fixed") return;
    const style = getComputedStyle(outer);
    if (position === "absolute" && style.position === "static") continue;
    if (style.overflow !== "visible") yield outer;
    position = style.position;
  }
};

export const isHidden = (target: Element | Range) => {
  const { width, height } = target.getBoundingClientRect();
  return (width === 0 && height === 0) || elementOf(target)?.checkVisibility({ visibilityProperty: true }) !== true;
};

export const visiblePart = (target: Element | Range): Rect | null => {
  const element = elementOf(target);
  if (element === null || isHidden(target)) return null;
  let rect = overlap(target.getBoundingClientRect(), new DOMRect(0, 0, innerWidth, innerHeight));
  for (const outer of clippedBy(element)) rect = overlap(rect, outer.getBoundingClientRect());
  const { x, y, width, height } = rect;
  return width < 0 || height < 0 ? null : { x, y, width, height };
};

export const bringIntoView = (target: Element | Range) =>
  elementOf(target)?.scrollIntoView({
    block: "center",
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
  });
