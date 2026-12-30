import { Button } from "@base-ui/react/button";

interface PinProps {
  readonly number: number;
  readonly x: number;
  readonly y: number;
  readonly selected: boolean;
  readonly onClick: () => void;
}

export function Pin({ number, x, y, selected, onClick }: PinProps) {
  return (
    <Button
      className="pin"
      aria-label={`Comment ${number}`}
      aria-pressed={selected}
      style={{ transform: `translate(${x}px, ${y}px) translate(-50%, -50%)` }}
      onClick={onClick}
    >
      {number}
    </Button>
  );
}
