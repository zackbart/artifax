import { type RefObject, useEffect, useState } from "react";
import type { Rect } from "../bridge/messages.ts";
import type { Artifact, Words } from "../artifacts/model.ts";
import { changeWords, findWords, isOutOfDate } from "./api.ts";
import { type LivePage, tellPage, useFromPage } from "./use-page.ts";

type Refusal = "madeByCode" | "outOfDate";

interface Chosen {
  readonly words: Words;
  readonly shown: string;
  readonly text: string;
  readonly refusal?: Refusal;
}

interface WritingOptions {
  readonly page: LivePage;
  readonly save: number;
  readonly paused: boolean;
  readonly onSaved: (artifact: Artifact) => Promise<void>;
  readonly onOutOfDate: () => void;
}

export const useWriting = (id: string, frame: RefObject<HTMLIFrameElement | null>, options: WritingOptions) => {
  const { page, paused, save: seen, onSaved, onOutOfDate } = options;
  const [isOpen, setOpen] = useState(false);
  const [chosen, setChosen] = useState<Chosen>();
  const [hovered, setHovered] = useState<Rect | null>(null);
  const isChoosing = isOpen && !paused && chosen === undefined;
  const hasUnsaved = chosen !== undefined && chosen.text !== chosen.shown;

  const refuse = (words: Words, refusal: Refusal) =>
    setChosen((current) => (current?.words === words ? { ...current, refusal } : current));

  const choose = async (words: Words, shown: string) => {
    setChosen({ words, shown, text: shown });
    const found = await findWords(id, words).catch(() => true);
    if (!found) refuse(words, "madeByCode");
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
    open: () => setOpen(true),
    close: () => {
      if (!hasUnsaved) letGo(false);
      setOpen(false);
    },
    write: (text: string) => {
      setChosen((current) => current && { ...current, text });
      tellPage(frame, { artifax: "attempt", text });
    },
    cancel: () => {
      if (chosen?.refusal === "outOfDate") onOutOfDate();
      letGo(false);
    },
    save: async () => {
      if (chosen === undefined) return;
      try {
        const saved = await changeWords(id, { ...chosen.words, to: chosen.text, save: seen });
        letGo(true);
        await onSaved(saved);
      } catch (error) {
        if (!isOutOfDate(error)) throw error;
        refuse(chosen.words, "outOfDate");
      }
    },
  };
};

export type Writing = ReturnType<typeof useWriting>;
