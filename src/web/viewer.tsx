import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { FRAME_SANDBOX } from "../frame.ts";
import { ApiError, getArtifact, type OpenArtifact } from "./api.ts";
import { timeAgo } from "./time.ts";

const CHECK_EVERY_MS = 4_000;

const useFrameInUse = (frame: React.RefObject<HTMLIFrameElement | null>) => {
  const used = useRef(false);
  useEffect(() => {
    const noticeFocus = () => {
      if (document.activeElement === frame.current) used.current = true;
    };
    window.addEventListener("blur", noticeFocus);
    return () => window.removeEventListener("blur", noticeFocus);
  }, [frame]);
  return used;
};

export function Viewer({ id }: { readonly id: string }) {
  const latest = useQuery({
    queryKey: ["artifact", id],
    queryFn: ({ signal }) => getArtifact(id, signal),
    refetchInterval: (query) => (isGone(query.state.error) ? false : CHECK_EVERY_MS),
    retry: (failures, error) => !isGone(error) && failures < 2,
  });
  const [shown, setShown] = useState<OpenArtifact>();
  const frame = useRef<HTMLIFrameElement>(null);
  const inUse = useFrameInUse(frame);

  const show = (artifact: OpenArtifact) => {
    inUse.current = false;
    setShown(artifact);
  };

  useEffect(() => {
    if (latest.data === undefined || latest.data.save === shown?.save) return;
    if (shown === undefined || !inUse.current) show(latest.data);
  }, [latest.data, shown]);

  const title = latest.data?.title;
  useEffect(() => {
    if (title !== undefined) document.title = title;
  }, [title]);

  const gone = isGone(latest.error);
  const newer = !gone && shown !== undefined && latest.data !== undefined && latest.data.save !== shown.save;

  return (
    <div className="viewer">
      <header>
        <a className="wordmark" href="/">
          artifax
        </a>
        <h1>{title}</h1>
        <div className="status" role="status">
          {newer && latest.data !== undefined ? (
            <button type="button" onClick={() => show(latest.data)}>
              Show the new version
            </button>
          ) : (
            latest.data !== undefined && !gone && <span>Updated {timeAgo(latest.data.updatedAt)}</span>
          )}
        </div>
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
            <button type="button" onClick={() => latest.refetch()}>
              Try again
            </button>
          </div>
        )
      )}
    </div>
  );
}

const isGone = (error: unknown) => error instanceof ApiError && error.status === 404;
