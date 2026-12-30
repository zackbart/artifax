import { Button } from "@base-ui/react/button";
import { type KeyboardEvent, type ReactNode, useState } from "react";

interface ComposerProps {
  readonly label: string;
  readonly action: string;
  readonly rows: number;
  readonly takesFocus?: boolean;
  readonly onSend: (text: string) => Promise<unknown>;
  readonly onCancel?: () => void;
  readonly children?: ReactNode;
}

export function Composer({ label, action, rows, takesFocus = false, onSend, onCancel, children }: ComposerProps) {
  const [text, setText] = useState("");
  const [state, setState] = useState<"writing" | "sending" | "failed">("writing");
  const isEmpty = text.trim() === "";

  const send = async () => {
    if (isEmpty || state === "sending") return;
    setState("sending");
    try {
      await onSend(text);
      setText("");
      setState("writing");
    } catch {
      setState("failed");
    }
  };

  const useShortcuts = (event: KeyboardEvent) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void send();
    if (event.key === "Escape" && isEmpty) onCancel?.();
  };

  return (
    <form
      className="composer"
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      <textarea
        ref={(field) => {
          if (takesFocus) field?.focus();
        }}
        aria-label={label}
        placeholder={label}
        maxLength={4000}
        rows={rows}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={useShortcuts}
      />
      {state === "failed" && <p role="alert">That didn't send. Your words are still here, so try again.</p>}
      <div className="actions">
        <Button type="submit" className="button solid" disabled={isEmpty || state === "sending"}>
          {action}
        </Button>
        {onCancel !== undefined && (
          <Button className="button quiet" onClick={onCancel}>
            Cancel
          </Button>
        )}
        {children}
      </div>
    </form>
  );
}
