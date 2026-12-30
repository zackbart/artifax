import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { Artifact } from "../artifacts/model.ts";
import { getMe, listArtifacts, startDoc } from "./api.ts";
import { KIND_CARDS } from "./kinds.tsx";
import { personName } from "./person.ts";
import { timeAgo } from "./time.ts";
import { Button } from "./ui/button.tsx";
import { type TabOption, Tabs } from "./ui/tabs.tsx";
import { Wordmark } from "./ui/wordmark.tsx";

type Shown = "mine" | "everyone";

const OPTIONS: ReadonlyArray<TabOption<Shown>> = [
  { value: "mine", label: "Mine" },
  { value: "everyone", label: "Everyone" },
];

const shownInAddress = (): Shown => (window.location.hash === "#everyone" ? "everyone" : "mine");

export function ArtifactList() {
  const me = useQuery({ queryKey: ["me"], queryFn: ({ signal }) => getMe(signal), staleTime: Infinity });
  const artifacts = useQuery({
    queryKey: ["artifacts"],
    queryFn: ({ signal }) => listArtifacts(signal),
    refetchInterval: 15_000,
  });
  const [shown, setShown] = useState(shownInAddress);

  useEffect(() => {
    document.title = "artifax";
  }, []);

  const show = (value: Shown) => {
    window.history.replaceState(null, "", value === "mine" ? "/" : "#everyone");
    setShown(value);
  };

  return (
    <>
      <header className="bar list-bar">
        <h1>
          <Wordmark />
        </h1>
        <NewDoc />
      </header>
      <main className="list">
        {me.data !== undefined && artifacts.data !== undefined ? (
          <Tabs label="Whose pages to show" options={OPTIONS} value={shown} onChange={show}>
            <Cards
              artifacts={
                shown === "mine"
                  ? artifacts.data.filter(({ createdBy }) => createdBy === me.data.author)
                  : artifacts.data
              }
              empty={
                shown === "mine"
                  ? "You haven't made anything yet. Start a doc, or ask your agent for a page."
                  : "Nobody has made anything yet. Start a doc, or ask your agent for a page."
              }
            />
          </Tabs>
        ) : (
          (me.isError || artifacts.isError) && (
            <div className="notice">
              <p>Your pages didn't load.</p>
              <Button
                onClick={() => {
                  void me.refetch();
                  void artifacts.refetch();
                }}
              >
                Try again
              </Button>
            </div>
          )
        )}
      </main>
    </>
  );
}

function NewDoc() {
  const [state, setState] = useState<"ready" | "starting" | "failed">("ready");
  const start = async () => {
    setState("starting");
    try {
      const { id } = await startDoc();
      window.location.assign(`/a/${id}`);
    } catch {
      setState("failed");
    }
  };
  return (
    <>
      {state === "failed" && <p role="alert">That didn't work. Try again.</p>}
      <Button disabled={state === "starting"} onClick={() => void start()}>
        New doc
      </Button>
    </>
  );
}

function Cards({ artifacts, empty }: { readonly artifacts: ReadonlyArray<Artifact>; readonly empty: string }) {
  if (artifacts.length === 0) return <p className="notice">{empty}</p>;
  return (
    <ul className="cards">
      {artifacts.map((artifact) => (
        <Card key={artifact.id} artifact={artifact} />
      ))}
    </ul>
  );
}

function Card({ artifact }: { readonly artifact: Artifact }) {
  const { label, drawing } = KIND_CARDS[artifact.main];
  return (
    <li>
      <a href={`/a/${artifact.id}`}>
        <svg className="drawing" viewBox="0 0 160 96" aria-hidden="true">
          {drawing}
        </svg>
        <span className="title">{artifact.title}</span>
        <span className="about-card">
          <span className="kind">{label}</span>
          <span title={artifact.createdBy}>{personName(artifact.createdBy)}</span>
          <time dateTime={new Date(artifact.updatedAt).toISOString()}>{timeAgo(artifact.updatedAt)}</time>
        </span>
        {artifact.publicKey !== null && <span className="tag">Public</span>}
      </a>
    </li>
  );
}
