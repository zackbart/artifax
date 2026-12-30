import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { FRAME_SANDBOX } from "../frame.ts";
import { CommentPanel } from "./comment-panel.tsx";
import { getArtifact, isGone, type OpenArtifact } from "./api.ts";
import { personName } from "./person.ts";
import { Pins } from "./pins.tsx";
import { timeAgo } from "./time.ts";
import { Button } from "./ui/button.tsx";
import { Wordmark } from "./ui/wordmark.tsx";
import { addressOf, useComments } from "./use-comments.ts";
import { usePresenting } from "./use-presenting.ts";

const DECK_PATH = "deck.json";
const CHECK_EVERY_MS = 4_000;

export function Viewer({ id }: { readonly id: string }) {
  const latest = useQuery({
    queryKey: ["artifact", id],
    queryFn: ({ signal }) => getArtifact(id, signal),
    refetchInterval: (query) => (isGone(query.state.error) ? false : CHECK_EVERY_MS),
    retry: (failures, error) => !isGone(error) && failures < 2,
  });
  const [shown, setShown] = useState<OpenArtifact>();
  const [address, setAddress] = useState<string>();
  const [inUse, setInUse] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const stage = useRef<HTMLDivElement>(null);

  const show = usePresenting(stage, frame);
  const comments = useComments(
    id,
    shown,
    frame,
    (wanted) => {
      if (frame.current !== null) frame.current.src = wanted;
    },
    show.stop,
  );
  const { picking, page } = comments;
  const isDeck = shown?.files.some(({ path }) => path === DECK_PATH) ?? false;
  const isBusy = (inUse && !isDeck) || show.presenting || picking || comments.draft !== undefined;

  const open = (artifact: OpenArtifact) => {
    const isStillSaved = artifact.files.some(({ path }) => path === page.path);
    setShown(artifact);
    setAddress(
      page.path !== undefined && isStillSaved
        ? addressOf(artifact, page.path)
        : artifact.contentUrl + page.slide.current,
    );
  };
  if (latest.data !== undefined && latest.data.save !== shown?.save && !isBusy) open(latest.data);

  useEffect(() => {
    const noticeFocus = () => {
      if (document.activeElement === frame.current && !picking) setInUse(true);
    };
    window.addEventListener("blur", noticeFocus);
    return () => window.removeEventListener("blur", noticeFocus);
  }, [picking]);

  const title = latest.data?.title;
  useEffect(() => {
    if (title !== undefined) document.title = title;
  }, [title]);

  const gone = isGone(latest.error);
  const newer = !gone && shown !== undefined && latest.data !== undefined && latest.data.save !== shown.save;

  return (
    <div className="viewer">
      <header className="bar">
        <Wordmark />
        <h1>{title}</h1>
        <output className="status">
          {newer ? (
            <Button onClick={() => setInUse(false)}>Show the new version</Button>
          ) : (
            latest.data !== undefined && !gone && <History artifact={latest.data} />
          )}
        </output>
        {isDeck && !gone && (
          <div className="deck-actions">
            <Button look="quiet" disabled={page.path === undefined} onClick={show.print}>
              PDF
            </Button>
            <Button look="quiet" disabled={page.path === undefined} onClick={() => void show.start()}>
              Present
            </Button>
          </div>
        )}
        {shown !== undefined && !gone && (
          <Button look="quiet" expanded={comments.isOpen} onClick={comments.toggle}>
            Comments{comments.unresolved.length > 0 && ` ${comments.unresolved.length}`}
          </Button>
        )}
      </header>
      {gone ? (
        <div className="notice">
          <p>This page was deleted, or the link is wrong.</p>
          <a href="/">See all pages</a>
        </div>
      ) : shown !== undefined ? (
        <div className="stage">
          <div ref={stage} className="page" data-presenting={show.presenting}>
            <iframe
              key={shown.save}
              ref={frame}
              title={title}
              src={address}
              sandbox={FRAME_SANDBOX}
              onLoad={page.loaded}
            />
            {show.needsAWayOut && (
              <div className="way-out">
                <Button onClick={show.stop}>Done</Button>
              </div>
            )}
            {comments.isOpen && !show.presenting && (
              <Pins
                page={comments.page}
                threads={comments.unresolved}
                selected={comments.selected}
                outlined={comments.outlined}
                onSelect={comments.select}
              />
            )}
          </div>
          {comments.isOpen && <CommentPanel comments={comments} />}
        </div>
      ) : (
        latest.isError && (
          <div className="notice">
            <p>This page didn't load.</p>
            <Button onClick={() => void latest.refetch()}>Try again</Button>
          </div>
        )
      )}
    </div>
  );
}

function History({ artifact }: { readonly artifact: OpenArtifact }) {
  const { createdBy, updatedBy, updatedAt } = artifact;
  return (
    <>
      <span className="creator">Created by {personName(createdBy)}</span>
      <span>
        Updated {timeAgo(updatedAt)}
        {updatedBy !== createdBy && ` by ${personName(updatedBy)}`}
      </span>
    </>
  );
}
