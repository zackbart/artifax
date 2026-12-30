import { Button } from "@base-ui/react/button";
import type { ReactNode } from "react";

interface RowButtonProps {
  readonly label: string;
  readonly isOpen: boolean;
  readonly onClick: () => void;
  readonly children: ReactNode;
}

export function RowButton({ label, isOpen, onClick, children }: RowButtonProps) {
  return (
    <Button className="row-button" aria-label={label} aria-expanded={isOpen} onClick={onClick}>
      {children}
    </Button>
  );
}
