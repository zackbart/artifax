import { Menu as BaseMenu } from "@base-ui/react/menu";

export interface MenuItem {
  readonly label: string;
  readonly onChoose: () => void;
  readonly disabled?: boolean;
}

export function Menu({ label, items }: { readonly label: string; readonly items: ReadonlyArray<MenuItem> }) {
  return (
    <BaseMenu.Root>
      <BaseMenu.Trigger className="button quiet more" aria-label={label}>
        <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden>
          <circle cx="3" cy="8" r="1.4" />
          <circle cx="8" cy="8" r="1.4" />
          <circle cx="13" cy="8" r="1.4" />
        </svg>
      </BaseMenu.Trigger>
      <BaseMenu.Portal>
        <BaseMenu.Positioner className="menu-place" align="end" sideOffset={6}>
          <BaseMenu.Popup className="menu">
            {items.map(({ label: name, onChoose, disabled = false }) => (
              <BaseMenu.Item key={name} className="menu-item" disabled={disabled} onClick={onChoose}>
                {name}
              </BaseMenu.Item>
            ))}
          </BaseMenu.Popup>
        </BaseMenu.Positioner>
      </BaseMenu.Portal>
    </BaseMenu.Root>
  );
}
