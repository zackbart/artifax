import { type RefObject, useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import type { FromPage, Place, Rect, ToPage, Watched } from "../bridge/messages.ts";
import type { Anchor } from "../comments/model.ts";
import { readFromPage } from "./from-page.ts";

const ANSWERS_WITHIN_MS = 1_000;

interface Opened {
  readonly path: string | undefined;
  readonly parts: ReadonlyArray<string>;
  readonly silent: boolean;
  readonly times: number;
}

interface PageOptions {
  readonly watched: ReadonlyArray<Watched>;
  readonly picking: boolean;
  readonly onPicked: (anchor: Anchor, view: string | undefined) => void;
  readonly onCancelled: () => void;
  readonly onLeave: () => void;
}

export interface LivePage {
  readonly path: string | undefined;
  readonly silent: boolean;
  readonly times: number;
  readonly holds: (path: string) => boolean;
  readonly view: RefObject<string>;
  readonly places: ReadonlyMap<string, Place> | undefined;
  readonly hovered: Rect | null;
  readonly reveal: (id: string) => void;
  readonly loaded: () => void;
}

type Frame = RefObject<HTMLIFrameElement | null>;

export const tellPage = (frame: Frame, message: ToPage) => frame.current?.contentWindow?.postMessage(message, "*");

export const useFromPage = (frame: Frame, act: (message: FromPage) => void) => {
  const hear = useEffectEvent((event: MessageEvent<unknown>) => {
    if (event.source === null || event.source !== frame.current?.contentWindow) return;
    const message = readFromPage(event.data);
    if (message !== undefined) act(message);
  });

  useEffect(() => {
    const listener = (event: MessageEvent<unknown>) => hear(event);
    window.addEventListener("message", listener);
    return () => window.removeEventListener("message", listener);
  }, []);
};

export const usePage = (frame: Frame, options: PageOptions): LivePage => {
  const { watched, picking } = options;
  const [opened, setOpened] = useState<Opened>({ path: undefined, parts: [], silent: false, times: 0 });
  const view = useRef("");
  const [ownPlaces, setPlaces] = useState<ReadonlyMap<string, Place>>();
  const [framePlaces, setFramePlaces] = useState<ReadonlyMap<string, Place>>();
  const places = useMemo(
    () => ownPlaces && (framePlaces === undefined ? ownPlaces : new Map([...ownPlaces, ...framePlaces])),
    [ownPlaces, framePlaces],
  );
  const [hovered, setHovered] = useState<Rect | null>(null);
  const isThere = useRef(false);

  const tell = useCallback((message: ToPage) => tellPage(frame, message), [frame]);

  useFromPage(frame, (message) => {
    isThere.current = true;
    if (message.artifax === "ready" || message.artifax === "at") view.current = message.view;
    if (message.artifax === "ready") {
      setPlaces(undefined);
      setFramePlaces(undefined);
      setOpened(({ times }) => ({ path: message.page, parts: message.parts, silent: false, times: times + 1 }));
    }
    if (message.artifax === "places") {
      const set = message.inFrames === true ? setFramePlaces : setPlaces;
      set(new Map(message.places.map((place) => [place.id, place])));
    }
    if (message.artifax === "leave") options.onLeave();
    if (message.artifax === "hover") setHovered(message.rect);
    if (message.artifax === "picked" && picking) options.onPicked(message.anchor, message.view);
    if (message.artifax === "cancelled" && picking) options.onCancelled();
  });

  useEffect(() => tell({ artifax: "watch", watched }), [tell, watched, opened]);
  useEffect(() => tell({ artifax: "pick", on: picking }), [tell, picking, opened]);

  const reveal = useCallback((id: string) => tell({ artifax: "reveal", id }), [tell]);

  const loaded = useCallback(() => {
    isThere.current = false;
    tell({ artifax: "hello" });
    window.setTimeout(() => {
      if (isThere.current) return;
      setPlaces(undefined);
      setOpened(({ times }) => ({ path: undefined, parts: [], silent: true, times }));
    }, ANSWERS_WITHIN_MS);
  }, [tell]);

  const holds = useCallback((path: string) => path === opened.path || opened.parts.includes(path), [opened]);

  return {
    path: opened.path,
    silent: opened.silent,
    times: opened.times,
    holds,
    view,
    places,
    hovered: picking ? hovered : null,
    reveal,
    loaded,
  };
};
