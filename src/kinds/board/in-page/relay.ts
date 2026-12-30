import type { Size } from "./design.ts";
import type { FromPage, Place, Rect, ToPage, Watched } from "../../../bridge/messages.ts";

type Watch = Extract<ToPage, { readonly artifax: "watch" }>;

interface Design {
  readonly frame: HTMLIFrameElement;
  readonly page: string;
  readonly width: number;
  places: ReadonlyArray<Place>;
}

interface Options {
  readonly zoomOf: () => number;
  readonly reveal: (frame: HTMLIFrameElement, rect: Rect | undefined) => void;
  readonly resize: (frame: HTMLIFrameElement, size: Size) => void;
}

const CHOOSING = "data-artifax-choosing";

export const startRelay = ({ zoomOf, reveal, resize }: Options) => {
  const designs = [...document.querySelectorAll<HTMLIFrameElement>("iframe[data-artifax-page]")].map(
    (frame): Design => ({
      frame,
      page: frame.dataset["artifaxPage"] ?? "",
      width: Number(frame.dataset["width"]),
      places: [],
    }),
  );
  let watch: Watch = { artifax: "watch", watched: [] };
  let pick: ToPage = { artifax: "pick", on: false };
  let write: ToPage = { artifax: "write", on: false };
  let fixing: Design | undefined;
  let lastPlaces = "";
  let waiting = false;

  const send = (message: FromPage) => window.parent.postMessage(message, "*");
  const tell = ({ frame }: Design, message: ToPage) => frame.contentWindow?.postMessage(message, "*");

  const designFor = ({ anchor: { page, width } }: Watched) => {
    const showing = designs.filter((design) => design.page === page);
    return showing.find((design) => design.width === width) ?? showing[0];
  };
  const watchedIn = (design: Design) => watch.watched.filter((watched) => designFor(watched) === design);

  const onBoard = ({ frame }: Design, rect: Rect | null): Rect | null => {
    if (rect === null) return null;
    const { left, top } = frame.getBoundingClientRect();
    const zoom = zoomOf();
    const [x, y] = [Math.max(0, left + rect.x * zoom), Math.max(0, top + rect.y * zoom)];
    const width = Math.min(innerWidth, left + (rect.x + rect.width) * zoom) - x;
    const height = Math.min(innerHeight, top + (rect.y + rect.height) * zoom) - y;
    return width < 0 || height < 0 ? null : { x, y, width, height };
  };

  const report = () => {
    waiting = false;
    const places = designs.flatMap((design) =>
      watchedIn(design).map(({ id }) => {
        const place = design.places.find((known) => known.id === id);
        return place === undefined
          ? { id, rect: null, hidden: false, changed: false }
          : { ...place, rect: onBoard(design, place.rect) };
      }),
    );
    const text = JSON.stringify(places);
    if (text === lastPlaces) return;
    lastPlaces = text;
    send({ artifax: "places", places, inFrames: true });
  };
  const reportSoon = () => {
    if (waiting || watch.watched.length === 0) return;
    waiting = true;
    requestAnimationFrame(report);
  };

  const catchUp = (design: Design) => {
    tell(design, { artifax: "watch", watched: watchedIn(design) });
    tell(design, pick);
    tell(design, write);
  };

  const fromDesign = (design: Design, message: FromPage | Size) => {
    if (message.artifax === "size") resize(design.frame, message);
    if (message.artifax === "ready" || message.artifax === "here") catchUp(design);
    if (message.artifax === "places") {
      design.places = message.places;
      reportSoon();
    }
    if (message.artifax === "hover") send({ artifax: "hover", rect: onBoard(design, message.rect) });
    if (message.artifax === "picked") send({ ...message, anchor: { ...message.anchor, width: design.width } });
    if (message.artifax === "chosen") fixing = design;
    if (message.artifax === "chosen" || message.artifax === "cancelled") send(message);
  };

  const showFixEverywhere = (fixed: Design | undefined) => {
    for (const { frame, page } of designs) {
      if (page === fixed?.page && frame !== fixed.frame) frame.src = frame.getAttribute("src") ?? "";
    }
  };

  const fromApp = (message: ToPage) => {
    if (message.artifax === "watch") {
      watch = message;
      lastPlaces = "";
      for (const design of designs) tell(design, { artifax: "watch", watched: watchedIn(design) });
      report();
    }
    if (message.artifax === "pick") pick = message;
    if (message.artifax === "write") write = message;
    if (message.artifax === "pick" || message.artifax === "write") {
      const isChoosing = [pick, write].some((mode) => "on" in mode && mode.on);
      document.documentElement.toggleAttribute(CHOOSING, isChoosing);
      for (const design of designs) tell(design, message);
    }
    if (message.artifax === "attempt" || message.artifax === "letGo") {
      for (const design of designs) tell(design, message);
    }
    if (message.artifax === "letGo") {
      if (message.keep) showFixEverywhere(fixing);
      fixing = undefined;
    }
    if (message.artifax === "reveal") {
      const design = designs.find((known) => watchedIn(known).some(({ id }) => id === message.id));
      if (design === undefined) return;
      reveal(design.frame, design.places.find(({ id }) => id === message.id)?.rect ?? undefined);
      tell(design, message);
    }
  };

  addEventListener("message", ({ source, data }: MessageEvent<unknown>) => {
    if (source === window.parent && source !== window) return fromApp(data as ToPage);
    const design = designs.find(({ frame }) => frame.contentWindow === source);
    if (design !== undefined) fromDesign(design, data as FromPage | Size);
  });
  for (const name of ["scroll", "resize"]) addEventListener(name, reportSoon, { passive: true });
  new ResizeObserver(reportSoon).observe(document.body);
  for (const design of designs) tell(design, { artifax: "hello" });

  return { send };
};
