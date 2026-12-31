import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { MOST_FOUND } from "../limits.ts";
import { AboutArtifact, Drawing } from "./about-artifact.tsx";
import { type Found, searchArtifacts } from "./api.ts";
import { CHECK_EVERY_MS, didNotLoad } from "./loading.ts";
import { Button } from "./ui/button.tsx";

const PAUSE_IN_TYPING_MS = 150;
const STILL_READING_MS = 1_000;

const useSettled = (value: string) => {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), PAUSE_IN_TYPING_MS);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
};

const summed = (count: number) => {
  if (count === 0) return "Nothing has all of those words.";
  return count < MOST_FOUND ? `${count} found` : `The ${count} best matches. Add a word to find fewer.`;
};

export function SearchResults({ words }: { readonly words: string }) {
  const settled = useSettled(words);
  const results = useQuery({
    queryKey: ["search", settled],
    queryFn: ({ signal }) => searchArtifacts(settled, signal),
    placeholderData: keepPreviousData,
    refetchInterval: ({ state }) =>
      state.status === "error" ? CHECK_EVERY_MS : state.data?.isComplete === false ? STILL_READING_MS : false,
  });
  if (didNotLoad(results)) {
    return (
      <div className="notice">
        <p>The search didn't work.</p>
        <Button onClick={() => void results.refetch()}>Try again</Button>
      </div>
    );
  }
  const { found = [], isComplete = true } = results.data ?? {};
  return (
    <>
      <output className="summed">
        {results.data !== undefined && (isComplete ? summed(found.length) : "Still reading older work…")}
      </output>
      <ol className="results">
        {found.map((match) => (
          <Result key={match.artifact.id} {...match} />
        ))}
      </ol>
    </>
  );
}

function Result({ artifact, excerpt = [] }: Found) {
  return (
    <li>
      <a href={`/a/${artifact.id}`}>
        <Drawing artifact={artifact} />
        <span className="title">{artifact.title}</span>
        <AboutArtifact artifact={artifact} />
        {excerpt.length > 0 && (
          <span className="excerpt">
            {excerpt.map(({ text, isMatch }, index) =>
              isMatch ? <mark key={index}>{text}</mark> : <span key={index}>{text}</span>,
            )}
          </span>
        )}
      </a>
    </li>
  );
}
