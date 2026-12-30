import { type RefObject, useEffect, useState } from "react";
import type { Rect } from "../bridge/messages.ts";
import type { Artifact, Words } from "../artifacts/model.ts";
import { changeWords, findWords } from "./api.ts";
import { type LivePage, tellPage, useFromPage } from "./use-page.ts";

interface Chosen {
  readonly words: Words;
  readonly shown: string;
  readonly text: string;
  readonly isFixed: boolean;
}

interface WritingOptions {
  readonly page: LivePage;
  readonly paused: boolean;
  readonly onSaved: (artifact: Artifact) => Promise<void>;
}

export const useWriting = (id: string, frame: RefObject<HTMLIFrameElement | null>, options: WritingOptions) => {
  const { page, paused, onSaved } = options;
  const [isOpen, setOpen] = useState(false);
  const [chosen, setChosen] = useState<Chosen>();
  const [hovered, setHovered] = useState<Rect | null>(null);
  const isChoosing = isOpen && !paused && chosen === undefined;
  const hasUnsaved = chosen !== undefined && chosen.text !== chosen.shown;

  const choose = async (words: Words, shown: string) => {
    setChosen({ words, shown, text: shown, isFixed: false });
    const found = await findWords(id, words).catch(() => true);
    if (!found) setChosen((current) => (current?.words === words ? { ...current, isFixed: true } : current));
  };

  useFromPage(frame, (message) => {
    if (message.artifax === "ready") setChosen(undefined);
    if (message.artifax === "hover") setHovered(message.rect);
    if (message.artifax === "chosen" && isChoosing) void choose(message.words, message.shown);
    if (message.artifax === "cancelled" && isChoosing) setOpen(false);
  });

  useEffect(() => tellPage(frame, { artifax: "write", on: isChoosing }), [frame, isChoosing, page.times]);

  const letGo = (keep: boolean) => {
    tellPage(frame, { artifax: "letGo", keep });
    setChosen(undefined);
    setHovered(null);
  };

  return {
    isOpen,
    isWriting: chosen !== undefined,
    hasUnsaved,
    chosen,
    outlined: isOpen && !paused ? hovered : null,
    canChoose: !page.silent,
    toggle: () => {
      if (isOpen && !hasUnsaved) letGo(false);
      setOpen(!isOpen);
    },
    close: () => {
      if (!hasUnsaved) letGo(false);
      setOpen(false);
    },
    write: (text: string) => {
      setChosen((current) => current && { ...current, text });
      tellPage(frame, { artifax: "attempt", text });
    },
    cancel: () => letGo(false),
    save: async () => {
      if (chosen === undefined) return;
      const saved = await changeWords(id, { ...chosen.words, to: chosen.text });
      letGo(true);
      await onSaved(saved);
    },
  };
};

export type Writing = ReturnType<typeof useWriting>;
