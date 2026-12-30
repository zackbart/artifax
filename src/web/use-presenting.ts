import { type RefObject, useEffect, useState } from "react";
import { tellPage } from "./use-page.ts";

const fillScreen = async (stage: HTMLElement | null) => {
  try {
    await stage?.requestFullscreen();
    return true;
  } catch {
    return false;
  }
};

export const usePresenting = (stage: RefObject<HTMLElement | null>, frame: RefObject<HTMLIFrameElement | null>) => {
  const [presenting, setPresenting] = useState(false);
  const [fills, setFills] = useState(false);

  useEffect(() => {
    if (!presenting) return undefined;
    tellPage(frame, { artifax: "present", on: true });
    const leave = () => {
      if (document.fullscreenElement === null) setPresenting(false);
    };
    const onKey = ({ key }: KeyboardEvent) => {
      if (key === "Escape") setPresenting(false);
    };
    document.addEventListener("fullscreenchange", leave);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("fullscreenchange", leave);
      window.removeEventListener("keydown", onKey);
      if (document.fullscreenElement !== null) void document.exitFullscreen();
      tellPage(frame, { artifax: "present", on: false });
    };
  }, [presenting, frame]);

  return {
    presenting,
    needsAWayOut: presenting && !fills,
    start: async () => {
      setPresenting(true);
      frame.current?.focus();
      setFills(await fillScreen(stage.current));
      frame.current?.focus();
    },
    stop: () => setPresenting(false),
    print: () => tellPage(frame, { artifax: "print" }),
  };
};
