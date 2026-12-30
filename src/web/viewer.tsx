import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { FRAME_SANDBOX } from "../frame.ts";
import { ApiError, getArtifact, type OpenArtifact } from "./api.ts";
import { personName } from "./person.ts";
import { timeAgo } from "./time.ts";
import { Button } from "./ui/button.tsx";
import { Wordmark } from "./ui/wordmark.tsx";

const CHECK_EVERY_MS = 4_000;

export function Viewer({ id }: { readonly id: string }) {
  const latest = useQuery({
    queryKey: ["artifact", id],
    queryFn: ({ signal }) => getArtifact(id, signal),
    refetchInterval: (query) => (isGone(query.state.error) ? false : CHECK_EVERY_MS),
    retry: (failures, error) => !isGone(error) && failures < 2,
  });
  const [shown, setShown] = useState<OpenArtifact>();
  const [inUse, setInUse] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);

  if (latest.data !== undefined && latest.data.save !== shown?.save && !inUse) setShown(latest.data);

  useEffect(() => {
    const noticeFocus = () => {
      if (document.activeElement === frame.current) setInUse(true);
    };
    window.addEventListener("blur", noticeFocus);
    return () => window.removeEventListener("blur", noticeFocus);
  }, []);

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
      </header>
      {gone ? (
        <div className="notice">
          <p>This page was deleted, or the link is wrong.</p>
          <a href="/">See all pages</a>
        </div>
      ) : shown !== undefined ? (
        <iframe key={shown.save} ref={frame} title={title} src={shown.contentUrl} sandbox={FRAME_SANDBOX} />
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

const isGone = (error: unknown) => error instanceof ApiError && error.status === 404;
