import { useState } from "react";
import type { Thread } from "../comments/model.ts";
import { Discussion, Draft } from "./discussion.tsx";
import { Button } from "./ui/button.tsx";
import type { Comments } from "./use-comments.ts";

export function CommentPanel({ comments }: { readonly comments: Comments }) {
  const [showsResolved, setShowsResolved] = useState(false);
  const { draft, unresolved, resolved } = comments;

  const discussion = (thread: Thread, number?: number) => (
    <Discussion
      key={thread.id}
      thread={thread}
      number={number}
      note={comments.noteFor(thread)}
      selected={thread.id === comments.selected}
      unsent={comments.unsentIn(thread.id)}
      onSelect={() => comments.select(thread)}
      onReply={(text) => comments.reply(thread.id, text)}
      onResolve={(isResolved) => comments.resolve(thread.id, isResolved)}
    />
  );

  return (
    <aside className="comments" aria-label="Comments" data-picking={comments.picking}>
      <div className="start" aria-live="polite">
        {comments.picking ? (
          <>
            <p>Click any part of the page, or select some words.</p>
            <Button look="quiet" takesFocus onClick={comments.cancel}>
              Cancel
            </Button>
          </>
        ) : (
          draft === undefined && <Button onClick={comments.startPicking}>Add a comment</Button>
        )}
      </div>
      {draft !== undefined && (
        <Draft
          anchor={draft}
          unsent={comments.draftWords}
          onSend={(text) => comments.start(draft, text)}
          onCancel={comments.cancel}
        />
      )}
      {comments.failed && <p className="empty">The comments didn't load. Trying again.</p>}
      {unresolved.length > 0 ? (
        <ol>{unresolved.map((thread, index) => discussion(thread, index + 1))}</ol>
      ) : (
        !comments.failed && draft === undefined && <p className="empty">No open comments.</p>
      )}
      {resolved.length > 0 && (
        <div className="resolved">
          <Button look="quiet" expanded={showsResolved} onClick={() => setShowsResolved(!showsResolved)}>
            {showsResolved ? "Hide resolved" : `Show ${resolved.length} resolved`}
          </Button>
          {showsResolved && <ol>{resolved.map((thread) => discussion(thread))}</ol>}
        </div>
      )}
    </aside>
  );
}
