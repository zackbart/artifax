import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { FRAME_SANDBOX } from "../frame.ts";
import type { Artifact } from "../artifacts/model.ts";
import { CommentPanel } from "./comment-panel.tsx";
import { EditPanel } from "./edit-panel.tsx";
import { copyArtifact, getArtifact, isGone, type OpenArtifact, renameArtifact } from "./api.ts";
import { personName } from "./person.ts";
import { Pins } from "./pins.tsx";
import { timeAgo } from "./time.ts";
import { Button } from "./ui/button.tsx";
import { Menu } from "./ui/menu.tsx";
import { Outline } from "./ui/outline.tsx";
import { Wordmark } from "./ui/wordmark.tsx";
import { addressOf, useComments } from "./use-comments.ts";
import { usePresenting } from "./use-presenting.ts";
import { useWriting } from "./use-writing.ts";

const DECK_PATH = "deck.json";
const CHECK_EVERY_MS = 4_000;

export function Viewer({ id }: { readonly id: string }) {
  const client = useQueryClient();
  const queryKey = ["artifact", id];
  const latest = useQuery({
    queryKey,
    queryFn: ({ signal }) => getArtifact(id, signal),
    refetchInterval: (query) => (isGone(query.state.error) ? false : CHECK_EVERY_MS),
    retry: (failures, error) => !isGone(error) && failures < 2,
  });
  const [shown, setShown] = useState<OpenArtifact>();
  const [loaded, setLoaded] = useState<{ readonly save: number; readonly address: string }>();
  const [copyFailed, setCopyFailed] = useState(false);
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

  const showSaved = async (saved: Artifact) => {
    await client.cancelQueries({ queryKey });
    if (shown?.save !== saved.save - 1) return client.invalidateQueries({ queryKey });
    const current = { ...shown, ...saved };
    client.setQueryData(queryKey, current);
    setShown(current);
  };
  const writing = useWriting(id, frame, { page, paused: show.presenting, onSaved: showSaved });
  const isDeck = shown?.files.some(({ path }) => path === DECK_PATH) ?? false;
  const isBusy = (inUse && !isDeck) || show.presenting || picking || comments.draft !== undefined || writing.isWriting;

  const open = (artifact: OpenArtifact) => {
    const isStillSaved = artifact.files.some(({ path }) => path === page.path);
    setShown(artifact);
    setLoaded({
      save: artifact.save,
      address:
        page.path !== undefined && isStillSaved
          ? addressOf(artifact, page.path)
          : artifact.contentUrl + page.slide.current,
    });
  };
  if (latest.data !== undefined && latest.data.save > (shown?.save ?? 0) && !isBusy) open(latest.data);

  useEffect(() => {
    const noticeFocus = () => {
      if (document.activeElement === frame.current && !picking && !writing.isOpen) setInUse(true);
    };
    window.addEventListener("blur", noticeFocus);
    return () => window.removeEventListener("blur", noticeFocus);
  }, [picking, writing.isOpen]);

  const makeCopy = async () => {
    setCopyFailed(false);
    try {
      const copy = await copyArtifact(id);
      window.location.assign(`/a/${copy.id}`);
    } catch {
      setCopyFailed(true);
    }
  };

  const present = () => {
    writing.close();
    comments.close();
    void show.start();
  };

  const title = latest.data?.title;
  useEffect(() => {
    if (title !== undefined) document.title = title;
  }, [title]);

  const gone = isGone(latest.error);
  const newer = !gone && shown !== undefined && latest.data !== undefined && latest.data.save > shown.save;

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
        {copyFailed && <p role="alert">The copy didn't work. Try again.</p>}
        {isDeck && !gone && (
          <Button look="quiet" disabled={page.path === undefined} onClick={present}>
            Present
          </Button>
        )}
        {shown !== undefined && !gone && (
          <>
            <Button
              look="quiet"
              expanded={writing.isOpen}
              onClick={() => {
                comments.close();
                writing.toggle();
              }}
            >
              {writing.hasUnsaved && !writing.isOpen ? "Edit (unsaved)" : "Edit"}
            </Button>
            <Button
              look="quiet"
              expanded={comments.isOpen}
              onClick={() => {
                writing.close();
                comments.toggle();
              }}
            >
              Comments{comments.unresolved.length > 0 && ` ${comments.unresolved.length}`}
            </Button>
            <Menu
              label="More"
              items={[
                { label: "Make a copy", onChoose: () => void makeCopy() },
                ...(isDeck ? [{ label: "Save as PDF", onChoose: show.print, disabled: page.path === undefined }] : []),
              ]}
            />
          </>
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
              key={loaded?.save}
              ref={frame}
              title={title}
              src={loaded?.address}
              sandbox={FRAME_SANDBOX}
              onLoad={page.loaded}
            />
            {show.needsAWayOut && (
              <div className="way-out">
                <Button onClick={show.stop}>Done</Button>
              </div>
            )}
            {writing.outlined !== null && (
              <div className="pins">
                <Outline rect={writing.outlined} />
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
          {writing.isOpen && (
            <EditPanel
              title={shown.title}
              writing={writing}
              onRename={async (wanted) => showSaved(await renameArtifact(id, wanted))}
            />
          )}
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
