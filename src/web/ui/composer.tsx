import { Button } from "@base-ui/react/button";
import { type KeyboardEvent, type ReactNode, useState } from "react";
import { takeFocus } from "./focus.ts";

export interface Unsent {
  readonly text: string;
  readonly keep: (text: string) => void;
}

interface ComposerProps {
  readonly label: string;
  readonly action: string;
  readonly rows: number;
  readonly longest?: number;
  readonly unsent: Unsent;
  readonly takesFocus?: boolean;
  readonly sendsOnEnter?: boolean;
  readonly was?: string;
  readonly onSend: (text: string) => Promise<unknown>;
  readonly onCancel?: () => void;
  readonly children?: ReactNode;
}

export function Composer(props: ComposerProps) {
  const {
    label,
    action,
    rows,
    longest = 4000,
    unsent,
    takesFocus = false,
    sendsOnEnter = false,
    was,
    onSend,
    onCancel,
    children,
  } = props;
  const [state, setState] = useState<"writing" | "sending" | "failed">("writing");
  const isEmpty = unsent.text.trim() === "";
  const isUnchanged = unsent.text === was;
  const isSending = state === "sending";

  const send = async () => {
    if (isEmpty || isUnchanged || isSending) return;
    setState("sending");
    try {
      await onSend(unsent.text);
      setState("writing");
    } catch {
      setState("failed");
    }
  };

  const useShortcuts = (event: KeyboardEvent) => {
    const { key, metaKey, ctrlKey, shiftKey, nativeEvent } = event;
    if (key === "Enter" && !nativeEvent.isComposing && (metaKey || ctrlKey || (sendsOnEnter && !shiftKey))) {
      event.preventDefault();
      void send();
    }
    if (key === "Escape" && (isEmpty || isUnchanged)) onCancel?.();
  };

  return (
    <form
      className="composer"
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      {was !== undefined && (
        <span className="label" aria-hidden>
          {label}
        </span>
      )}
      <textarea
        ref={takesFocus ? takeFocus : undefined}
        aria-label={label}
        placeholder={label}
        maxLength={longest}
        rows={rows}
        value={unsent.text}
        readOnly={isSending}
        onKeyDown={useShortcuts}
        onChange={(event) => unsent.keep(event.target.value)}
      />
      {state === "failed" && <p role="alert">That didn't send. Your words are still here, so try again.</p>}
      <div className="actions">
        <Button type="submit" className="button solid" disabled={isEmpty || isUnchanged || isSending}>
          {action}
        </Button>
        {onCancel !== undefined && (
          <Button className="button quiet" disabled={isSending} onKeyDown={useShortcuts} onClick={onCancel}>
            Cancel
          </Button>
        )}
        {children}
      </div>
    </form>
  );
}
