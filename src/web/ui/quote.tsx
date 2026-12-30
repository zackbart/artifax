import { Button } from "@base-ui/react/button";
import type { ReactNode } from "react";

interface QuoteProps {
  readonly number: number | undefined;
  readonly onClick: () => void;
  readonly children: ReactNode;
}

export function Quote({ number, onClick, children }: QuoteProps) {
  return (
    <Button className="quote" onClick={onClick}>
      {number !== undefined && <span className="number">{number}</span>}
      <span className="about">{children}</span>
    </Button>
  );
}
