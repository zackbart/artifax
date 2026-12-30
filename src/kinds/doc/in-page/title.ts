import type { DocState } from "../../../bridge/messages.ts";

const RENAME_AFTER_MS = 800;
const TRY_AGAIN_AFTER_MS = 4_000;
const LONGEST_TITLE = 200;

interface TitleHost {
  readonly save: (title: string) => void;
  readonly state: (state: DocState) => void;
  readonly done: () => void;
}

const wordsIn = (heading: HTMLElement) =>
  (heading.textContent ?? "").replaceAll(/\s+/g, " ").trim().slice(0, LONGEST_TITLE).trim();

export const editTitle = (heading: HTMLElement, host: TitleHost) => {
  let shared = wordsIn(heading);
  let saving: string | undefined;
  let timer: number | undefined;

  const isWaiting = () => saving !== undefined || timer !== undefined;

  const save = () => {
    window.clearTimeout(timer);
    timer = undefined;
    if (saving !== undefined) return;
    const wanted = wordsIn(heading);
    if (wanted === "" || wanted === shared) return host.state("saved");
    saving = wanted;
    host.state("saving");
    host.save(wanted);
  };

  const saveAfter = (wait: number) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(save, wait);
  };

  heading.contentEditable = "plaintext-only";
  heading.ariaLabel = "Title";
  heading.role = "textbox";
  heading.addEventListener("input", () => {
    host.state("saving");
    saveAfter(RENAME_AFTER_MS);
  });
  heading.addEventListener("blur", () => {
    if (wordsIn(heading) === "") heading.textContent = saving ?? shared;
    if (timer !== undefined) save();
  });
  heading.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.isComposing) return;
    event.preventDefault();
    host.done();
  });

  return {
    flush: () => {
      if (timer !== undefined) save();
    },
    saved: (isSaved: boolean) => {
      if (saving === undefined) return;
      if (isSaved) shared = saving;
      saving = undefined;
      if (isSaved) return save();
      host.state("failed");
      saveAfter(TRY_AGAIN_AFTER_MS);
    },
    show: (latest: string) => {
      if (isWaiting() || document.activeElement === heading || latest === shared) return;
      shared = latest;
      heading.textContent = latest;
    },
  };
};
