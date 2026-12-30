import { type ReactNode, useState } from "react";
import { ActionButton } from "./ui/action-button.tsx";
import { LinkField } from "./ui/link-field.tsx";

export interface SharePanelProps {
  readonly link: string | null;
  readonly onChange: (isPublic: boolean) => Promise<void>;
  readonly needsAPage: boolean;
  readonly gets?: { readonly list: ReactNode; readonly isShown: boolean };
}

export function SharePanel({ link, onChange, needsAPage, gets }: SharePanelProps) {
  const [copied, setCopied] = useState<string>();
  return (
    <aside className="panel" aria-label="Share">
      <div className="start">
        {link === null && needsAPage ? (
          <>
            <p>Only your team can open this.</p>
            <p className="note">
              It needs its own page before people outside can see it. Ask your agent to make one from this data.
            </p>
          </>
        ) : link === null ? (
          <>
            <p>Only your team can open this.</p>
            <p className="note">
              With a public link, anyone who has it can see this and every later change, without signing in. They can't
              change anything, and they don't see names or comments.
            </p>
            {gets?.list}
            <ActionButton disabled={gets?.isShown === false} onAct={() => onChange(true)}>
              Create a public link
            </ActionButton>
          </>
        ) : (
          <>
            <p>Anyone with this link can see this and every later change.</p>
            <LinkField label="Public link" link={link} />
            {gets?.list}
            <div className="actions">
              <ActionButton
                onAct={async () => {
                  await navigator.clipboard.writeText(link);
                  setCopied(link);
                }}
              >
                {copied === link ? "Copied" : "Copy link"}
              </ActionButton>
              <ActionButton onAct={() => onChange(false)}>Turn off</ActionButton>
            </div>
            <p className="note">Turning it off stops this link for good. A new one will be different.</p>
          </>
        )}
      </div>
    </aside>
  );
}
