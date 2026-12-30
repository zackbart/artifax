import { Button as BaseButton } from "@base-ui/react/button";
import type { ReactNode } from "react";

interface ButtonProps {
  readonly onClick: () => void;
  readonly children: ReactNode;
  readonly look?: "solid" | "quiet";
  readonly pressed?: boolean;
  readonly expanded?: boolean;
}

export function Button({ onClick, children, look = "solid", pressed, expanded }: ButtonProps) {
  return (
    <BaseButton className={`button ${look}`} aria-pressed={pressed} aria-expanded={expanded} onClick={onClick}>
      {children}
    </BaseButton>
  );
}
