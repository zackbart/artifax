import { type RefObject, useCallback, useEffect, useEffectEvent, useState } from "react";
import type { Place, Rect, ToPage, Watched } from "../bridge/messages.ts";
import type { Anchor } from "../comments/model.ts";
import { readFromPage } from "./from-page.ts";

interface PageOptions {
  readonly watched: ReadonlyArray<Watched>;
  readonly picking: boolean;
  readonly onPicked: (anchor: Anchor) => void;
  readonly onCancelled: () => void;
}

export interface LivePage {
  readonly path: string | undefined;
  readonly places: ReadonlyMap<string, Place> | undefined;
  readonly hovered: Rect | null;
  readonly reveal: (id: string) => void;
}

export const usePage = (frame: RefObject<HTMLIFrameElement | null>, options: PageOptions): LivePage => {
  const { watched, picking } = options;
  const [opened, setOpened] = useState({ path: undefined as string | undefined, times: 0 });
  const [places, setPlaces] = useState<ReadonlyMap<string, Place>>();
  const [hovered, setHovered] = useState<Rect | null>(null);

  const tell = useCallback((message: ToPage) => frame.current?.contentWindow?.postMessage(message, "*"), [frame]);

  const hear = useEffectEvent((event: MessageEvent<unknown>) => {
    if (event.source === null || event.source !== frame.current?.contentWindow) return;
    const message = readFromPage(event.data);
    if (message?.artifax === "ready") {
      setPlaces(undefined);
      setOpened(({ times }) => ({ path: message.page, times: times + 1 }));
    }
    if (message?.artifax === "places") setPlaces(new Map(message.places.map((place) => [place.id, place])));
    if (message?.artifax === "hover") setHovered(message.rect);
    if (message?.artifax === "picked" && picking) options.onPicked(message.anchor);
    if (message?.artifax === "cancelled" && picking) options.onCancelled();
  });

  useEffect(() => {
    const listener = (event: MessageEvent<unknown>) => hear(event);
    window.addEventListener("message", listener);
    return () => window.removeEventListener("message", listener);
  }, []);

  useEffect(() => tell({ artifax: "watch", watched }), [tell, watched, opened]);
  useEffect(() => tell({ artifax: "pick", on: picking }), [tell, picking, opened]);

  const reveal = useCallback((id: string) => tell({ artifax: "reveal", id }), [tell]);

  return { path: opened.path, places, hovered: picking ? hovered : null, reveal };
};
