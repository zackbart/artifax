import { AlertDialog } from "@base-ui/react/alert-dialog";
import { Button } from "@base-ui/react/button";
import { type ReactNode, useRef, useState } from "react";

interface QuestionProps {
  readonly title: string;
  readonly children: ReactNode;
  readonly action: string;
  readonly isOpen: boolean;
  readonly onAct: () => Promise<unknown>;
  readonly onCancel: () => void;
}

export function Question({ title, children, action, isOpen, onAct, onCancel }: QuestionProps) {
  const cancel = useRef<HTMLButtonElement>(null);
  const [state, setState] = useState<"asking" | "acting" | "failed">("asking");
  const isActing = state === "acting";

  const close = () => {
    if (isActing) return;
    setState("asking");
    onCancel();
  };
  const act = async () => {
    if (isActing) return;
    setState("acting");
    try {
      await onAct();
    } catch {
      setState("failed");
    }
  };

  return (
    <AlertDialog.Root open={isOpen} onOpenChange={close}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="veil" />
        <AlertDialog.Popup className="question" initialFocus={cancel}>
          <AlertDialog.Title>{title}</AlertDialog.Title>
          <AlertDialog.Description render={<div />}>{children}</AlertDialog.Description>
          {state === "failed" && <div role="alert">That didn't work. Try again.</div>}
          <div className="actions">
            <AlertDialog.Close ref={cancel} className="button solid" disabled={isActing}>
              Cancel
            </AlertDialog.Close>
            <Button className="button quiet" disabled={isActing} focusableWhenDisabled onClick={() => void act()}>
              {action}
            </Button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
