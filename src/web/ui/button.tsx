import { Button as BaseButton } from "@base-ui/react/button";
import type { ReactNode } from "react";

export function Button({ onClick, children }: { readonly onClick: () => void; readonly children: ReactNode }) {
  return (
    <BaseButton className="button" onClick={onClick}>
      {children}
    </BaseButton>
  );
}
