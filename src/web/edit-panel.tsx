import { useState } from "react";
import { Button } from "./ui/button.tsx";
import { Composer } from "./ui/composer.tsx";
import type { Writing } from "./use-writing.ts";

interface EditPanelProps {
  readonly title: string;
  readonly writing: Writing;
  readonly onRename: (title: string) => Promise<void>;
}

export function EditPanel({ title, writing, onRename }: EditPanelProps) {
  const [newTitle, setNewTitle] = useState<string>();
  const { chosen } = writing;
  return (
    <aside className="panel" aria-label="Edit">
      {chosen === undefined ? (
        <div className="start">
          <p>
            {writing.canChoose ? "Click any words on the page to change them." : "This file can't be changed here."}
          </p>
        </div>
      ) : (
        <div className="discussion">
          {chosen.refusal !== undefined ? (
            <>
              {chosen.refusal === "madeByCode" ? (
                <p>
                  These words are made by the page's code, so they can't be changed here. Ask for the change in a
                  comment instead.
                </p>
              ) : (
                <p role="alert">
                  This page changed while you were writing, so nothing was saved. Choose the words again. You wrote:{" "}
                  <q>{chosen.text}</q>
                </p>
              )}
              <Button look="quiet" takesFocus onClick={writing.cancel}>
                Choose other words
              </Button>
            </>
          ) : (
            <Composer
              label="New words"
              action="Save"
              rows={3}
              takesFocus
              sendsOnEnter
              was={chosen.shown}
              unsent={{ text: chosen.text, keep: writing.write }}
              onSend={writing.save}
              onCancel={writing.cancel}
            />
          )}
        </div>
      )}
      {chosen === undefined && (
        <div className="discussion">
          <Composer
            label="Title"
            longest={200}
            action="Rename"
            rows={1}
            sendsOnEnter
            was={title}
            unsent={{ text: newTitle ?? title, keep: setNewTitle }}
            onSend={async (wanted) => {
              await onRename(wanted);
              setNewTitle(undefined);
            }}
          />
        </div>
      )}
    </aside>
  );
}
