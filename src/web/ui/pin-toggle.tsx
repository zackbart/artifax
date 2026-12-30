import { Toggle } from "@base-ui/react/toggle";

interface PinToggleProps {
  readonly title: string;
  readonly isPinned: boolean;
  readonly onToggle: () => void;
}

export function PinToggle({ title, isPinned, onToggle }: PinToggleProps) {
  return (
    <Toggle
      className="pin-toggle"
      aria-label={`Pin ${title} for the team`}
      title={isPinned ? "Unpin for the team" : "Pin for the team"}
      pressed={isPinned}
      onPressedChange={onToggle}
    >
      <svg viewBox="0 0 16 16" width="16" height="16" stroke="currentColor" strokeWidth="1.25" aria-hidden>
        <path
          d="M5.5 2h5l-.75 1v3.25L12 9H4l2.25-2.75V3z"
          fill={isPinned ? "currentColor" : "none"}
          strokeLinejoin="round"
        />
        <path d="M8 9v5" strokeLinecap="round" />
      </svg>
    </Toggle>
  );
}
