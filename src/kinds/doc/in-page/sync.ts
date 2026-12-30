import type { Editor } from "@tiptap/core";
import type { DocState } from "../../../bridge/messages.ts";
import { bringIn } from "../text/bring-in.ts";
import { type Known, nodesIn, recognize, type Written, writeDoc } from "../text/doc.ts";
import { merge, type Side } from "../text/merge.ts";

const SAVE_AFTER_MS = 700;
const SAVE_AT_LEAST_EVERY_MS = 3_000;
const TRY_AGAIN_AFTER_MS = 4_000;

interface Host {
  readonly read: () => Promise<string>;
  readonly save: (was: string, now: string) => void;
  readonly state: (state: DocState) => void;
  readonly clashed: (by: string) => void;
  readonly settled: () => void;
  readonly broughtIn: (by: string, undo: () => boolean) => void;
}

export const syncDoc = (editor: Editor, text: string, host: Host) => {
  let shared = text;
  let known: Known = recognize(text, editor.state.doc);
  let saving: Written | undefined;
  let unanswered: ReadonlyArray<Written> = [];
  let theirs: string | undefined;
  let lastBy = "Someone";
  let isWaiting = false;
  let timer: number | undefined;
  let waitingSince: number | undefined;

  const written = () => writeDoc(editor.state.doc, known);

  const landed = (own: Written) => {
    shared = own.text;
    known = own.known;
    unanswered = [];
  };

  const show = (merged: string, isUndoable: boolean) => {
    editor.view.dispatch(bringIn(editor.state.tr, nodesIn(merged)).setMeta("addToHistory", isUndoable));
    known = recognize(merged, editor.state.doc);
  };

  const save = () => {
    window.clearTimeout(timer);
    timer = undefined;
    if (saving !== undefined || theirs !== undefined) return;
    waitingSince = undefined;
    const next = written();
    if (next.text === shared) return host.state("saved");
    saving = next;
    host.state("saving");
    host.save(shared, next.text);
  };

  const saveSoon = (after = SAVE_AFTER_MS) => {
    waitingSince ??= Date.now();
    host.state("saving");
    window.clearTimeout(timer);
    timer = window.setTimeout(save, Math.max(0, Math.min(after, waitingSince + SAVE_AT_LEAST_EVERY_MS - Date.now())));
  };

  const bringInTheirs = (latest: string, prefer?: Side) => {
    const was = shared;
    const merged = merge(was, written().text, latest, prefer);
    if (merged === undefined) {
      theirs = latest;
      return host.clashed(lastBy);
    }
    theirs = undefined;
    shared = latest;
    unanswered = [];
    show(merged, false);
    host.settled();
    if (prefer === undefined) {
      host.broughtIn(lastBy, () => {
        const undone = merge(latest, written().text, was);
        if (undone === undefined) return false;
        show(undone, true);
        return true;
      });
    }
    saveSoon();
  };

  const pull = async () => {
    if (saving !== undefined) {
      isWaiting = true;
      return;
    }
    isWaiting = false;
    try {
      const latest = await host.read();
      const own = unanswered.find((attempt) => attempt.text === latest);
      if (saving !== undefined) isWaiting = true;
      else if (own !== undefined && theirs === undefined) {
        landed(own);
        saveSoon();
      } else if (latest !== shared) bringInTheirs(latest);
      else if (theirs !== undefined) {
        theirs = undefined;
        host.settled();
        saveSoon();
      }
    } catch {
      window.setTimeout(() => void pull(), TRY_AGAIN_AFTER_MS);
    }
  };

  editor.on("update", ({ transaction }) => {
    if (transaction.docChanged && transaction.getMeta("addToHistory") !== false) saveSoon();
  });

  return {
    flush: () => {
      if (timer !== undefined) save();
    },
    changed: (by: string) => {
      lastBy = by;
      void pull();
    },
    saved: (answer: "saved" | "changed" | "failed", by = lastBy) => {
      if (saving === undefined) return;
      if (answer === "saved") landed(saving);
      if (answer === "failed") unanswered = [...unanswered, saving];
      saving = undefined;
      if (answer === "failed") {
        waitingSince = undefined;
        window.clearTimeout(timer);
        timer = window.setTimeout(save, TRY_AGAIN_AFTER_MS);
        return host.state("failed");
      }
      if (answer === "changed") lastBy = by;
      if (answer === "changed" || isWaiting) void pull();
      if (answer === "saved" && timer === undefined) save();
    },
    choose: (side: Side) => {
      if (theirs !== undefined) bringInTheirs(theirs, side);
    },
  };
};
