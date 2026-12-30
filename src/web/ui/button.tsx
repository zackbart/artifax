import { Button as BaseButton } from "@base-ui/react/button";
import type { ReactNode } from "react";
import { takeFocus } from "./focus.ts";

interface ButtonProps {
  readonly onClick: () => void;
  readonly children: ReactNode;
  readonly look?: "solid" | "quiet";
  readonly pressed?: boolean;
  readonly expanded?: boolean;
  readonly takesFocus?: boolean;
  readonly disabled?: boolean;
}

export function Button({
  onClick,
  children,
  look = "solid",
  pressed,
  expanded,
  takesFocus = false,
  disabled = false,
}: ButtonProps) {
  return (
    <BaseButton
      ref={takesFocus ? takeFocus : undefined}
      className={`button ${look}`}
      aria-pressed={pressed}
      aria-expanded={expanded}
      disabled={disabled}
      focusableWhenDisabled
      onClick={onClick}
    >
      {children}
    </BaseButton>
  );
}
