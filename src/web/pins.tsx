import type { Rect } from "../bridge/messages.ts";
import type { Thread } from "../comments/model.ts";
import { Outline } from "./ui/outline.tsx";
import { Pin } from "./ui/pin.tsx";
import type { LivePage } from "./use-page.ts";

const PIN = 24;
const HALF = PIN / 2;
const EDGE = HALF + 2;

const beside = (rect: Rect) => ({ x: rect.x - EDGE - 2, y: rect.y + Math.min(rect.height / 2, HALF) });
const above = (rect: Rect) => ({ x: Math.max(rect.x + HALF, EDGE), y: Math.max(rect.y - HALF, EDGE) });

interface PinsProps {
  readonly page: LivePage;
  readonly threads: ReadonlyArray<Thread>;
  readonly selected: string | undefined;
  readonly outlined: string | undefined;
  readonly onSelect: (thread: Thread) => void;
}

const placed = (threads: ReadonlyArray<Thread>, page: LivePage) => {
  const taken: Array<{ readonly x: number; readonly y: number }> = [];
  return threads.flatMap((thread, index) => {
    const rect = page.places?.get(thread.id)?.rect;
    if (rect === undefined || rect === null) return [];
    const { x: start, y } = rect.x >= PIN + 4 ? beside(rect) : above(rect);
    let x = start;
    while (taken.some((other) => Math.abs(other.x - x) < PIN && Math.abs(other.y - y) < PIN)) x += PIN + 2;
    taken.push({ x, y });
    return [{ thread, number: index + 1, x, y }];
  });
};

export function Pins({ page, threads, selected, outlined, onSelect }: PinsProps) {
  const target = page.hovered ?? (outlined === undefined ? undefined : page.places?.get(outlined)?.rect);
  return (
    <div className="pins">
      {target !== undefined && target !== null && <Outline rect={target} />}
      {placed(threads, page).map(({ thread, number, x, y }) => (
        <Pin
          key={thread.id}
          number={number}
          x={x}
          y={y}
          selected={thread.id === selected}
          onClick={() => onSelect(thread)}
        />
      ))}
    </div>
  );
}
