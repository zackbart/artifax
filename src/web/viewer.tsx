import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { FRAME_SANDBOX } from "../frame.ts";
import type { Artifact } from "../artifacts/model.ts";
import { CommentPanel } from "./comment-panel.tsx";
import { DeleteQuestion } from "./delete-question.tsx";
import { EditPanel, RenamePanel } from "./edit-panel.tsx";
import {
  copyArtifact,
  deleteArtifact,
  getArtifact,
  isGone,
  type OpenArtifact,
  renameArtifact,
  saidBy,
  setPinned,
  setPublic,
} from "./api.ts";
import { CHECK_EVERY_MS } from "./loading.ts";
import { personName } from "./person.ts";
import { Pins } from "./pins.tsx";
import { ResearchView } from "./research-view.tsx";
import { SharePanel } from "./share-panel.tsx";
import { timeAgo } from "./time.ts";
import { Button } from "./ui/button.tsx";
import { Menu } from "./ui/menu.tsx";
import { Outline } from "./ui/outline.tsx";
import { Wordmark } from "./ui/wordmark.tsx";
import { addressOf, useComments } from "./use-comments.ts";
import { useDoc } from "./use-doc.ts";
import { usePresenting } from "./use-presenting.ts";
import { useWriting } from "./use-writing.ts";
import { ShareResearch } from "./what-people-get.tsx";

