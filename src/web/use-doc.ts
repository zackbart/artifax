import { type RefObject, useEffect, useRef, useState } from "react";
import type { DocState } from "../bridge/messages.ts";
import type { Artifact } from "../artifacts/model.ts";
import { addPicture, type OpenArtifact, renameArtifact, saveDoc } from "./api.ts";
import { personName } from "./person.ts";
import { type LivePage, tellPage, useFromPage } from "./use-page.ts";

interface DocOptions {
  readonly shown: OpenArtifact | undefined;
  readonly page: LivePage;
  readonly onSaved: (artifact: Artifact) => Promise<void>;
}

const UNTITLED = "Untitled";

const isNew = ({ title, files }: OpenArtifact) => title === UNTITLED && files.every(({ size }) => size === 0);

export const useDoc = (id: string, frame: RefObject<HTMLIFrameElement | null>, options: DocOptions) => {
  const { shown, page, onSaved } = options;
  const [state, setState] = useState<DocState>("saved");
  const ownSave = useRef(0);
  const isDoc = shown?.main === "doc.md";
  const startsBlank = shown !== undefined && isNew(shown);

  const keep = (saved: Artifact) => {
    ownSave.current = saved.save;
    return onSaved(saved);
  };

  const save = async (was: string, now: string) => {
    try {
      const { saved, latest } = await saveDoc(id, was, now);
      if (saved) await keep(latest);
      tellPage(frame, { artifax: "docSaved", answer: saved ? "saved" : "changed", by: personName(latest.updatedBy) });
    } catch {
      tellPage(frame, { artifax: "docSaved", answer: "failed" });
    }
  };

  const add = async (name: string, bytes: ArrayBuffer) => {
    try {
      const { path, artifact } = await addPicture(id, name, bytes);
      await keep(artifact);
      tellPage(frame, { artifax: "pictureAdded", path });
    } catch {
      tellPage(frame, { artifax: "pictureAdded", path: null });
    }
  };

  useFromPage(frame, (message) => {
    if (!isDoc) return;
    if (message.artifax === "saveDoc") void save(message.was, message.now);
    if (message.artifax === "addPicture") void add(message.name, message.bytes);
    if (message.artifax === "docState") setState(message.state);
    if (message.artifax === "renameDoc") void renameArtifact(id, message.title).then(keep, () => setState("failed"));
  });

  useEffect(() => {
    if (isDoc && page.times > 0) tellPage(frame, { artifax: "editDoc", isNew: startsBlank });
  }, [frame, isDoc, page.times, startsBlank]);

  useEffect(() => {
    if (state === "saved") return undefined;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [state]);

  return {
    isDoc,
    state,
    tellChanged: ({ title, updatedBy, save: latest }: OpenArtifact) => {
      if (latest !== ownSave.current) tellPage(frame, { artifax: "docChanged", by: personName(updatedBy), title });
    },
  };
};
