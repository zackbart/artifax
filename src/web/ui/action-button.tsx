import { type ReactNode, useState } from "react";
import { Button } from "./button.tsx";

export function ActionButton(props: { readonly onAct: () => Promise<unknown>; readonly children: ReactNode }) {
  const [state, setState] = useState<"ready" | "acting" | "failed">("ready");
  const act = async () => {
    if (state === "acting") return;
    setState("acting");
    try {
      await props.onAct();
      setState("ready");
    } catch {
      setState("failed");
    }
  };
  return (
    <>
      <Button look="quiet" onClick={() => void act()}>
        {props.children}
      </Button>
      {state === "failed" && <p role="alert">That didn't work. Try again.</p>}
    </>
  );
}
