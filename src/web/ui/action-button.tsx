import { type ReactNode, useState } from "react";
import { Button } from "./button.tsx";

export function ActionButton(props: { readonly onAct: () => Promise<unknown>; readonly children: ReactNode }) {
  const [failed, setFailed] = useState(false);
  const act = async () => {
    try {
      setFailed(false);
      await props.onAct();
    } catch {
      setFailed(true);
    }
  };
  return (
    <>
      <Button look="quiet" onClick={() => void act()}>
        {props.children}
      </Button>
      {failed && <p role="alert">That didn't work. Try again.</p>}
    </>
  );
}
