import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { listArtifacts } from "./api.ts";
import { inkFor, timeAgo } from "./time.ts";

export function ArtifactList() {
  const artifacts = useQuery({
    queryKey: ["artifacts"],
    queryFn: ({ signal }) => listArtifacts(signal),
    refetchInterval: 15_000,
  });

  useEffect(() => {
    document.title = "artifax";
  }, []);

  return (
    <main className="list">
      <h1 className="wordmark">artifax</h1>
      {artifacts.data === undefined ? (
        artifacts.isError && (
          <div className="notice">
            <p>Your pages didn't load.</p>
            <button type="button" onClick={() => artifacts.refetch()}>
              Try again
            </button>
          </div>
        )
      ) : artifacts.data.length === 0 ? (
        <div className="notice">
          <p>No pages yet. Ask your agent to make one and it will show up here.</p>
        </div>
      ) : (
        <ul>
          {artifacts.data.map((artifact) => (
            <li key={artifact.id}>
              <a href={`/a/${artifact.id}`} data-ink={inkFor(artifact.updatedAt)}>
                <span className="title">{artifact.title}</span>
                <span className="when">
                  <span>{artifact.updatedBy}</span>
                  <time dateTime={new Date(artifact.updatedAt).toISOString()}>{timeAgo(artifact.updatedAt)}</time>
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
