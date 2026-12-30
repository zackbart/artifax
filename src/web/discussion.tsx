import { useEffect, useRef } from "react";
import { writerName } from "../author.ts";
import type { Anchor, Thread } from "../comments/model.ts";
import { personName } from "./person.ts";
import { timeAgo } from "./time.ts";
import { ActionButton } from "./ui/action-button.tsx";
import { Composer, type Unsent } from "./ui/composer.tsx";
import { Quote } from "./ui/quote.tsx";

const NAMES: Record<string, string> = {
  a: "A link",
  audio: "A recording",
  body: "The whole page",
  button: "A button",
  canvas: "A drawing",
  img: "An image",
  input: "A field",
  select: "A field",
  svg: "A drawing",
  table: "A table",
  textarea: "A field",
  video: "A video",
};

const labelOf = ({ kind, tag, text }: Anchor) =>
  kind === "part" && tag in NAMES && tag !== "a" && tag !== "button"
    ? `${NAMES[tag]}${text === "" || tag === "body" || tag === "table" ? "" : `: ${text}`}`
    : text || (NAMES[tag] ?? "Part of the page");

interface DiscussionProps {
  readonly thread: Thread;
  readonly number: number | undefined;
  readonly note: string | undefined;
  readonly selected: boolean;
  readonly unsent: Unsent;
  readonly onSelect: () => void;
  readonly onReply: (text: string) => Promise<unknown>;
  readonly onResolve: (resolved: boolean) => Promise<unknown>;
}

export function Discussion(props: DiscussionProps) {
  const { thread, number, note, selected, unsent, onSelect, onReply, onResolve } = props;
  const item = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (selected) item.current?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  const label = labelOf(thread.anchor);
  return (
    <li ref={item} className="discussion" aria-current={selected}>
      <Quote number={number} onClick={onSelect}>
        {label}
      </Quote>
      {note !== undefined && <p className="note">{note}</p>}
      {thread.comments.map(({ id, text, createdAt, createdBy, throughAgent }) => (
        <article key={id}>
          <header>
            <span className="writer" title={createdBy}>
              {writerName(createdBy, throughAgent, personName)}
            </span>
            <time dateTime={new Date(createdAt).toISOString()}>{timeAgo(createdAt)}</time>
          </header>
          <p>{text}</p>
        </article>
      ))}
      {number === undefined ? (
        <ActionButton onAct={() => onResolve(false)}>Reopen</ActionButton>
      ) : (
        selected && (
          <Composer label="Reply" action="Reply" rows={2} unsent={unsent} onSend={onReply}>
            {thread.resolvedAt === null && <ActionButton onAct={() => onResolve(true)}>Resolve</ActionButton>}
          </Composer>
        )
      )}
    </li>
  );
}

export function Draft(props: {
  readonly anchor: Anchor;
  readonly unsent: Unsent;
  readonly onSend: (text: string) => Promise<unknown>;
  readonly onCancel: () => void;
}) {
  return (
    <div className="discussion" aria-current>
      <p className="about">{labelOf(props.anchor)}</p>
      <Composer
        label="Write a comment"
        action="Comment"
        rows={3}
        takesFocus
        unsent={props.unsent}
        onSend={props.onSend}
        onCancel={props.onCancel}
      />
    </div>
  );
}
