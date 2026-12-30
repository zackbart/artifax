import type { Rect } from "../../bridge/messages.ts";

export function Outline({ rect }: { readonly rect: Rect }) {
  return (
    <div
      className="outline"
      style={{ transform: `translate(${rect.x}px, ${rect.y}px)`, width: rect.width, height: rect.height }}
    />
  );
}