const NOT_YET_SAVED = { saving: "Saving…", failed: "Not saved yet. Trying again." };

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
  const [isSharing, setSharing] = useState(false);
  const [isRenaming, setRenaming] = useState(false);
  const [isAsking, setAsking] = useState(false);
  const [isDeleted, setDeleted] = useState(false);
  const [failed, setFailed] = useState<string>();
  const [inUse, setInUse] = useState(false);
  const [wantsData, setWantsData] = useState(false);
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
  const publicLink = latest.data?.publicLink ?? null;

  const showSaved = async (saved: Artifact) => {
    await client.cancelQueries({ queryKey });
    if (shown?.save !== saved.save - 1) return client.invalidateQueries({ queryKey });
    const current = { ...shown, ...saved, publicLink };
    client.setQueryData(queryKey, current);
    setShown(current);
  };
  const writing = useWriting(id, frame, {
    page,
    paused: show.presenting,
    save: shown?.save ?? 0,
    onSaved: showSaved,
    onOutOfDate: () => setInUse(false),
  });
  const gone = isGone(latest.error);
  const doc = useDoc(id, frame, {
    shown,
    page,
    address: latest.data?.contentUrl ?? "",
    gone: gone || isDeleted,
    onSaved: showSaved,
  });
  const isDeck = shown?.main === "deck.json";
  const keepsItsPlace = isDeck || shown?.main === "board.json";
  const isResearch = shown?.main === "research.json";
  const hasPage = !isResearch || shown.files.some(({ path }) => path === "index.html");
  const share = async (isPublic: boolean) => {
    await setPublic(id, isPublic);
    await client.invalidateQueries({ queryKey });
  };
  const isOnData = isResearch && (wantsData || !hasPage);
  const isMidway = picking || comments.draft !== undefined || writing.isWriting;
  const isBusy = (inUse && !keepsItsPlace) || show.presenting || isMidway;

  const open = (artifact: OpenArtifact) => {
    const { path } = page;
    const isStillThere = path === "index.html" || artifact.files.some((file) => file.path === path);
    setShown(artifact);
    setLoaded({
      save: artifact.save,
      address: path !== undefined && isStillThere ? addressOf(artifact, path, page.view.current) : artifact.contentUrl,
    });
  };
  const isNewer = latest.data !== undefined && latest.data.save > (shown?.save ?? 0);
  if (isNewer && !isBusy && !doc.isDoc) open(latest.data);

  if (isNewer && doc.isDoc) setShown(latest.data);
  const latestSave = latest.data?.save;
  const tellDoc = useEffectEvent(() => {
    if (latest.data !== undefined) doc.tellChanged(latest.data);
  });
  useEffect(() => tellDoc(), [latestSave]);

  useEffect(() => {
    const noticeFocus = () => {
      if (document.activeElement === frame.current && !picking && !writing.isOpen) setInUse(true);
    };
    window.addEventListener("blur", noticeFocus);
    return () => window.removeEventListener("blur", noticeFocus);
  }, [picking, writing.isOpen]);

  const makeCopy = async () => {
    setFailed(undefined);
    try {
      const copy = await copyArtifact(id);
      window.location.assign(`/a/${copy.id}`);
    } catch (error) {
      setFailed(saidBy(error) ?? "The copy didn't work. Try again.");
    }
  };

  const remove = async () => {
    await deleteArtifact(id);
    setDeleted(true);
  };
  useEffect(() => {
    if (isDeleted) window.location.replace("/");
  }, [isDeleted]);

  const isPinned = latest.data != null && latest.data.pinnedAt !== null;
  const togglePinned = async () => {
    setFailed(undefined);
    try {
      await setPinned(id, !isPinned);
      await client.invalidateQueries({ queryKey });
    } catch {
      setFailed(isPinned ? "It's still pinned. Try again." : "It wasn't pinned. Try again.");
    }
  };

  const closePanels = () => {
    writing.close();
    comments.close();
    setSharing(false);
    setRenaming(false);
  };

  const present = () => {
    closePanels();
    void show.start();
  };

  const setSharingOnly = (on: boolean) => {
    closePanels();
    setSharing(on);
  };
  const toggleData = () => {
    closePanels();
    setInUse(false);
    setWantsData(!wantsData);
  };
  const openRenaming = () => {
    closePanels();
    setRenaming(true);
  };
  const rename = async (wanted: string) => showSaved(await renameArtifact(id, wanted));
  const toggleSharing = () => setSharingOnly(!isSharing);

  const title = latest.data?.title;
  useEffect(() => {
    if (title !== undefined) document.title = title;
  }, [title]);

  const newer =
    !gone && !doc.isDoc && shown !== undefined && latest.data !== undefined && latest.data.save > shown.save;

  return (
    <div className="viewer">
      <header className="bar">
        <Wordmark />
        <h1>{title}</h1>
        <output className="status">
          {newer && isMidway ? (
            <span className="notable">There's a new version. Finish here to see it.</span>
          ) : newer ? (
            <Button onClick={() => setInUse(false)}>Show the new version</Button>
          ) : (
            latest.data !== undefined &&
            !gone &&
            (doc.state === "saved" ? (
              <History artifact={latest.data} />
            ) : (
              <span className="notable">{NOT_YET_SAVED[doc.state]}</span>
            ))
          )}
        </output>
        {isDeck && !gone && (
          <Button look="quiet" disabled={page.path === undefined} onClick={present}>
            Present
          </Button>
        )}
        {shown !== undefined && !gone && (
          <>
            {isResearch && hasPage && (
              <Button look="quiet" onClick={toggleData}>
                {isOnData ? "See the page" : "See the data"}
              </Button>
            )}
            {!doc.isDoc && !isOnData && (
              <Button
                look="quiet"
                expanded={writing.isOpen}
                onClick={() => {
                  closePanels();
                  if (!writing.isOpen) writing.open();
                }}
              >
                {writing.hasUnsaved && !writing.isOpen ? "Edit (unsaved)" : "Edit"}
              </Button>
            )}
            {!isOnData && (
              <Button
                look="quiet"
                expanded={comments.isOpen}
                onClick={() => {
                  closePanels();
                  if (!comments.isOpen) comments.open();
                }}
              >
                Comments{comments.unresolved.length > 0 && ` ${comments.unresolved.length}`}
              </Button>
            )}
            {publicLink !== null && (
              <Button look="quiet" expanded={isSharing} onClick={toggleSharing}>
                Public
              </Button>
            )}
            <Menu
              label="More"
              items={[
                { label: isPinned ? "Unpin for the team" : "Pin for the team", onChoose: () => void togglePinned() },
                { label: "Share outside the team", onChoose: () => setSharingOnly(true) },
                ...(isOnData ? [{ label: "Rename", onChoose: openRenaming }] : []),
                ...(isResearch ? [] : [{ label: "Make a copy", onChoose: () => void makeCopy() }]),
                ...(isDeck || doc.isDoc
                  ? [{ label: "Save as PDF", onChoose: show.print, disabled: page.path === undefined }]
                  : []),
                { label: "Delete", onChoose: () => setAsking(true) },
              ]}
            />
          </>
        )}
      </header>
      {latest.data !== undefined && (
        <DeleteQuestion
          artifact={latest.data}
          isOpen={isAsking && !gone}
          onDelete={remove}
          onCancel={() => setAsking(false)}
        />
      )}
      {failed !== undefined && (
        <p className="failed" role="alert">
          {failed}
        </p>
      )}
      {gone ? (
        <div className="notice">
          <p>This page was deleted, or the link is wrong.</p>
          <a href="/">See all pages</a>
        </div>
      ) : shown !== undefined ? (
        <div className="stage">
          {isOnData && <ResearchView artifact={shown} />}
          <div ref={stage} className="page" data-presenting={show.presenting} hidden={isOnData}>
            {hasPage && (
              <iframe
                key={loaded?.save}
                ref={frame}
                title={title}
                src={loaded?.address}
                sandbox={FRAME_SANDBOX}
                onLoad={page.loaded}
              />
            )}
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
          {isSharing &&
            (isResearch ? (
              <ShareResearch id={id} link={publicLink} needsAPage={!hasPage} onChange={share} />
            ) : (
              <SharePanel link={publicLink} needsAPage={false} onChange={share} />
            ))}
          {writing.isOpen && <EditPanel title={shown.title} writing={writing} onRename={rename} />}
          {isRenaming && <RenamePanel title={shown.title} onRename={rename} onClose={() => setRenaming(false)} />}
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
