import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { Artifact } from "../artifacts/model.ts";
import { getMe, listArtifacts, setPinned, startDoc } from "./api.ts";
import { AboutArtifact, Drawing } from "./about-artifact.tsx";
import { CHECK_EVERY_MS, didNotLoad } from "./loading.ts";
import { SearchResults } from "./search-results.tsx";
import { Button } from "./ui/button.tsx";
import { PinToggle } from "./ui/pin-toggle.tsx";
import { SearchField } from "./ui/search-field.tsx";
import { type TabOption, Tabs } from "./ui/tabs.tsx";
import { Wordmark } from "./ui/wordmark.tsx";

type Shown = "mine" | "everyone";

const OPTIONS: ReadonlyArray<TabOption<Shown>> = [
  { value: "mine", label: "Mine" },
  { value: "everyone", label: "Everyone" },
];

const EMPTY: Record<Shown, string> = {
  mine: "You haven't made anything yet. Start a doc, or ask your agent for a page.",
  everyone: "Nobody has made anything yet. Start a doc, or ask your agent for a page.",
};

const shownInAddress = (): Shown => (window.location.hash === "#everyone" ? "everyone" : "mine");
const wordsInAddress = () => new URLSearchParams(window.location.search).get("q") ?? "";

export function ArtifactList() {
  const me = useQuery({ queryKey: ["me"], queryFn: ({ signal }) => getMe(signal), staleTime: Infinity });
  const artifacts = useQuery({
    queryKey: ["artifacts"],
    queryFn: ({ signal }) => listArtifacts(signal),
    refetchInterval: ({ state }) => (state.status === "error" ? CHECK_EVERY_MS : 15_000),
  });
  const [shown, setShown] = useState(shownInAddress);
  const [words, setWords] = useState(wordsInAddress);
  const isSearching = words.trim() !== "";

  useEffect(() => {
    document.title = "artifax";
  }, []);

  useEffect(() => {
    const query = isSearching ? `?${new URLSearchParams({ q: words }).toString()}` : "";
    window.history.replaceState(null, "", `/${query}${shown === "mine" ? "" : "#everyone"}`);
  }, [words, isSearching, shown]);

  return (
    <>
      <header className="bar list-bar">
        <h1>
          <Wordmark />
        </h1>
        <NewDoc />
      </header>
      <main className="list">
        <SearchField label="Search everyone's titles and text" value={words} onChange={setWords} />
        {isSearching ? (
          <SearchResults words={words.trim()} />
        ) : me.data !== undefined && artifacts.data !== undefined ? (
          <Tabs label="Whose pages to show" options={OPTIONS} value={shown} onChange={setShown}>
            <Shelves
              pinned={artifacts.data.filter(({ pinnedAt }) => pinnedAt !== null)}
              artifacts={
                shown === "mine"
                  ? artifacts.data.filter(({ createdBy }) => createdBy === me.data.author)
                  : artifacts.data
              }
              empty={EMPTY[shown]}
            />
          </Tabs>
        ) : (
          (didNotLoad(me) || didNotLoad(artifacts)) && (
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

interface ShelvesProps {
  readonly pinned: ReadonlyArray<Artifact>;
  readonly artifacts: ReadonlyArray<Artifact>;
  readonly empty: string;
}

function Shelves({ pinned, artifacts, empty }: ShelvesProps) {
  const client = useQueryClient();
  const pin = useMutation({
    mutationFn: ({ id, pinnedAt }: Artifact) => setPinned(id, pinnedAt === null),
    onSuccess: () => client.invalidateQueries({ queryKey: ["artifacts"] }),
  });
  const cards = (all: ReadonlyArray<Artifact>) =>
    all.map((artifact) => <Card key={artifact.id} artifact={artifact} onPin={() => pin.mutate(artifact)} />);
  return (
    <>
      {pin.isError && <p role="alert">That didn't work. Try again.</p>}
      {pinned.length > 0 && (
        <section className="pinned" aria-labelledby="pinned">
          <h2 id="pinned">Pinned</h2>
          <ul className="cards">{cards(pinned)}</ul>
        </section>
      )}
      {artifacts.length === 0 ? (
        <p className="notice">{empty}</p>
      ) : (
        <ul className="cards">{cards(artifacts.filter(({ pinnedAt }) => pinnedAt === null))}</ul>
      )}
    </>
  );
}

function Card({ artifact, onPin }: { readonly artifact: Artifact; readonly onPin: () => void }) {
  return (
    <li>
      <a href={`/a/${artifact.id}`}>
        <Drawing artifact={artifact} />
        <span className="title">{artifact.title}</span>
        <AboutArtifact artifact={artifact} />
        {artifact.publicKey !== null && <span className="tag">Public</span>}
      </a>
      <PinToggle title={artifact.title} isPinned={artifact.pinnedAt !== null} onToggle={onPin} />
    </li>
  );
}
